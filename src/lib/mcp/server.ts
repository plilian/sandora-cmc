import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { CurrentUser } from "../auth/session";
import { config } from "../config";
import { getDb } from "../db/client";
import { workflows } from "../db/schema";
import { getGateway } from "../cmc";
import { HttpError } from "../http";
import { formatUsd, parseUsdc } from "../money";
import { getPolicy } from "../payments/service";
import { createWorkflow } from "../orchestrator/workflows";
import { resumeIfStale } from "../orchestrator/executor";
import type { Plan } from "../orchestrator/planner";
import type { WorkflowResult } from "../orchestrator/synthesis";
import { searchListings } from "../registry/public";
import { ReferenceProvider } from "../validation/reference";
import { validateClaim, type ClaimValidation } from "../validation/validator";
import type { Claim, ResolvedAsset } from "../agents/contract";
import { usd } from "../agents/builtin/helpers";

/**
 * Sandora as an MCP server (Streamable HTTP, stateless, JSON responses).
 *
 * Other AI agents (Claude, IDE assistants, custom MCP clients) can ask Sandora questions, fact-check numbers against
 * CoinMarketCap and browse the marketplace. Authentication is a Sandora API key, so every call runs as that user,
 * inside that user's spending policy. An MCP client can never approve spending: a plan above the user's own
 * auto-approval threshold waits for the person to approve it in the web app.
 */

export const MCP_SERVER_INFO = { name: "sandora", version: "1.1.0" };

const TERMINAL = new Set(["completed", "partial", "failed", "rejected", "cancelled", "awaiting_approval", "needs_input"]);

const STATEMENT_METRICS = {
  price: { scope: "asset", unit: "USD", label: "price" },
  volume_24h: { scope: "asset", unit: "USD", label: "24h volume" },
  market_cap: { scope: "asset", unit: "USD", label: "market cap" },
  fully_diluted_market_cap: { scope: "asset", unit: "USD", label: "fully diluted market cap" },
  percent_change_1h: { scope: "asset", unit: "percent", label: "1h change" },
  percent_change_24h: { scope: "asset", unit: "percent", label: "24h change" },
  percent_change_7d: { scope: "asset", unit: "percent", label: "7d change" },
  percent_change_30d: { scope: "asset", unit: "percent", label: "30d change" },
  market_cap_dominance: { scope: "asset", unit: "percent", label: "market cap dominance" },
  circulating_supply: { scope: "asset", unit: "units", label: "circulating supply" },
  total_market_cap: { scope: "global", unit: "USD", label: "total crypto market cap" },
  total_volume_24h: { scope: "global", unit: "USD", label: "total 24h volume" },
  btc_dominance: { scope: "global", unit: "percent", label: "BTC dominance" },
  eth_dominance: { scope: "global", unit: "percent", label: "ETH dominance" },
  stablecoin_market_cap: { scope: "global", unit: "USD", label: "stablecoin market cap" },
  derivatives_volume_24h: { scope: "global", unit: "USD", label: "derivatives 24h volume" },
  fear_greed_index: { scope: "global", unit: "index", label: "CMC Fear & Greed index" },
} as const;
type StatementMetric = keyof typeof STATEMENT_METRICS;
const METRIC_NAMES = Object.keys(STATEMENT_METRICS) as [StatementMetric, ...StatementMetric[]];

function text(t: string, isError = false) {
  return { content: [{ type: "text" as const, text: t }], ...(isError ? { isError: true } : {}) };
}

function runUrl(id: string) {
  return `${config().appUrl.replace(/\/$/, "")}/runs/${id}`;
}

