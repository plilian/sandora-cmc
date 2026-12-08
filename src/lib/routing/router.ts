import type { ResolvedAsset } from "../agents/contract";
import { GATEWAY_TOOLS } from "../cmc/endpoints";
import type { CapabilityState } from "../cmc/gateway";
import type { ListingRecord } from "../registry/listings";

/**
 * Routing & optimization engine. Phase 1 removes candidates that violate hard constraints (each rejection is
 * recorded with its reason). Phase 2 ranks eligible candidates with normalized, preference-weighted scores.
 * Phase 3 selects the minimum set of listings that covers the required capabilities within budget.
 */

export type Preference = "balanced" | "lowest_cost" | "highest_quality" | "fastest";

export const WEIGHTS: Record<Preference, { relevance: number; quality: number; cost: number; latency: number; validation: number; freshness: number }> = {
  balanced: { relevance: 0.3, quality: 0.25, cost: 0.2, latency: 0.1, validation: 0.1, freshness: 0.05 },
  lowest_cost: { relevance: 0.25, quality: 0.15, cost: 0.4, latency: 0.05, validation: 0.1, freshness: 0.05 },
  highest_quality: { relevance: 0.25, quality: 0.35, cost: 0.05, latency: 0.05, validation: 0.25, freshness: 0.05 },
  fastest: { relevance: 0.25, quality: 0.15, cost: 0.1, latency: 0.35, validation: 0.1, freshness: 0.05 },
};

/** Neutral, *not perfect*, assumption for listings without evidence. */
export const UNKNOWN_QUALITY = 0.5;
export const MIN_RELIABILITY = 0.3;

export interface RoutingContext {
  required: string[];
  assets: ResolvedAsset[];
  hasHoldings: boolean;
  preference: Preference;
  maxPerTaskAtomic: bigint;
  budgetAtomic: bigint;
  llmAvailable: boolean;
  capabilityMatrix: CapabilityState[];
  pinnedListingId?: string | null;
}

export interface ScoreBreakdown {
  relevance: number;
  quality: number;
  cost: number;
  latency: number;
  validation: number;
  freshness: number;
  total: number;
}

export interface ScoredCandidate {
  listingId: string;
  versionId: string;
  name: string;
  type: string;
  priceAtomic: bigint;
  expectedLatencyMs: number;
  covers: string[];
  scores: ScoreBreakdown;
  sampleSize: number;
  confidence: number;
  record: ListingRecord;
}

export interface Rejection {
  listingId: string;
  name: string;
  reasons: string[];
}

const TOKEN_CAPS = new Set(["token.security", "token.identity", "dex.liquidity"]);

export function hardConstraints(rec: ListingRecord, ctx: RoutingContext): string[] {
  const reasons: string[] = [];
  const covers = rec.capabilities.filter((c) => ctx.required.includes(c));
  if (covers.length === 0) reasons.push("Does not provide any required capability");
  if (rec.listing.status !== "approved" || rec.version.status !== "approved") reasons.push(`Listing is ${rec.listing.status}`);
  if (rec.version.priceAtomic > ctx.maxPerTaskAtomic) reasons.push("Price exceeds your per-task spending limit");
  if (rec.version.priceAtomic > ctx.budgetAtomic) reasons.push("Price exceeds the remaining budget");
  if (rec.reputation && rec.reputation.sampleSize >= 5 && rec.reputation.score < MIN_RELIABILITY) reasons.push(`Reliability score ${rec.reputation.score.toFixed(2)} is below the minimum ${MIN_RELIABILITY}`);
  if (rec.latestBenchmark && rec.latestBenchmark.status === "failed") reasons.push("Latest mandatory benchmark failed");
  if (rec.manifest.execution.kind === "llm" && !ctx.llmAvailable) reasons.push("Requires a language model, but none is configured");
  if (rec.manifest.execution.kind === "external" && rec.external?.healthStatus === "unhealthy") reasons.push("External endpoint failed its latest health check");

  // Applicability to the requested assets.
  if (covers.length && covers.every((c) => TOKEN_CAPS.has(c))) {
    const tokenAssets = ctx.assets.filter((a) => a.contractAddress);
    if (ctx.assets.length > 0 && tokenAssets.length === 0) reasons.push("Applies to on-chain tokens; the requested assets are native coins without contracts");
    const chains = rec.manifest.supportedChains;
    if (chains.length && tokenAssets.length && !tokenAssets.some((a) => a.chain && chains.includes(a.chain))) reasons.push(`Supports ${chains.join(", ")} only`);
  }

  // Data-source availability under the current CMC access plan.
  const endpoints = rec.manifest.cmcTools
    .map((t) => GATEWAY_TOOLS.find((g) => g.id === t)?.endpoint)
    .filter((e): e is (typeof GATEWAY_TOOLS)[number]["endpoint"] => !!e);
  for (const e of endpoints) {
    const state = ctx.capabilityMatrix.find((c) => c.endpointId === e);
    if (state && (state.status === "restricted" || state.status === "not_supported")) reasons.push(`Required CoinMarketCap endpoint ${state.path} is unavailable under the current access plan`);
  }
  return reasons;
}

