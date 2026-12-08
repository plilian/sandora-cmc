import "server-only";
import { config } from "../config";
import type { ResolvedAsset, Holding } from "../agents/contract";
import type { CapabilityState } from "../cmc/gateway";
import { capabilityById } from "../registry/capabilities";
import type { ListingRecord } from "../registry/listings";
import { rankCandidates, selectCover, type Preference, type Rejection } from "../routing/router";
import { estimateLlmCost } from "../llm/adapter";
import { splitServicePrice } from "../money";
import type { TaskIntent } from "./intent";

/**
 * Builds the execution plan: execution mode, a DAG of steps, selection reasons and rejected alternatives,
 * and a full cost estimate. Plans that cannot fit the user's budget are rejected before anything runs.
 */

export type StepKind = "cmc" | "listing" | "validation" | "synthesis";

export interface PlanStep {
  key: string;
  kind: StepKind;
  title: string;
  listingId: string | null;
  versionId: string | null;
  capabilityIds: string[];
  dependsOn: string[];
  params: Record<string, unknown>;
  estimatedCostAtomic: string;
  selection: {
    reason: string;
    scores: Record<string, number>;
    priceAtomic: string;
    sampleSize: number;
    alternatives: Array<{ listingId: string; versionId: string; name: string; total: number; priceAtomic: string }>;
  } | null;
}

export interface CostLine {
  category: "marketplace_service" | "platform_fee" | "cmc_data" | "orchestration" | "validation" | "network";
  label: string;
  amountAtomic: string;
  note?: string;
}

/** How the request was understood: by an AI model, by a fallback model, or by the rule-based parser. Shown to the user. */
export interface ModelStatus {
  mode: "model" | "fallback_model" | "rules_fallback" | "rules";
  /** Main configured provider ("gemini", "anthropic", "openai"), or null when none is configured. */
  provider: string | null;
  /** Model that answered (model / fallback_model modes). */
  model: string | null;
  /** Why no model answered (rules_fallback mode). */
  reason?: import("../llm/adapter").ModelFailureKind;
}

export interface Plan {
  /** Set by the workflow service after intent extraction. */
  modelStatus?: ModelStatus;
  mode: "direct" | "single" | "multi";
  steps: PlanStep[];
  /** totalAtomic = expected cost; maxAtomic = worst case including bounded fallbacks (what gets reserved). */
  estimate: { lines: CostLine[]; totalAtomic: string; maxAtomic: string; cmcRequests: number; dataAccess: string };
  feasible: boolean;
  rejectionReason: string | null;
  rejected: Rejection[];
  uncovered: string[];
  assumptions: string[];
  warnings: string[];
}

const EST_REQUESTS: Record<string, (n: number) => number> = {
  "cmc.quotes": () => 0, // served by the shared snapshot (cache)
  "cmc.listings": () => 1,
  "cmc.global": () => 1,
  "cmc.fear_greed": () => 1,
  "cmc.derivatives": (n) => Math.min(Math.max(n, 1), 3),
  "cmc.liquidations": () => 1,
  "cmc.liquidations_total": () => 1,
  "cmc.dex_search": () => 1,
  "cmc.dex_pools": () => 1,
  "cmc.dex_liquidity": () => 1,
  "cmc.dex_security": () => 1,
  "cmc.dex_pair": () => 1,
};

function perRequestCost(): { atomic: bigint; label: string } {
  const cfg = config();
  if (cfg.cmc.mode === "x402") return { atomic: cfg.cmc.x402.estimatedPriceAtomic, label: "CoinMarketCap x402 (pay per request, price read from each 402 response)" };
  if (cfg.cmc.mode === "fixtures") return { atomic: 0n, label: "Development fixtures (no CoinMarketCap requests)" };
  if (cfg.cmc.mode === "public") return { atomic: 0n, label: "CoinMarketCap keyless public API" };
  return { atomic: cfg.cmc.creditCostAtomic, label: "CoinMarketCap Pro API key (subscription credits)" };
}