function fmtValue(value: number | string, unit: string) {
  if (typeof value === "string") return value;
  const u = unit.toLowerCase();
  if (u === "usd") return usd(value);
  if (u === "percent" || u === "%") return `${value.toFixed(2)}%`;
  if (u === "ratio") return value.toPrecision(4);
  return value.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

function fmtTime(iso: string | null | undefined) {
  return iso ? `${new Date(iso).toISOString().replace("T", " ").slice(0, 16)} UTC` : "time n/a";
}

/* ───────────────────────── workflow summaries ───────────────────────── */

async function waitForWorkflow(id: string, userId: string, waitMs: number) {
  const db = await getDb();
  const deadline = Date.now() + waitMs;
  for (;;) {
    const [w] = await db.select().from(workflows).where(and(eq(workflows.id, id), eq(workflows.userId, userId)));
    if (!w) throw new HttpError(404, "Workflow not found");
    if (TERMINAL.has(w.status) || Date.now() >= deadline) return w;
    if (w.status === "running" || w.status === "approved") await resumeIfStale(id);
    await new Promise((r) => setTimeout(r, 250));
  }
}

export async function describeWorkflow(w: typeof workflows.$inferSelect, user: { id: string }): Promise<string> {
  const plan = w.plan as Plan | null;
  const result = w.result as WorkflowResult | null;
  const lines: string[] = [`Sandora workflow ${w.id}: ${w.status.replace("_", " ")}${w.mode ? ` (${w.mode} mode)` : ""}`, `Question: ${w.query}`];

  if (plan?.modelStatus?.mode === "rules_fallback") {
    lines.push("Note: Sandora's AI model was unavailable for this request, so it was planned in rule-based mode. Every number is still checked against CoinMarketCap.");
  }
  if (plan) {
    const agents = plan.steps.filter((s) => s.kind === "listing").map((s) => s.title.split(":")[0]);
    lines.push(`Plan: ${agents.length ? agents.join(", ") : "CoinMarketCap tools only, no marketplace agent"}. Estimated cost ${formatUsd(BigInt(plan.estimate.totalAtomic))} (at most ${formatUsd(BigInt(plan.estimate.maxAtomic))}).`);
  }

  if (w.status === "awaiting_approval") {
    const policy = await getPolicy(await getDb(), user.id);
    const keyReason = w.apiKeyId && /API key/.test(w.statusReason ?? "") ? w.statusReason : null;
    lines.push(
      "",
      keyReason ?? `This plan needs the account owner's approval: its cost is above the auto-approval limit${policy ? ` of ${formatUsd(policy.autoApproveBelowAtomic)}` : ""} and above what this API key may start on its own.`,
      "Sandora never lets an MCP client approve spending. Ask the user to approve it here (or to raise this key's spending cap on their Sandora dashboard), then call get_workflow with this ID:",
      runUrl(w.id),
    );
    return lines.join("\n");
  }
  if (w.status === "rejected" || w.status === "needs_input" || w.status === "cancelled") {
    lines.push("", w.statusReason ?? "No reason recorded.");
    return lines.join("\n");
  }
  if (!result) {
    lines.push("", `Still running. Call get_workflow with ID ${w.id} in a few seconds. Live trace: ${runUrl(w.id)}`);
    return lines.join("\n");
  }

  lines.push(`Data: ${result.dataSource === "live" ? "live CoinMarketCap data" : result.dataSource === "fixture" ? "DEVELOPMENT FIXTURES, not live market data" : result.dataSource}.`);
  if (result.fixtureNotice) lines.push(result.fixtureNotice);
  lines.push("", result.headline, result.summary);

  if (result.claimChecks?.length) {
    lines.push("", "Claim checks:");
    for (const c of result.claimChecks) {
      lines.push(`- ${c.symbol} ${c.metric} = ${fmtValue(c.claimed, c.unit)}: ${c.validation.status.replace("_", " ")}. ${c.validation.reason.replace(/\.$/, "")}.${c.validation.referenceValue ? ` CoinMarketCap: ${fmtValue(Number(c.validation.referenceValue), c.unit)}.` : ""}`);
    }
  }

  const facts = result.sections.flatMap((s) => s.claims.filter((c) => c.validation && ["verified", "partially_verified"].includes(c.validation.status)).map((c) => ({ c, agent: s.name })));
  if (facts.length) {
    const totals = Object.entries(result.validationTotals).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", ");
    lines.push("", `Facts checked against CoinMarketCap (${totals}):`);
    for (const { c, agent } of facts.slice(0, 25)) {
      lines.push(`- ${c.label ?? `${c.asset?.symbol ?? ""} ${c.metric}`.trim()}: ${fmtValue(c.value, c.unit)} (${c.validation!.status.replace("_", " ")}, ${agent}, ${fmtTime(c.sourceTimestamp)})`);
    }
    if (facts.length > 25) lines.push(`- …and ${facts.length - 25} more in the full trace.`);
  }
  const interpretations = result.sections.flatMap((s) => s.conclusions.filter((k) => !k.flagged && k.kind === "interpretation").map((k) => `- ${s.name}: ${k.text}`));
  if (interpretations.length) lines.push("", "Interpretations (labelled as such, not verified facts):", ...interpretations.slice(0, 10));
  if (result.limitations.length) lines.push("", "Limitations:", ...result.limitations.slice(0, 8).map((l) => `- ${l}`));

  const actual = w.actual as { chargedTotalAtomic?: string; simulated?: boolean } | null;
  if (actual?.chargedTotalAtomic) lines.push("", `Charged: ${formatUsd(BigInt(actual.chargedTotalAtomic))}${actual.simulated ? " (simulated payment, no real funds moved)" : ""}.`);
  lines.push(`${result.attribution.replace(/\.$/, "")}. Full trace and receipt: ${runUrl(w.id)}`);
  return lines.join("\n");
}

