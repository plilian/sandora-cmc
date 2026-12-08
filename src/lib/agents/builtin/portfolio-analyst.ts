import type { Conclusion } from "../contract";
import { ClaimBuilder, cmcAssets, conclusion, dataNotices, emptyOutput, pct, plainPct, table, usd, type BuiltinAgent } from "./helpers";
import { computePortfolio, type PositionInput } from "./portfolio-math";

/**
 * Portfolio Analyst — AI agent whose financial calculations are all deterministic (portfolio-math.ts).
 * If quantities are missing it analyses an equal-weight version and labels that assumption explicitly.
 */
export const portfolioAnalyst: BuiltinAgent = async ({ input, tools, narrate }) => {
  const assets = cmcAssets(input).slice(0, 20);
  const cb = new ClaimBuilder();
  const conclusions: Conclusion[] = [];
  const tables = [];
  const limitations: string[] = ["Volatility indicators use CoinMarketCap percentage changes; they are not forward-looking risk estimates."];
  if (assets.length === 0) return emptyOutput("Portfolio Analyst needs at least one holding.", limitations);

  const quotes = await tools.quotes(assets.map((a) => a.cmcId!));
  if (!quotes.ok) return emptyOutput(`Quotes unavailable: ${quotes.error.message}`, [...limitations, ...dataNotices(tools)]);

  const holdings = input.holdings ?? [];
  const equalWeight = holdings.length === 0;
  const positions: PositionInput[] = [];
  for (const a of assets) {
    const q = quotes.data.find((x) => x.cmcId === a.cmcId);
    if (!q || q.priceUsd === null) {
      limitations.push(`No price available for ${a.symbol}; excluded from calculations.`);
      continue;
    }
    const h = holdings.find((x) => x.assetKey === a.key);
    if (!equalWeight && !h) {
      limitations.push(`No quantity supplied for ${a.symbol}; excluded from valuation.`);
      continue;
    }
    // Equal-weight assumption: notional $1,000 per asset (only weights are meaningful in this mode).
    const quantity = equalWeight ? 1000 / q.priceUsd : Number(h!.quantity);
    positions.push({
      key: a.key,
      symbol: q.symbol,
      quantity,
      priceUsd: q.priceUsd,
      marketCapUsd: q.marketCapUsd,
      volume24hUsd: q.volume24hUsd,
      change24hPct: q.percentChange24h,
      change7dPct: q.percentChange7d,
      change30dPct: q.percentChange30d,
    });
    cb.quoteClaims(q, quotes.meta.requestId, ["price", "market_cap", "volume_24h", "percent_change_24h", "percent_change_7d"]);
  }
  if (!positions.length) return emptyOutput("No holdings could be valued.", [...limitations, ...dataNotices(tools)]);

  const m = computePortfolio(positions);
  const src = "Sandora deterministic calculation over CoinMarketCap quotes";
  const ts = quotes.data[0]?.lastUpdated ?? null;
  const base = { scope: "portfolio" as const, source: src, sourceTimestamp: ts, referenceRequestId: quotes.meta.requestId };

  const weightIds: string[] = [];
  let totalId: string | null = null;
  let hhiId: string | null = null;
  if (equalWeight) {
    conclusion(conclusions, "assumption", "No quantities were provided, so the analysis assumes equal USD weights. Portfolio value is not reported; add quantities (e.g. \"0.5 BTC, 4 ETH, 120 SOL\") for an exact valuation.", []);
  } else {
    totalId = cb.add({ ...base, asset: null, metric: "portfolio_value_usd", value: Number(m.totalValueUsd.toFixed(2)), unit: "USD", currency: "USD", label: "Total portfolio value" });
    for (const p of m.positions) {
      const asset = { cmcId: assets.find((a) => a.key === p.key)?.cmcId ?? null, symbol: p.symbol };
      cb.add({ ...base, asset, metric: "holding_value_usd", value: Number(p.valueUsd.toFixed(2)), unit: "USD", currency: "USD", label: `${p.symbol} position value` });
      weightIds.push(cb.add({ ...base, asset, metric: "portfolio_weight_pct", value: Number(p.weightPct.toFixed(4)), unit: "percent", label: `${p.symbol} weight` }));
    }
    hhiId = cb.add({ ...base, asset: null, metric: "portfolio_hhi", value: Number(m.hhi.toFixed(2)), unit: "hhi", label: "Herfindahl–Hirschman concentration index" });
  }

  tables.push(
    table(
      equalWeight ? "Holdings (equal-weight assumption)" : "Holdings",
      ["Asset", "Quantity", "Price", "Value", "Weight", "Cap bucket", "24h", "7d", "30d"],
      m.positions.map((p) => [
        p.symbol,
        equalWeight ? "assumed" : p.quantity.toLocaleString("en-US", { maximumFractionDigits: 8 }),
        usd(p.priceUsd),
        equalWeight ? "—" : usd(p.valueUsd),
        plainPct(p.weightPct),
        p.capBucket,
        pct(p.change24hPct),
        pct(p.change7dPct),
        pct(p.change30dPct),
      ]),
    ),
  );
  tables.push(
    table("Concentration & distribution", ["Measure", "Value"], [
      ["HHI (0–10,000)", m.hhi.toFixed(0)],
      ["Effective number of holdings", m.effectiveHoldings.toFixed(2)],
      ["Largest position weight", plainPct(m.topWeightPct)],
      ["Large caps (≥ $10B)", plainPct(m.capDistributionPct.large)],
      ["Mid caps ($1B–$10B)", plainPct(m.capDistributionPct.mid)],
      ["Small caps (< $1B)", plainPct(m.capDistributionPct.small)],
      ["Weighted 24h change", pct(m.weightedChange24hPct)],
      ["Weighted 7d change", pct(m.weightedChange7dPct)],
      ["Weighted 30d change", pct(m.weightedChange30dPct)],
    ]),
  );
  tables.push(
    table(
      "Liquidity indicators",
      ["Asset", "24h volume", "Turnover (vol / mcap)", "Position as % of 24h volume"],
      m.positions.map((p) => [p.symbol, usd(p.volume24hUsd), plainPct(p.turnoverPct, 2), equalWeight ? "—" : plainPct(p.positionShareOfDailyVolumePct, 6)]),
      "Turnover is a liquidity indicator, not an order-book depth measurement.",
    ),
  );

  conclusion(
    conclusions,
    "interpretation",
    `The portfolio is ${m.concentration} (HHI ${m.hhi.toFixed(0)}, ≈${m.effectiveHoldings.toFixed(1)} effective holdings); the largest position is ${plainPct(m.topWeightPct)} of value.`,
    [...(hhiId ? [hhiId] : []), ...weightIds],
  );
  if (m.capDistributionPct.large >= 80) conclusion(conclusions, "interpretation", `${plainPct(m.capDistributionPct.large)} of value sits in large-cap assets (≥ $10B market cap), which typically trade with deeper liquidity.`, []);
  if (m.capDistributionPct.small > 20) conclusion(conclusions, "interpretation", `${plainPct(m.capDistributionPct.small)} of value is in small-cap assets (< $1B), which tend to have thinner liquidity.`, []);
  const vol = m.positions.filter((p) => p.change7dPct !== null).sort((a, b) => Math.abs(b.change7dPct!) - Math.abs(a.change7dPct!))[0];
  if (vol) conclusion(conclusions, "interpretation", `${vol.symbol} had the largest 7-day move (${pct(vol.change7dPct)}) and is the main short-term volatility contributor.`, []);
  if (totalId) conclusion(conclusions, "interpretation", `Total value is ${usd(m.totalValueUsd)} at CoinMarketCap reference prices.`, [totalId]);

  limitations.push(...dataNotices(tools));
  let summary = `Portfolio of ${m.positions.map((p) => p.symbol).join(", ")}: ${conclusions.filter((c) => c.kind === "interpretation").slice(0, 2).map((c) => c.text).join(" ")}`;
  let finalConclusions = conclusions;
  if (narrate) {
    const n = await narrate({ role: "portfolio analyst", claims: cb.claims, conclusions, question: input.task.instruction });
    if (n) {
      summary = n.summary;
      finalConclusions = [...conclusions, ...n.conclusions.map((c, i) => ({ ...c, id: `n${i + 1}` }))];
    }
  }
  return { status: limitations.some((l) => l.includes("unavailable")) ? "partial" : "ok", summary, claims: cb.claims, conclusions: finalConclusions, tables, limitations };
};