export interface PlanInput {
  intent: TaskIntent;
  assets: ResolvedAsset[];
  holdings: Holding[];
  records: ListingRecord[];
  preference: Preference;
  budgetAtomic: bigint;
  maxPerTaskAtomic: bigint;
  capabilityMatrix: CapabilityState[];
  llmAvailable: boolean;
  pinnedListingId?: string | null;
  orchestrationSpentAtomic: bigint;
}

export function buildPlan(p: PlanInput): Plan {
  const assumptions: string[] = [];
  const warnings: string[] = [];
  const cmcAssets = p.assets.filter((a) => a.cmcId);
  const req = perRequestCost();
  const steps: PlanStep[] = [];

  const snapshotRequests = (cmcAssets.length ? 1 : 0) + (p.intent.kind === "market_overview" && !p.intent.requiredCapabilities.length ? 1 : 0);
  steps.push({
    key: "s1",
    kind: "cmc",
    title: "Fetch CoinMarketCap reference snapshot",
    listingId: null,
    versionId: null,
    capabilityIds: [],
    dependsOn: [],
    params: { cmcIds: cmcAssets.map((a) => a.cmcId), includeGlobal: p.intent.kind === "market_overview" && !p.intent.requiredCapabilities.length, metrics: p.intent.metrics },
    estimatedCostAtomic: (BigInt(snapshotRequests) * req.atomic).toString(),
    selection: null,
  });

  let mode: Plan["mode"] = "direct";
  let rejected: Rejection[] = [];
  let uncovered: string[] = [];
  let serviceTotal = 0n;
  let cmcRequests = snapshotRequests;
  const lines: CostLine[] = [];
  let rejectionReason: string | null = null;

  const required = p.pinnedListingId
    ? (p.records.find((r) => r.listing.id === p.pinnedListingId)?.capabilities ?? []).filter((c) => p.intent.requiredCapabilities.length === 0 || p.intent.requiredCapabilities.includes(c)).slice(0, 8)
    : p.intent.requiredCapabilities;
  const effectiveRequired = p.pinnedListingId && required.length === 0 ? (p.records.find((r) => r.listing.id === p.pinnedListingId)?.capabilities ?? []) : required;

  if (p.intent.kind === "claim_check") {
    steps.push({ key: "s2", kind: "validation", title: "Validate the stated claims against CoinMarketCap", listingId: null, versionId: null, capabilityIds: [], dependsOn: ["s1"], params: { claims: p.intent.claimsToCheck }, estimatedCostAtomic: "0", selection: null });
  } else if (effectiveRequired.length > 0) {
    const ctx = {
      required: effectiveRequired,
      assets: p.assets,
      hasHoldings: p.holdings.length > 0,
      preference: p.preference,
      maxPerTaskAtomic: p.maxPerTaskAtomic,
      budgetAtomic: p.budgetAtomic,
      llmAvailable: p.llmAvailable,
      capabilityMatrix: p.capabilityMatrix,
      pinnedListingId: p.pinnedListingId,
    };
    let ranked = rankCandidates(p.records, ctx);
    let cover = selectCover(ranked.eligible, effectiveRequired, p.budgetAtomic);
    // If the preferred choice cannot fit the budget, retry optimizing purely for cost before giving up.
    if (cover.uncovered.length && p.preference !== "lowest_cost") {
      const cheap = rankCandidates(p.records, { ...ctx, preference: "lowest_cost" });
      const cheapCover = selectCover(cheap.eligible, effectiveRequired, p.budgetAtomic);
      if (cheapCover.uncovered.length < cover.uncovered.length) {
        ranked = cheap;
        cover = cheapCover;
        warnings.push("The preferred plan exceeded the budget; switched to the lowest-cost eligible agents.");
      }
    }
    rejected = ranked.rejected;
    uncovered = cover.uncovered;

    // Capabilities that no affordable listing can cover.
    if (uncovered.length) {
      // Candidates blocked only by price (budget or per-task limit) still tell us the minimum feasible cost.
      const priceOnly = (r: Rejection) => r.reasons.every((x) => x.includes("budget") || x.includes("per-task"));
      const blockedByPrice = new Set(ranked.rejected.filter(priceOnly).map((r) => r.listingId));
      const pool = p.records.filter((r) => ranked.eligible.some((e) => e.listingId === r.listing.id) || blockedByPrice.has(r.listing.id));
      const cheapestFor = (cap: string) =>
        pool.filter((r) => r.capabilities.includes(cap)).reduce<ListingRecord | null>((m, r) => (!m || r.version.priceAtomic < m.version.priceAtomic ? r : m), null);
      const overBudget = uncovered.filter((c) => cheapestFor(c) !== null);
      const unavailable = uncovered.filter((c) => cheapestFor(c) === null);
      if (overBudget.length) {
        const extra = [...new Set(overBudget.map((c) => cheapestFor(c)!))].reduce((s, r) => s + r.version.priceAtomic, 0n);
        rejectionReason = `The plan needs ${overBudget.map((c) => capabilityById(c)?.name ?? c).join(", ")}, which cannot be covered within the ${(Number(p.budgetAtomic) / 1e6).toFixed(2)} USDC budget or your per-task limit (at least ${(Number(cover.spent + extra) / 1e6).toFixed(2)} USDC of service fees required).`;
      }
      if (unavailable.length) {
        warnings.push(`No eligible listing currently provides: ${unavailable.map((c) => capabilityById(c)?.name ?? c).join(", ")}. That part of the request will be reported as unavailable.`);
      }
    }

    let i = 2;
    for (const sel of cover.selections) {
      const c = sel.candidate;
      const tools = c.record.manifest.cmcTools;
      const est = tools.reduce((s, t) => s + (EST_REQUESTS[t]?.(cmcAssets.length) ?? 1), 0);
      cmcRequests += est;
      serviceTotal += c.priceAtomic;
      steps.push({
        key: `s${i++}`,
        kind: "listing",
        title: `${c.name}: ${sel.assigned.map((a) => capabilityById(a)?.name ?? a).join(", ")}`,
        listingId: c.listingId,
        versionId: c.versionId,
        capabilityIds: sel.assigned,
        dependsOn: ["s1"],
        params: { ...p.intent.params, query: p.intent.assets.find((a) => a.contractAddress || a.symbol)?.symbol ?? undefined },
        estimatedCostAtomic: (c.priceAtomic + BigInt(est) * req.atomic).toString(),
        selection: {
          reason: sel.reason,
          scores: c.scores as unknown as Record<string, number>,
          priceAtomic: c.priceAtomic.toString(),
          sampleSize: c.sampleSize,
          alternatives: sel.alternatives.slice(0, 4).map((a) => ({ listingId: a.listingId, versionId: a.versionId, name: a.name, total: a.scores.total, priceAtomic: a.priceAtomic.toString() })),
        },
      });
    }
    const listingKeys = steps.filter((s) => s.kind === "listing").map((s) => s.key);
    mode = listingKeys.length === 0 ? "direct" : listingKeys.length === 1 ? "single" : "multi";
    if (listingKeys.length) {
      steps.push({ key: `s${i++}`, kind: "validation", title: "Validate agent claims against CoinMarketCap", listingId: null, versionId: null, capabilityIds: [], dependsOn: listingKeys, params: {}, estimatedCostAtomic: "0", selection: null });
    }
    if (!listingKeys.length && !rejectionReason && uncovered.length === effectiveRequired.length) {
      rejectionReason = rejectionReason ?? "No eligible marketplace listing can serve this request right now.";
    }
  }

  const lastKeys = steps.filter((s) => s.kind === "validation").map((s) => s.key);
  const synthDeps = lastKeys.length ? lastKeys : steps.filter((s) => s.kind !== "synthesis").map((s) => s.key);
  steps.push({ key: `s${steps.length + 1}`, kind: "synthesis", title: "Consolidate validated results", listingId: null, versionId: null, capabilityIds: [], dependsOn: synthDeps, params: {}, estimatedCostAtomic: "0", selection: null });

  // Cost estimate
  const feeBps = config().payments.platformFeeBps;
  const split = splitServicePrice(serviceTotal, feeBps);
  if (serviceTotal > 0n) {
    lines.push({ category: "marketplace_service", label: "Creator service fees", amountAtomic: split.creator.toString() });
    lines.push({ category: "platform_fee", label: `Platform fee (${feeBps / 100}% of service price)`, amountAtomic: split.platform.toString() });
  }
  const cmcCost = BigInt(cmcRequests) * req.atomic;
  lines.push({ category: "cmc_data", label: "CoinMarketCap data", amountAtomic: cmcCost.toString(), note: `${req.label}; ~${cmcRequests} uncached request(s) expected` });
  const synthesisLlm = mode === "direct" ? 0n : estimateLlmCost(2500, 700);
  const narrationLlm = 0n; // included in listing prices
  lines.push({ category: "orchestration", label: "Orchestration (intent + synthesis)", amountAtomic: (p.orchestrationSpentAtomic + synthesisLlm + narrationLlm).toString(), note: p.llmAvailable ? "LLM token usage" : "Rule-based orchestrator — no LLM cost" });
  lines.push({ category: "validation", label: "Deterministic validation", amountAtomic: "0", note: "Reference lookups reuse the snapshot cache" });
  lines.push({ category: "network", label: "Network fees", amountAtomic: "0", note: config().payments.mode === "testnet" ? "x402 exact scheme: the facilitator submits the transfer and pays gas" : "Simulated payments — no network transaction" });
  const total = lines.reduce((s, l) => s + BigInt(l.amountAtomic), 0n);
  // Fallback headroom: the executor may try up to two alternatives per step; reserve for the worst case,
  // capped at the user's budget so the hard limit is never exceeded.
  let headroom = 0n;
  for (const st of steps.filter((x) => x.kind === "listing" && x.selection)) {
    const chosen = BigInt(st.selection!.priceAtomic);
    const alts = st.selection!.alternatives.slice(0, 2).map((a) => BigInt(a.priceAtomic));
    const worst = alts.reduce((m, a) => (a > m ? a : m), chosen);
    headroom += worst - chosen;
  }
  const maxTotal = total + headroom > p.budgetAtomic ? (total > p.budgetAtomic ? total : p.budgetAtomic) : total + headroom;

  if (!rejectionReason && total > p.budgetAtomic) {
    rejectionReason = `Estimated total ${(Number(total) / 1e6).toFixed(4)} USDC exceeds the ${(Number(p.budgetAtomic) / 1e6).toFixed(2)} USDC budget.`;
  }
  if (p.intent.kind === "unsupported") rejectionReason = "Sandora handles cryptocurrency market intelligence. This request is outside that scope.";
  if (p.holdings.length === 0 && effectiveRequired.some((c) => c.startsWith("portfolio."))) assumptions.push("No quantities provided — portfolio analysis uses equal USD weights and omits valuation.");
  if (p.intent.params.fundingIntervalHours) assumptions.push(`Funding interval of ${p.intent.params.fundingIntervalHours}h supplied by you is used for holding-cost estimates.`);

  return {
    mode,
    steps,
    estimate: { lines, totalAtomic: total.toString(), maxAtomic: maxTotal.toString(), cmcRequests, dataAccess: req.label },
    feasible: rejectionReason === null,
    rejectionReason,
    rejected,
    uncovered,
    assumptions,
    warnings,
  };
}