/* ───────────────────────── statement checks ───────────────────────── */

export const StatementSchema = z.object({
  metric: z.enum(METRIC_NAMES).describe("What the number measures."),
  symbol: z.string().trim().max(20).optional().describe("Ticker such as BTC. Required for asset metrics, ignored for market-wide metrics."),
  value: z.number().finite().describe("The number being claimed, in the metric's unit: USD amounts in dollars, percentages as 2.5 for 2.5%, the Fear & Greed index as 0 to 100."),
});

export async function checkStatements(statements: Array<z.infer<typeof StatementSchema>>, userId: string) {
  const gw = getGateway();
  const ctx = { userId };
  const symbols = [...new Set(statements.filter((s) => STATEMENT_METRICS[s.metric].scope === "asset" && s.symbol).map((s) => s.symbol!.toUpperCase()))];
  const assets: ResolvedAsset[] = [];
  const notes: string[] = [];
  if (symbols.length) {
    const map = await gw.map(symbols, ctx);
    if (!map.ok) notes.push(`Symbol lookup unavailable: ${map.error.message}`);
    else
      for (const sym of symbols) {
        const best = map.data.filter((m) => m.symbol.toUpperCase() === sym && m.isActive).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9))[0];
        if (!best) {
          notes.push(`${sym} was not found on CoinMarketCap.`);
          continue;
        }
        assets.push({ key: `cmc:${best.cmcId}`, cmcId: best.cmcId, symbol: best.symbol, name: best.name, slug: best.slug, kind: "coin", chain: null, contractAddress: null, pegTarget: null });
      }
  }
  const refs = new ReferenceProvider(gw, ctx);
  const ids = assets.map((a) => a.cmcId!).filter(Boolean);
  if (ids.length) await refs.prefetchQuotes(ids);

  const results: Array<{ statement: z.infer<typeof StatementSchema>; validation: ClaimValidation | null; note?: string }> = [];
  for (const [i, s] of statements.entries()) {
    const def = STATEMENT_METRICS[s.metric];
    if (def.scope === "asset" && !s.symbol) {
      results.push({ statement: s, validation: null, note: `${s.metric} needs a symbol.` });
      continue;
    }
    const asset = def.scope === "asset" ? assets.find((a) => a.symbol.toUpperCase() === s.symbol!.toUpperCase()) : undefined;
    if (def.scope === "asset" && !asset) {
      results.push({ statement: s, validation: null, note: `${s.symbol!.toUpperCase()} could not be resolved on CoinMarketCap.` });
      continue;
    }
    const claim: Claim = {
      id: `s${i + 1}`,
      scope: def.scope,
      asset: asset ? { cmcId: asset.cmcId, symbol: asset.symbol } : null,
      metric: s.metric,
      value: s.value,
      unit: def.unit,
      currency: def.unit === "USD" ? "USD" : null,
      source: "Statement submitted through the Sandora MCP server",
      sourceTimestamp: null,
    };
    results.push({ statement: s, validation: await validateClaim(claim, { refs, assets, holdings: [], statementMode: true }) });
  }
  return { results, notes, fixture: gw.isFixtureMode };
}

