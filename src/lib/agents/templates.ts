import { z } from "zod";
import type { AgentOutput, Conclusion } from "./contract";
import { ClaimBuilder, QUOTE_METRICS, cmcAssets, conclusion, dataNotices, emptyOutput, plainPct, table, usd, type BuiltinContext } from "./builtin/helpers";
import { computePortfolio } from "./builtin/portfolio-math";
import { stableshield } from "./builtin/stableshield";

/**
 * Approved deterministic tool templates for Agent Studio. Creators configure them; they cannot upload code.
 * Each template declares the gateway tools it needs, a config schema, and the capabilities it can serve.
 */

const ScreenerMetric = z.enum(["price", "volume_24h", "market_cap", "percent_change_1h", "percent_change_24h", "percent_change_7d", "percent_change_30d", "market_cap_dominance"]);

export const TemplateConfigSchemas = {
  metric_screener: z.object({
    metrics: z.array(ScreenerMetric).min(1).max(6),
    rules: z
      .array(z.object({ metric: ScreenerMetric, op: z.enum(["<", ">"]), value: z.number(), label: z.string().max(80).optional() }))
      .max(6)
      .default([]),
  }),
  basket_valuation: z.object({ reportWeights: z.boolean().default(true) }),
  peg_monitor: z.object({ depegThresholdPct: z.number().min(0.01).max(20).default(0.5) }),
} as const;

export type TemplateId = keyof typeof TemplateConfigSchemas;

export const TEMPLATES: Record<TemplateId, { name: string; description: string; tools: string[]; capabilities: string[]; defaultConfig: unknown }> = {
  metric_screener: {
    name: "Metric screener",
    description: "Reports selected CMC quote metrics for the requested assets and flags threshold rules.",
    tools: ["cmc.quotes"],
    capabilities: ["market.quote", "automation.screen"],
    defaultConfig: { metrics: ["price", "percent_change_24h", "percent_change_7d", "volume_24h"], rules: [{ metric: "percent_change_24h", op: "<", value: -5, label: "24h drawdown beyond 5%" }] },
  },
  basket_valuation: {
    name: "Basket valuation",
    description: "Values user-provided holdings at CMC reference prices and reports weights.",
    tools: ["cmc.quotes"],
    capabilities: ["portfolio.valuation", "portfolio.allocation"],
    defaultConfig: { reportWeights: true },
  },
  peg_monitor: {
    name: "Peg monitor",
    description: "Measures stablecoin deviation from peg with a configurable alert threshold.",
    tools: ["cmc.quotes", "cmc.global", "cmc.dex_pools"],
    capabilities: ["stablecoin.peg"],
    defaultConfig: { depegThresholdPct: 0.5 },
  },
};