export function rankCandidates(records: ListingRecord[], ctx: RoutingContext): { eligible: ScoredCandidate[]; rejected: Rejection[] } {
  const rejected: Rejection[] = [];
  const eligibleRecs: ListingRecord[] = [];
  for (const r of records) {
    if (ctx.pinnedListingId && r.listing.id !== ctx.pinnedListingId) continue;
    const reasons = hardConstraints(r, ctx);
    if (reasons.length) {
      if (r.capabilities.some((c) => ctx.required.includes(c))) rejected.push({ listingId: r.listing.id, name: r.listing.name, reasons });
    } else eligibleRecs.push(r);
  }
  const prices = eligibleRecs.map((r) => r.version.priceAtomic);
  const minPrice = prices.length ? prices.reduce((a, b) => (a < b ? a : b)) : 0n;
  const minLatency = eligibleRecs.length ? Math.min(...eligibleRecs.map((r) => r.version.expectedLatencyMs)) : 1;
  const w = WEIGHTS[ctx.preference];

  const eligible = eligibleRecs.map((r): ScoredCandidate => {
    const covers = r.capabilities.filter((c) => ctx.required.includes(c));
    const recall = covers.length / Math.max(1, ctx.required.length);
    const precision = covers.length / Math.max(1, r.capabilities.length);
    const relevance = 0.7 * recall + 0.3 * precision;
    const quality = r.reputation ? r.reputation.score : UNKNOWN_QUALITY;
    const price = r.version.priceAtomic;
    const cost = price === 0n ? 1 : Number((minPrice * 10_000n) / price) / 10_000;
    const latency = minLatency / Math.max(1, r.version.expectedLatencyMs);
    const validation = r.reputation?.validationPassRate ?? r.reputation?.benchmarkAccuracy ?? UNKNOWN_QUALITY;
    const freshness = r.manifest.execution.kind === "external" ? 0.6 : r.manifest.cmcTools.length ? 1 : 0.6;
    const total = relevance * w.relevance + quality * w.quality + cost * w.cost + latency * w.latency + validation * w.validation + freshness * w.freshness;
    const round = (n: number) => Math.round(n * 1000) / 1000;
    return {
      listingId: r.listing.id,
      versionId: r.version.id,
      name: r.listing.name,
      type: r.listing.type,
      priceAtomic: price,
      expectedLatencyMs: r.version.expectedLatencyMs,
      covers,
      scores: { relevance: round(relevance), quality: round(quality), cost: round(cost), latency: round(latency), validation: round(validation), freshness: round(freshness), total: round(total) },
      sampleSize: r.reputation?.sampleSize ?? 0,
      confidence: r.reputation?.confidence ?? 0,
      record: r,
    };
  });
  eligible.sort((a, b) => b.scores.total - a.scores.total || (a.priceAtomic < b.priceAtomic ? -1 : 1));
  return { eligible, rejected };
}

export interface Selection {
  candidate: ScoredCandidate;
  assigned: string[];
  alternatives: ScoredCandidate[];
  reason: string;
}

/**
 * Greedy weighted set cover: repeatedly pick the candidate with the best (new coverage × score) per unit
 * price that still fits the budget. Stops when everything is covered — never adds agents for show.
 */
export function selectCover(eligible: ScoredCandidate[], required: string[], budgetAtomic: bigint): { selections: Selection[]; uncovered: string[]; spent: bigint } {
  const remaining = new Set(required);
  const selections: Selection[] = [];
  let spent = 0n;
  const used = new Set<string>();
  while (remaining.size) {
    let best: { c: ScoredCandidate; gain: string[]; value: number } | null = null;
    for (const c of eligible) {
      if (used.has(c.listingId)) continue;
      const gain = c.covers.filter((x) => remaining.has(x));
      if (!gain.length) continue;
      if (spent + c.priceAtomic > budgetAtomic) continue;
      const priceUsd = Number(c.priceAtomic) / 1e6;
      const value = (gain.length * c.scores.total) / (0.05 + priceUsd);
      if (!best || value > best.value) best = { c, gain, value };
    }
    if (!best) break;
    used.add(best.c.listingId);
    spent += best.c.priceAtomic;
    for (const g of best.gain) remaining.delete(g);
    const alternatives = eligible.filter((e) => e.listingId !== best!.c.listingId && e.covers.some((x) => best!.gain.includes(x)));
    selections.push({
      candidate: best.c,
      assigned: best.gain,
      alternatives,
      reason: `Covers ${best.gain.join(", ")} with score ${best.c.scores.total.toFixed(2)} (relevance ${best.c.scores.relevance}, quality ${best.c.scores.quality}${best.c.sampleSize ? ` from ${best.c.sampleSize} runs` : ", no runtime history yet"}, cost ${best.c.scores.cost}).`,
    });
  }
  return { selections, uncovered: [...remaining], spent };
}