function describeChecks(r: Awaited<ReturnType<typeof checkStatements>>): string {
  const lines: string[] = ["Fact check against CoinMarketCap reference data:"];
  if (r.fixture) lines.push("NOTE: this instance runs on DEVELOPMENT FIXTURES, not live CoinMarketCap data.");
  for (const { statement: s, validation: v, note } of r.results) {
    const def = STATEMENT_METRICS[s.metric];
    const subject = `${def.scope === "asset" ? `${s.symbol!.toUpperCase()} ` : ""}${def.label} = ${fmtValue(s.value, def.unit)}`;
    if (!v) {
      lines.push(`- ${subject}: not checked. ${note ?? ""}`.trim());
      continue;
    }
    const ref = v.referenceValue !== null ? ` CoinMarketCap: ${fmtValue(Number(v.referenceValue), def.unit)} (${fmtTime(v.referenceTimestamp)}).` : "";
    lines.push(`- ${subject}: ${v.status.replace("_", " ").toUpperCase()}. ${v.reason.replace(/\.$/, "")}.${ref}`);
  }
  if (r.notes.length) lines.push("", ...r.notes);
  lines.push("", "Verified = within tolerance of CoinMarketCap's latest value; partially verified = close; contradicted = outside tolerance. Data provided by CoinMarketCap.");
  return lines.join("\n");
}

/* ───────────────────────── server ───────────────────────── */