export async function runTemplate(template: TemplateId, rawConfig: unknown, ctx: BuiltinContext): Promise<AgentOutput> {
  if (template === "peg_monitor") {
    const cfg = TemplateConfigSchemas.peg_monitor.parse(rawConfig ?? {});
    return stableshield({ ...ctx, input: { ...ctx.input, task: { ...ctx.input.task, params: { ...ctx.input.task.params, depegThresholdPct: cfg.depegThresholdPct } } } });
  }

  const assets = cmcAssets(ctx.input);
  if (!assets.length) return emptyOutput("This tool needs at least one asset resolvable to a CoinMarketCap ID.", []);
  const quotes = await ctx.tools.quotes(assets.map((a) => a.cmcId!));
  if (!quotes.ok) return emptyOutput(`Quotes unavailable: ${quotes.error.message}`, dataNotices(ctx.tools));
  const cb = new ClaimBuilder();
  const conclusions: Conclusion[] = [];
  const limitations = dataNotices(ctx.tools);

  if (template === "metric_screener") {
    const cfg = TemplateConfigSchemas.metric_screener.parse(rawConfig ?? {});
    const rows = [];
    for (const q of quotes.data) {
      const ids = cb.quoteClaims(q, quotes.meta.requestId, cfg.metrics);
      rows.push([q.symbol, ...cfg.metrics.map((m) => {
        const v = QUOTE_METRICS[m].pick(q);
        return QUOTE_METRICS[m].unit === "USD" ? usd(v) : v === null ? "n/a" : `${v.toFixed(2)}%`;
      })]);
      for (const r of cfg.rules) {
        const v = QUOTE_METRICS[r.metric].pick(q);
        if (v === null) continue;
        const hit = r.op === "<" ? v < r.value : v > r.value;
        if (hit) {
          const claimId = ids[r.metric] ?? cb.quoteClaims(q, quotes.meta.requestId, [r.metric])[r.metric];
          conclusion(conclusions, "interpretation", `${q.symbol}: ${r.label ?? `${r.metric} ${r.op} ${r.value}`} (value ${v.toFixed(4)}).`, claimId ? [claimId] : []);
        }
      }
    }
    if (cfg.rules.length && conclusions.length === 0) conclusion(conclusions, "interpretation", `No screening rule was triggered for ${quotes.data.map((q) => q.symbol).join(", ")}.`, []);
    return {
      status: "ok",
      summary: `Screened ${quotes.data.length} asset(s) on ${cfg.metrics.join(", ")}. ${conclusions.map((c) => c.text).join(" ")}`,
      claims: cb.claims,
      conclusions,
      tables: [table("Screen", ["Asset", ...cfg.metrics], rows)],
      limitations,
    };
  }

  // basket_valuation
  const cfg = TemplateConfigSchemas.basket_valuation.parse(rawConfig ?? {});
  const holdings = ctx.input.holdings ?? [];
  if (!holdings.length) return emptyOutput("Basket valuation needs holdings with quantities.", limitations);
  const positions = holdings
    .map((h) => {
      const a = assets.find((x) => x.key === h.assetKey);
      const q = quotes.data.find((x) => x.cmcId === a?.cmcId);
      if (!a || !q || q.priceUsd === null) return null;
      return { key: a.key, symbol: q.symbol, quantity: Number(h.quantity), priceUsd: q.priceUsd, marketCapUsd: q.marketCapUsd, volume24hUsd: q.volume24hUsd, change24hPct: q.percentChange24h, change7dPct: q.percentChange7d, change30dPct: q.percentChange30d };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const m = computePortfolio(positions);
  const base = { scope: "portfolio" as const, source: "Sandora deterministic calculation over CoinMarketCap quotes", sourceTimestamp: quotes.data[0]?.lastUpdated ?? null, referenceRequestId: quotes.meta.requestId };
  const totalId = cb.add({ ...base, asset: null, metric: "portfolio_value_usd", value: Number(m.totalValueUsd.toFixed(2)), unit: "USD", currency: "USD", label: "Basket value" });
  for (const p of m.positions) {
    const asset = { cmcId: assets.find((a) => a.key === p.key)?.cmcId ?? null, symbol: p.symbol };
    cb.add({ ...base, asset, metric: "holding_value_usd", value: Number(p.valueUsd.toFixed(2)), unit: "USD", currency: "USD", label: `${p.symbol} value` });
    if (cfg.reportWeights) cb.add({ ...base, asset, metric: "portfolio_weight_pct", value: Number(p.weightPct.toFixed(4)), unit: "percent", label: `${p.symbol} weight` });
  }
  conclusion(conclusions, "interpretation", `Basket value is ${usd(m.totalValueUsd)} across ${m.positions.length} holdings.`, [totalId]);
  return {
    status: "ok",
    summary: conclusions[0].text,
    claims: cb.claims,
    conclusions,
    tables: [table("Basket", ["Asset", "Quantity", "Price", "Value", "Weight"], m.positions.map((p) => [p.symbol, p.quantity, usd(p.priceUsd), usd(p.valueUsd), plainPct(p.weightPct)]))],
    limitations,
  };
}
