import type { Conclusion } from "../contract";
import { ClaimBuilder, cmcAssets, conclusion, dataNotices, emptyOutput, pct, plainPct, table, usd, type BuiltinAgent } from "./helpers";

/**
 * MarketDNA — AI agent for market intelligence.
 * All figures are fetched and computed deterministically; the (optional) language model only writes the
 * narrative from validated claims and may cite them by ID. Correlation is never presented as causation.
 */
export const marketdna: BuiltinAgent = async ({ input, tools, narrate }) => {
  const assets = cmcAssets(input).slice(0, 10);
  const cb = new ClaimBuilder();
  const conclusions: Conclusion[] = [];
  const tables = [];
  const limitations: string[] = ["Observed co-movements are correlations, not established causes."];

  const [quotesRes, globalRes, fearGreedRes] = await Promise.all([
    assets.length ? tools.quotes(assets.map((a) => a.cmcId!)) : Promise.resolve(null),
    tools.global(),
    // Optional: versions published before the sentiment tool existed do not declare it.
    tools.allows("cmc.fear_greed") ? tools.fearGreed() : Promise.resolve(null),
  ]);

  // Market-wide context
  if (globalRes.ok) {
    const g = globalRes.data;
    const src = "CoinMarketCap /v1/global-metrics/quotes/latest";
    const base = { scope: "global" as const, asset: null, source: src, sourceTimestamp: g.lastUpdated, referenceRequestId: globalRes.meta.requestId };
    const tm = g.totalMarketCapUsd !== null ? cb.add({ ...base, metric: "total_market_cap", value: g.totalMarketCapUsd, unit: "USD", currency: "USD", label: "Total crypto market cap" }) : null;
    const tv = g.totalVolume24hUsd !== null ? cb.add({ ...base, metric: "total_volume_24h", value: g.totalVolume24hUsd, unit: "USD", currency: "USD", label: "Total 24h volume" }) : null;
    const bd = g.btcDominancePct !== null ? cb.add({ ...base, metric: "btc_dominance", value: g.btcDominancePct, unit: "percent", label: "BTC dominance" }) : null;
    if (g.ethDominancePct !== null) cb.add({ ...base, metric: "eth_dominance", value: g.ethDominancePct, unit: "percent", label: "ETH dominance" });
    tables.push(
      table("Market-wide metrics", ["Metric", "Value", "24h change"], [
        ["Total market cap", usd(g.totalMarketCapUsd), pct(g.totalMarketCapChange24hPct)],
        ["Total 24h volume", usd(g.totalVolume24hUsd), pct(g.totalVolumeChange24hPct)],
        ["BTC dominance", plainPct(g.btcDominancePct, 2), pct(g.btcDominanceChange24hPct)],
        ["ETH dominance", plainPct(g.ethDominancePct, 2), "n/a"],
        ["Stablecoin market cap", usd(g.stablecoinMarketCapUsd), "n/a"],
      ]),
    );
    if (g.totalMarketCapChange24hPct !== null && tm) {
      const dir = g.totalMarketCapChange24hPct >= 0 ? "expanded" : "contracted";
      const volNote =
        g.totalVolumeChange24hPct !== null && tv
          ? ` while total 24h volume moved ${pct(g.totalVolumeChange24hPct)}`
          : "";
      conclusion(conclusions, "interpretation", `Total crypto market capitalization ${dir} ${pct(g.totalMarketCapChange24hPct)} over 24h${volNote}.`, [tm, ...(tv ? [tv] : [])]);
    }
    if (bd && g.btcDominancePct !== null) {
      const regime = g.btcDominancePct >= 55 ? "Bitcoin-led" : g.btcDominancePct <= 45 ? "broad altcoin participation" : "mixed leadership";
      conclusion(conclusions, "interpretation", `BTC dominance of ${plainPct(g.btcDominancePct, 1)} indicates ${regime} by market-cap share.`, [bd]);
    }
  } else {
    limitations.push(`Global metrics unavailable: ${globalRes.error.message}`);
  }

  // Market sentiment: CMC Crypto Fear & Greed index
  if (fearGreedRes && fearGreedRes.ok && fearGreedRes.data.value !== null) {
    const f = fearGreedRes.data;
    const fg = cb.add({
      scope: "global",
      asset: null,
      metric: "fear_greed_index",
      value: f.value!,
      unit: "index",
      label: "CMC Fear & Greed index",
      source: "CoinMarketCap /v3/fear-and-greed/latest",
      sourceTimestamp: f.updateTime,
      referenceRequestId: fearGreedRes.meta.requestId,
    });
    tables.push(
      table("Market sentiment", ["Indicator", "Value", "Classification"], [["CMC Fear & Greed index (0 to 100)", String(f.value), f.classification ?? "n/a"]], "Updated by CoinMarketCap every 15 minutes. A sentiment reading, not a forecast."),
    );
    conclusion(
      conclusions,
      "interpretation",
      `CoinMarketCap's Fear & Greed index reads ${f.value}/100${f.classification ? ` (${f.classification})` : ""}. It measures market sentiment and does not predict prices.`,
      [fg],
    );
  } else if (fearGreedRes && !fearGreedRes.ok) {
    limitations.push(`Fear & Greed index unavailable: ${fearGreedRes.error.message}`);
  }

  // Asset-level price and volume
  if (quotesRes && quotesRes.ok) {
    const rows = [];
    for (const q of quotesRes.data) {
      const ids = cb.quoteClaims(q, quotesRes.meta.requestId, ["price", "volume_24h", "market_cap", "percent_change_24h", "percent_change_7d", "market_cap_dominance"]);
      rows.push([q.symbol, usd(q.priceUsd), pct(q.percentChange24h), pct(q.percentChange7d), usd(q.volume24hUsd), usd(q.marketCapUsd)]);
      if (q.percentChange24h !== null && q.volumeChange24hPct !== null && ids.percent_change_24h) {
        const move = Math.abs(q.percentChange24h) < 1 ? "a muted move" : q.percentChange24h > 0 ? "an advance" : "a decline";
        const vol = q.volumeChange24hPct > 10 ? "on rising volume" : q.volumeChange24hPct < -10 ? "on falling volume" : "with roughly stable volume";
        conclusion(conclusions, "interpretation", `${q.symbol} shows ${move} of ${pct(q.percentChange24h)} over 24h ${vol} (${pct(q.volumeChange24hPct, 1)} volume change).`, [ids.percent_change_24h]);
      }
      if (q.percentChange24h !== null && q.percentChange7d !== null && ids.percent_change_7d && Math.sign(q.percentChange24h) !== Math.sign(q.percentChange7d)) {
        conclusion(conclusions, "interpretation", `${q.symbol}'s 24h direction (${pct(q.percentChange24h)}) runs against its 7-day trend (${pct(q.percentChange7d)}).`, [ids.percent_change_24h, ids.percent_change_7d]);
      }
    }
    tables.push(table("Asset snapshot", ["Asset", "Price", "24h", "7d", "24h volume", "Market cap"], rows));
  } else if (quotesRes && !quotesRes.ok) {
    limitations.push(`Asset quotes unavailable: ${quotesRes.error.message}`);
  }

  // Derivatives: liquidations by asset + open interest/funding for up to 3 assets
  if (assets.length) {
    const liq = await tools.liquidations(assets.map((a) => a.cmcId!));
    if (liq.ok && liq.data.length) {
      const rows = [];
      for (const l of liq.data) {
        const a = assets.find((x) => x.cmcId === l.cryptoId);
        if (!a || l.total24hUsd === null) continue;
        const base = { scope: "asset" as const, asset: { cmcId: a.cmcId, symbol: a.symbol }, unit: "USD", currency: "USD", source: "CoinMarketCap /v5/derivatives/liquidations/cryptocurrency/list/latest", sourceTimestamp: l.lastUpdated, referenceRequestId: liq.meta.requestId };
        const t = cb.add({ ...base, metric: "liquidations_24h", value: l.total24hUsd, label: `${a.symbol} 24h liquidations` });
        const lo = l.long24hUsd !== null ? cb.add({ ...base, metric: "long_liquidations_24h", value: l.long24hUsd, label: `${a.symbol} long liquidations` }) : null;
        const sh = l.short24hUsd !== null ? cb.add({ ...base, metric: "short_liquidations_24h", value: l.short24hUsd, label: `${a.symbol} short liquidations` }) : null;
        rows.push([a.symbol, usd(l.total24hUsd), usd(l.long24hUsd), usd(l.short24hUsd)]);
        if (lo && sh && l.long24hUsd !== null && l.short24hUsd !== null && l.total24hUsd > 0) {
          const longShare = (l.long24hUsd / l.total24hUsd) * 100;
          if (longShare >= 60 || longShare <= 40) {
            const side = longShare >= 60 ? "long" : "short";
            conclusion(conclusions, "interpretation", `${a.symbol}: ${side} positions accounted for ${plainPct(side === "long" ? longShare : 100 - longShare, 0)} of 24h liquidations, consistent with pressure on leveraged ${side}s over the window.`, [t, lo, sh]);
          }
        }
      }
      if (rows.length) tables.push(table("Liquidations (24h)", ["Asset", "Total", "Longs", "Shorts"], rows));
    } else if (!liq.ok) limitations.push(`Liquidation data unavailable: ${liq.error.message}`);

    const derivRows = [];
    for (const a of assets.slice(0, 3)) {
      const d = await tools.derivatives(a.cmcId!);
      if (!d.ok) {
        limitations.push(`Derivatives markets for ${a.symbol} unavailable: ${d.error.message}`);
        continue;
      }
      const pairs = d.data.pairs.filter((p) => !p.excluded && !p.outlierDetected);
      if (!pairs.length) continue;
      const oi = pairs.reduce((s, p) => s + (p.openInterestUsd ?? 0), 0);
      const fundings = pairs.map((p) => p.fundingRate).filter((x): x is number => x !== null);
      const oiId = cb.add({ scope: "asset", asset: { cmcId: a.cmcId, symbol: a.symbol }, metric: "total_open_interest", value: oi, unit: "USD", currency: "USD", source: "CoinMarketCap /v5/cryptocurrency/derivatives/market-pairs/list/latest", sourceTimestamp: pairs[0].lastUpdated, referenceRequestId: d.meta.requestId, label: `${a.symbol} perpetual open interest (${pairs.length} venues)` });
      const positive = fundings.filter((f) => f > 0).length;
      derivRows.push([a.symbol, usd(oi), String(pairs.length), fundings.length ? `${positive}/${fundings.length} positive` : "n/a"]);
      if (fundings.length) {
        const fundingClaimIds = pairs
          .filter((p) => p.fundingRate !== null)
          .slice(0, 4)
          .map((p) =>
            cb.add({ scope: "derivatives_pair", asset: { cmcId: a.cmcId, symbol: a.symbol }, metric: "funding_rate", value: p.fundingRate!, unit: "ratio", context: { exchange: p.exchangeSlug, pair: p.pairSymbol }, source: "CoinMarketCap /v5/cryptocurrency/derivatives/market-pairs/list/latest", sourceTimestamp: p.lastUpdated, referenceRequestId: d.meta.requestId, label: `${a.symbol} funding on ${p.exchangeName}` }),
          );
        const stance = positive === fundings.length ? "positive on every listed venue — longs are paying shorts" : positive === 0 ? "negative on every listed venue — shorts are paying longs" : "mixed across venues";
        conclusion(conclusions, "interpretation", `${a.symbol} perpetual funding is ${stance}.`, [oiId, ...fundingClaimIds]);
      }
    }
    if (derivRows.length) tables.push(table("Perpetual markets", ["Asset", "Open interest", "Venues", "Funding"], derivRows, "Funding rates as reported by CoinMarketCap; funding intervals are not included in the data."));
  }

  limitations.push(...dataNotices(tools));
  if (cb.claims.length === 0) return emptyOutput("MarketDNA could not retrieve any market data for this request.", limitations);

  let summary = `Market snapshot for ${assets.length ? assets.map((a) => a.symbol).join(", ") : "the overall market"}: ${conclusions
    .slice(0, 3)
    .map((c) => c.text)
    .join(" ")}`;
  let finalConclusions = conclusions;
  if (narrate) {
    const n = await narrate({ role: "MarketDNA market-intelligence analyst", claims: cb.claims, conclusions, question: input.task.instruction });
    if (n) {
      summary = n.summary;
      finalConclusions = [...conclusions, ...n.conclusions.map((c, i) => ({ ...c, id: `n${i + 1}` }))];
    }
  }
  const status = limitations.some((l) => l.includes("unavailable")) ? "partial" : "ok";
  return { status, summary, claims: cb.claims, conclusions: finalConclusions, tables, limitations };
};