export function buildMcpServer(user: CurrentUser) {
  const server = new McpServer(MCP_SERVER_INFO, {
    instructions:
      "Sandora answers crypto market questions with specialized agents whose every number is checked against CoinMarketCap. " +
      "Use ask_sandora for questions, check_numbers to fact-check figures before you state them, find_agents to browse the marketplace, " +
      "and get_workflow to read a run. Paid plans above the user's auto-approval limit wait for the user's approval in the web app; you cannot approve them.",
  });

  server.registerTool(
    "ask_sandora",
    {
      title: "Ask Sandora",
      description:
        "Ask a crypto market question in plain language (prices, market conditions, a portfolio, funding rates, token liquidity and security, stablecoin pegs). " +
        "Sandora picks the minimum set of agents, runs them on CoinMarketCap data and checks every number. Simple price questions use CoinMarketCap tools directly at no agent fee. " +
        "Runs that cost more than the user's auto-approval limit are created but wait for the user to approve them in the web app.",
      inputSchema: {
        question: z.string().trim().min(3).max(2000).describe("The question, e.g. 'Analyze my BTC, ETH and SOL portfolio' or 'Is USDC holding its peg?'"),
        budget_usd: z.string().regex(/^\d+(\.\d{1,6})?$/).default("1").describe("Maximum the user is willing to spend on this run, in USDC (simulated on demo instances)."),
        preference: z.enum(["balanced", "lowest_cost", "highest_quality", "fastest"]).default("balanced"),
        holdings: z.string().max(500).optional().describe("Optional quantities, e.g. '0.5 BTC, 4 ETH, 120 SOL'."),
        wait_seconds: z.number().int().min(0).max(50).default(40).describe("How long to wait for the result before returning the workflow ID."),
      },
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const id = await createWorkflow(user, { query: args.question, budgetUsd: args.budget_usd, preference: args.preference, holdings: args.holdings }, "api");
        const w = await waitForWorkflow(id, user.id, args.wait_seconds * 1000);
        return text(await describeWorkflow(w, user));
      } catch (err) {
        return text(err instanceof HttpError ? err.message : `Sandora could not start the workflow: ${(err as Error).message}`, true);
      }
    },
  );

  server.registerTool(
    "get_workflow",
    {
      title: "Get a Sandora workflow",
      description: "Read the status, verified facts, interpretations, limitations and cost of a workflow started with ask_sandora.",
      inputSchema: { workflow_id: z.string().trim().min(3).max(64) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ workflow_id }) => {
      try {
        const w = await waitForWorkflow(workflow_id, user.id, 0);
        return text(await describeWorkflow(w, user));
      } catch (err) {
        return text(err instanceof HttpError ? err.message : (err as Error).message, true);
      }
    },
  );

  server.registerTool(
    "check_numbers",
    {
      title: "Fact-check crypto numbers",
      description:
        "Check numbers about the current crypto market against CoinMarketCap's latest data before you use them: prices, volumes, market caps, % changes, dominance, " +
        "total market cap and the CMC Fear & Greed index. Returns verified, partially verified or contradicted with the CoinMarketCap value. Free; no workflow is created.",
      inputSchema: { statements: z.array(StatementSchema).min(1).max(20) },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ statements }) => {
      try {
        return text(describeChecks(await checkStatements(statements, user.id)));
      } catch (err) {
        return text(`Fact check failed: ${(err as Error).message}`, true);
      }
    },
  );

  server.registerTool(
    "find_agents",
    {
      title: "Find Sandora agents",
      description: "Search the Sandora marketplace for agents and tools by keyword, with price per run, capabilities, CoinMarketCap data used and reputation.",
      inputSchema: {
        query: z.string().trim().max(120).optional().describe("Keyword such as 'funding', 'token security' or 'stablecoin'."),
        max_price_usd: z.string().regex(/^\d+(\.\d{1,6})?$/).optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, max_price_usd }) => {
      const rows = (await searchListings({ query, maxPriceAtomic: max_price_usd ? parseUsdc(max_price_usd) : undefined })) as Array<{
        id: string;
        name: string;
        type: string;
        description: string;
        priceAtomic: string;
        capabilities: Array<{ name: string }>;
        cmcTools: Array<{ label: string }>;
        reputation: { score: number; confidence: number } | null;
        status: string;
      }>;
      if (!rows.length) return text("No marketplace listings match.");
      const base = config().appUrl.replace(/\/$/, "");
      const lines = rows.slice(0, 10).map(
        (r) =>
          `- ${r.name} (${r.type === "agent" ? "AI agent" : "tool"}, ${formatUsd(BigInt(r.priceAtomic))} per run${r.status !== "approved" ? `, ${r.status}` : ""}): ${r.description}\n  Capabilities: ${r.capabilities.map((c) => c.name).join(", ")}. CoinMarketCap data: ${r.cmcTools.map((t) => t.label).join(", ") || "none"}. Reputation: ${r.reputation ? `${Math.round(r.reputation.score * 100)}/100` : "not rated yet"}. ${base}/marketplace/${r.id}`,
      );
      return text([`${rows.length} listing(s):`, ...lines].join("\n"));
    },
  );

  return server;
}

/** Handles one Streamable HTTP request in stateless mode (a fresh server and transport per request). */
export async function handleMcpRequest(req: Request, user: CurrentUser): Promise<Response> {
  const server = buildMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    void transport.close().catch(() => undefined);
    void server.close().catch(() => undefined);
  }
}
