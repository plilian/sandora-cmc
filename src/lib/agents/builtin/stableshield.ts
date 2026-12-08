import type { Conclusion } from "../contract";
import { ClaimBuilder, conclusion, dataNotices, emptyOutput, plainPct, table, usd, type BuiltinAgent } from "./helpers";
import { scenarioLoss } from "./portfolio-math";

/** Default stablecoins monitored when the request names none (CMC IDs: USDT, USDC, DAI). */
export const DEFAULT_STABLECOINS = [825, 3408, 4943];

/**
 * StableShield — deterministic stablecoin market-risk monitor: peg deviation, volume, market-cap share,
 * DEX liquidity where a contract is known, and user-defined stress scenarios.
 * Market data cannot establish reserve adequacy or issuer solvency, and the output says so.
 */
export const stableshield: BuiltinAgent = async ({ input, tools }) => {
  const cb = new ClaimBuilder();
  const conclusions: Conclusion[] = [];
  const tables = [];
  const limitations: string[] = ["Market prices, liquidity and volume do not establish reserve adequacy or issuer solvency."];

  const stables = input.assets.filter((a) => a.kind === "stablecoin" && a.cmcId);
  const ids = stables.length ? stables.map((a) => a.cmcId!) : DEFAULT_STABLECOINS;
  const threshold = typeof input.task.params.depegThresholdPct === "number" ? input.task.params.depegThresholdPct : 0.5;
  const scenarios = Array.isArray(input.task.params.scenariosPct)
    ? (input.task.params.scenariosPct as unknown[]).filter((x): x is number => typeof x === "number" && x > -100 && x < 100)
    : [-1, -5, -10];

  const [quotes, global] = await Promise.all([tools.quotes(ids), tools.global()]);
  if (!quotes.ok) return emptyOutput(`Stablecoin quotes unavailable: ${quotes.error.message}`, [...limitations, ...dataNotices(tools)]);
  const stableCap = global.ok ? global.data.stablecoinMarketCapUsd : null;
  if (!global.ok) limitations.push(`Global stablecoin metrics unavailable: ${global.error.message}`);

  const rows = [];
  const deviations: Array<{ symbol: string; dev: number; id: string }> = [];
  for (const q of quotes.data) {
    if (q.priceUsd === null) continue;
    const target = stables.find((s) => s.cmcId === q.cmcId)?.pegTarget ?? 1;
    const dev = ((q.priceUsd - target) / target) * 100;
    const ids = cb.quoteClaims(q, quotes.meta.requestId, ["price", "volume_24h", "market_cap"]);
    const devId = cb.add({
      scope: "asset",
      asset: { cmcId: q.cmcId, symbol: q.symbol },
      metric: "peg_deviation_pct",
      value: Number(dev.toFixed(6)),
      unit: "percent",
      context: { pegTarget: String(target) },
      source: "Sandora calculation over CoinMarketCap /v3/cryptocurrency/quotes/latest",
      sourceTimestamp: q.lastUpdated,
      referenceRequestId: quotes.meta.requestId,
      label: `${q.symbol} deviation from $${target} peg`,
    });
    deviations.push({ symbol: q.symbol, dev, id: devId });
    const share = stableCap && q.marketCapUsd ? (q.marketCapUsd / stableCap) * 100 : null;
    rows.push([q.symbol, usd(q.priceUsd, 5), `${dev >= 0 ? "+" : ""}${dev.toFixed(3)}%`, usd(q.volume24hUsd), usd(q.marketCapUsd), share === null ? "n/a" : plainPct(share)]);
    if (Math.abs(dev) >= threshold) {
      conclusion(conclusions, "interpretation", `${q.symbol} trades ${dev.toFixed(3)}% from its $${target} peg, beyond the ${threshold}% monitoring threshold.`, [devId, ids.price].filter(Boolean));
    }

    // DEX liquidity when the token contract is known (Ethereum deployments only in this MVP).
    const addr = q.platform?.tokenAddress;
    if (addr && (q.platform?.slug === "ethereum" || q.platform?.name?.toLowerCase() === "ethereum")) {
      const pools = await tools.dexPools("ethereum", addr);
      if (pools.ok && pools.data.length) {
        const liq = pools.data.reduce((s, p) => s + (p.liquidityUsd ?? 0), 0);
        cb.add({ scope: "asset", asset: { cmcId: q.cmcId, symbol: q.symbol, chain: "ethereum", contractAddress: addr }, metric: "liquidity_usd", value: liq, unit: "USD", currency: "USD", source: "CoinMarketCap /v1/dex/token/pools", sourceTimestamp: pools.meta.sourceTimestamp, referenceRequestId: pools.meta.requestId, label: `${q.symbol} Ethereum DEX liquidity` });
      }
    }
  }
  tables.push(table("Peg monitor", ["Stablecoin", "Price", "Deviation", "24h volume", "Market cap", "Share of stablecoin cap"], rows, `Monitoring threshold: ±${threshold}%`));

  if (deviations.length && deviations.every((d) => Math.abs(d.dev) < threshold)) {
    conclusion(conclusions, "interpretation", `All monitored stablecoins trade within ±${threshold}% of their peg at the reference time.`, deviations.map((d) => d.id));
  }
  if (stableCap) {
    const top = quotes.data.filter((q) => q.marketCapUsd).sort((a, b) => b.marketCapUsd! - a.marketCapUsd!)[0];
    if (top?.marketCapUsd) {
      const share = (top.marketCapUsd / stableCap) * 100;
      conclusion(conclusions, "interpretation", `${top.symbol} represents ${plainPct(share)} of total stablecoin market cap — a concentration of exposure in a single issuer.`, []);
    }
  }

  // Stress scenarios over user exposure (holdings) when provided.
  const holdings = input.holdings ?? [];
  const exposure = holdings
    .map((h) => {
      const a = input.assets.find((x) => x.key === h.assetKey);
      const q = quotes.data.find((x) => x.cmcId === a?.cmcId);
      return q?.priceUsd ? { symbol: q.symbol, value: Number(h.quantity) * q.priceUsd, dev: deviations.find((d) => d.symbol === q.symbol)?.dev ?? 0 } : null;
    })
    .filter((x): x is { symbol: string; value: number; dev: number } => x !== null);
  if (exposure.length) {
    tables.push(
      table(
        "Stress scenarios (user-defined)",
        ["Stablecoin", "Exposure", ...scenarios.map((s) => `${s}% depeg`)],
        exposure.map((e) => [e.symbol, usd(e.value), ...scenarios.map((s) => usd(scenarioLoss(e.value, e.dev, s)))]),
        "Scenario values are hypothetical; they apply your deviation assumptions to current exposure.",
      ),
    );
    conclusion(conclusions, "assumption", `Stress scenarios apply user-defined peg deviations (${scenarios.join("%, ")}%) to current exposure; they are not forecasts.`, []);
  } else {
    limitations.push("No stablecoin quantities were provided, so stress scenarios were not computed.");
  }

  limitations.push(...dataNotices(tools));
  return { status: limitations.some((l) => l.includes("unavailable")) ? "partial" : "ok", summary: `Stablecoin peg monitor for ${quotes.data.map((q) => q.symbol).join(", ")}. ${conclusions.map((c) => c.text).join(" ")}`, claims: cb.claims, conclusions, tables, limitations };
};
