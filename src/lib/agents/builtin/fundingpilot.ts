import type { Conclusion } from "../contract";
import { ClaimBuilder, cmcAssets, conclusion, dataNotices, emptyOutput, table, usd, type BuiltinAgent } from "./helpers";

/**
 * FundingPilot — deterministic derivatives & funding comparison.
 * Funding rates are shown exactly as CoinMarketCap reports them. CMC does not report funding intervals or
 * exchange fees, so holding-cost estimates are produced only when the user supplies the interval.
 */
export const fundingpilot: BuiltinAgent = async ({ input, tools }) => {
  const assets = cmcAssets(input).filter((a) => a.kind !== "stablecoin").slice(0, 5);
  const cb = new ClaimBuilder();
  const conclusions: Conclusion[] = [];
  const tables = [];
  const limitations: string[] = [
    "Funding intervals and exchange fees are not included in CoinMarketCap's derivatives data; Sandora does not assume them.",
  ];
  if (!assets.length) return emptyOutput("FundingPilot needs at least one asset with perpetual markets.", limitations);

  const p = input.task.params;
  const intervalHours = typeof p.fundingIntervalHours === "number" && p.fundingIntervalHours > 0 ? p.fundingIntervalHours : null;
  const positionUsd = typeof p.positionSizeUsd === "number" && p.positionSizeUsd > 0 ? p.positionSizeUsd : null;
  const holdingHours = typeof p.holdingHours === "number" && p.holdingHours > 0 ? p.holdingHours : null;

  for (const a of assets) {
    const d = await tools.derivatives(a.cmcId!);
    if (!d.ok) {
      limitations.push(`Derivatives data for ${a.symbol} unavailable: ${d.error.message}`);
      continue;
    }
    const pairs = d.data.pairs.filter((x) => !x.excluded && !x.outlierDetected && x.category !== "futures");
    if (!pairs.length) {
      limitations.push(`No perpetual markets reported for ${a.symbol}.`);
      continue;
    }
    const src = "CoinMarketCap /v5/cryptocurrency/derivatives/market-pairs/list/latest";
    const rows = [];
    const fundingIds: string[] = [];
    for (const x of pairs.sort((m, n) => (n.openInterestUsd ?? 0) - (m.openInterestUsd ?? 0)).slice(0, 10)) {
      const base = { scope: "derivatives_pair" as const, asset: { cmcId: a.cmcId, symbol: a.symbol }, context: { exchange: x.exchangeSlug, pair: x.pairSymbol }, source: src, sourceTimestamp: x.lastUpdated, referenceRequestId: d.meta.requestId };
      if (x.fundingRate !== null) fundingIds.push(cb.add({ ...base, metric: "funding_rate", value: x.fundingRate, unit: "ratio", label: `${a.symbol} funding on ${x.exchangeName}` }));
      if (x.openInterestUsd !== null) cb.add({ ...base, metric: "open_interest", value: x.openInterestUsd, unit: "USD", currency: "USD", label: `${a.symbol} OI on ${x.exchangeName}` });
      if (x.volume24hUsd !== null) cb.add({ ...base, metric: "perp_volume_24h", value: x.volume24hUsd, unit: "USD", currency: "USD", label: `${a.symbol} perp volume on ${x.exchangeName}` });
      const cost =
        intervalHours && positionUsd && holdingHours && x.fundingRate !== null
          ? usd(positionUsd * x.fundingRate * (holdingHours / intervalHours))
          : "needs interval";
      rows.push([x.exchangeName, x.pairSymbol, x.fundingRate === null ? "n/a" : x.fundingRate.toPrecision(4), usd(x.openInterestUsd), usd(x.volume24hUsd), usd(x.priceUsd), cost]);
    }
    const totalOi = pairs.reduce((s, x) => s + (x.openInterestUsd ?? 0), 0);
    const oiId = cb.add({ scope: "asset", asset: { cmcId: a.cmcId, symbol: a.symbol }, metric: "total_open_interest", value: totalOi, unit: "USD", currency: "USD", source: src, sourceTimestamp: pairs[0].lastUpdated, referenceRequestId: d.meta.requestId, label: `${a.symbol} total perp open interest` });
    tables.push(
      table(
        `${a.symbol} perpetual markets`,
        ["Exchange", "Pair", "Funding (reported)", "Open interest", "24h volume", "Price", "Est. holding cost"],
        rows,
        intervalHours ? `Holding cost uses your assumptions: ${usd(positionUsd)} position, ${holdingHours}h, ${intervalHours}h funding interval (long pays when funding is positive).` : "Provide a funding interval, position size and holding period to estimate holding cost.",
      ),
    );
    const withFunding = pairs.filter((x) => x.fundingRate !== null);
    if (withFunding.length >= 2) {
      const hi = withFunding.reduce((m, x) => (x.fundingRate! > m.fundingRate! ? x : m));
      const lo = withFunding.reduce((m, x) => (x.fundingRate! < m.fundingRate! ? x : m));
      conclusion(
        conclusions,
        "interpretation",
        `${a.symbol}: highest reported funding on ${hi.exchangeName} (${hi.fundingRate!.toPrecision(3)}), lowest on ${lo.exchangeName} (${lo.fundingRate!.toPrecision(3)}); spread ${(hi.fundingRate! - lo.fundingRate!).toPrecision(3)}. Open interest totals ${usd(totalOi)} across ${pairs.length} venues.`,
        [oiId, ...fundingIds],
      );
    }
  }

  if (intervalHours) conclusion(conclusions, "assumption", `Holding-cost estimates assume a ${intervalHours}-hour funding interval supplied by the user.`, []);
  limitations.push(...dataNotices(tools));
  if (cb.claims.length === 0) return emptyOutput("FundingPilot could not retrieve derivatives data.", limitations);
  const status = limitations.some((l) => l.includes("unavailable")) ? "partial" : "ok";
  return { status, summary: `Funding and open-interest comparison for ${assets.map((a) => a.symbol).join(", ")}. ${conclusions.map((c) => c.text).join(" ")}`, claims: cb.claims, conclusions, tables, limitations };
};
