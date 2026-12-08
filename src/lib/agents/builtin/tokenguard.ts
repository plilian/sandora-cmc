import type { Conclusion } from "../contract";
import { ClaimBuilder, conclusion, dataNotices, emptyOutput, plainPct, table, usd, type BuiltinAgent } from "./helpers";

/**
 * TokenGuard — deterministic tool for token identity, DEX liquidity and available security indicators.
 * It never states that a token is safe: indicators are reported as found, with their limitations.
 */
export const tokenguard: BuiltinAgent = async ({ input, tools }) => {
  const cb = new ClaimBuilder();
  const conclusions: Conclusion[] = [];
  const tables = [];
  const limitations: string[] = [
    "Security indicators come from CoinMarketCap's DEX security data and its vendors. Absence of a flagged indicator does not mean a token is safe.",
  ];

  let target = input.assets.find((a) => a.chain && a.contractAddress) ?? null;
  const query = String(input.task.params.query ?? input.assets[0]?.symbol ?? "").trim();

  // Identity resolution through DEX search when no chain/contract was supplied.
  if (!target) {
    const native = input.assets.find((a) => a.kind === "coin" && !a.contractAddress);
    if (!query) return emptyOutput("TokenGuard needs a token contract address or a token name.", limitations);
    const s = await tools.dexSearch(query);
    if (!s.ok) return emptyOutput(`Token search unavailable: ${s.error.message}`, [...limitations, ...dataNotices(tools)]);
    const candidates = s.data.filter((t) => t.address && t.chain).sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
    if (!candidates.length) {
      return emptyOutput(
        native
          ? `${native.symbol} is a native asset without a token contract; DEX contract security checks do not apply.`
          : `No on-chain token matching "${query}" was found.`,
        [...limitations, ...dataNotices(tools)],
      );
    }
    const best = candidates[0];
    target = {
      key: `dex:${best.chain}:${best.address!.toLowerCase()}`,
      cmcId: best.cmcId,
      symbol: best.symbol ?? query.toUpperCase(),
      name: best.name,
      slug: null,
      kind: "token",
      chain: best.chain,
      contractAddress: best.address!.toLowerCase(),
    };
    if (candidates.length > 1) {
      limitations.push(
        `Several tokens matched "${query}". Selected the one with the deepest DEX liquidity (${best.chain} ${best.address}). Alternatives: ${candidates
          .slice(1, 4)
          .map((c) => `${c.symbol} on ${c.chain} ${c.address}`)
          .join("; ")}.`,
      );
    }
  }

  const chain = target.chain!;
  const addr = target.contractAddress!;
  const assetRef = { cmcId: target.cmcId, symbol: target.symbol, chain, contractAddress: addr };
  tables.push(table("Token identity", ["Field", "Value"], [["Symbol", target.symbol], ["Name", target.name ?? "n/a"], ["Chain", chain], ["Contract", addr], ["CMC ID", target.cmcId ? String(target.cmcId) : "not linked"]]));

  const [pools, history, security] = await Promise.all([tools.dexPools(chain, addr), tools.dexLiquidity(chain, addr), tools.dexSecurity(chain, addr)]);

  // Liquidity & concentration
  if (pools.ok && pools.data.length) {
    const p = pools.data.filter((x) => x.liquidityUsd !== null).sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
    const total = p.reduce((s, x) => s + (x.liquidityUsd ?? 0), 0);
    const vol = p.reduce((s, x) => s + (x.volume24hUsd ?? 0), 0);
    const top = p[0]?.liquidityUsd ?? 0;
    const share = total > 0 ? (top / total) * 100 : 0;
    const src = "CoinMarketCap /v1/dex/token/pools";
    const base = { scope: "asset" as const, asset: assetRef, source: src, sourceTimestamp: pools.meta.sourceTimestamp, referenceRequestId: pools.meta.requestId };
    const liqId = cb.add({ ...base, metric: "liquidity_usd", value: total, unit: "USD", currency: "USD", label: `Liquidity across ${p.length} reported pools` });
    const shareId = cb.add({ ...base, metric: "top_pool_share_pct", value: Number(share.toFixed(4)), unit: "percent", label: "Largest pool's share of liquidity" });
    cb.add({ ...base, metric: "dex_volume_24h", value: vol, unit: "USD", currency: "USD", label: "24h DEX volume across reported pools" });
    tables.push(
      table(
        "Liquidity pools",
        ["Pool", "DEX", "Pair", "Liquidity", "24h volume", "Share"],
        p.slice(0, 8).map((x) => [
          `${x.address?.slice(0, 8)}…${x.address?.slice(-4)}`,
          x.dexName ?? "n/a",
          `${x.token0.symbol ?? "?"}/${x.token1.symbol ?? "?"}`,
          usd(x.liquidityUsd),
          usd(x.volume24hUsd),
          total > 0 ? plainPct(((x.liquidityUsd ?? 0) / total) * 100) : "n/a",
        ]),
      ),
    );
    const level = share >= 75 ? "highly concentrated" : share >= 50 ? "concentrated" : "spread across several pools";
    conclusion(conclusions, "interpretation", `On-chain liquidity of ${usd(total)} is ${level}: the largest pool holds ${plainPct(share)} of reported liquidity.`, [liqId, shareId]);
    if (total < 250_000) conclusion(conclusions, "interpretation", `Reported DEX liquidity is below $250K; large orders may face significant price impact.`, [liqId]);
  } else if (pools.ok) {
    limitations.push("No DEX pools were reported for this token.");
  } else {
    limitations.push(`Pool data unavailable: ${pools.error.message}`);
  }

  if (history.ok && history.data.length >= 2) {
    const first = history.data[0].liquidityUsd;
    const last = history.data[history.data.length - 1].liquidityUsd;
    if (first && last) {
      const ch = ((last - first) / first) * 100;
      conclusion(conclusions, "interpretation", `Reported liquidity changed ${ch >= 0 ? "+" : ""}${ch.toFixed(1)}% between ${history.data[0].time.slice(0, 10)} and ${history.data[history.data.length - 1].time.slice(0, 10)}.`, []);
    }
  } else if (!history.ok) limitations.push(`Liquidity history unavailable: ${history.error.message}`);

  // Security indicators
  if (security.ok && security.data) {
    const s = security.data;
    const src = "CoinMarketCap /v1/dex/security/detail";
    const base = { scope: "asset" as const, asset: assetRef, source: src, sourceTimestamp: security.meta.sourceTimestamp, referenceRequestId: security.meta.requestId };
    const ids: string[] = [];
    if (s.securityLevel) ids.push(cb.add({ ...base, metric: "security_level", value: s.securityLevel, unit: "level", label: "Vendor security level" }));
    if (s.buyTaxPct !== null) ids.push(cb.add({ ...base, metric: "buy_tax_pct", value: s.buyTaxPct, unit: "percent", label: "Buy tax" }));
    if (s.sellTaxPct !== null) ids.push(cb.add({ ...base, metric: "sell_tax_pct", value: s.sellTaxPct, unit: "percent", label: "Sell tax" }));
    const hits = s.indicators.filter((i) => i.hit);
    tables.push(
      table(
        "Security indicators",
        ["Indicator", "Risk level", "Flagged", "Detail"],
        s.indicators.map((i) => [i.code, i.riskLevel ?? "n/a", i.hit ? "Yes" : "No", i.description ?? ""]),
        `Contract verified: ${s.contractVerified === null ? "unknown" : s.contractVerified ? "yes" : "no"} · Vendor-flagged: ${s.flaggedByVendor === null ? "unknown" : s.flaggedByVendor ? "yes" : "no"}`,
      ),
    );
    if (hits.length) {
      conclusion(conclusions, "interpretation", `${hits.length} security indicator(s) are flagged: ${hits.map((h) => h.code).join(", ")}. Review these before interacting with the contract.`, ids);
    } else {
      conclusion(conclusions, "interpretation", `None of the ${s.indicators.length} available security indicators are flagged. This reduces some known risks but is not evidence that the token is safe.`, ids);
    }
    if ((s.sellTaxPct ?? 0) > 10 || (s.buyTaxPct ?? 0) > 10) conclusion(conclusions, "interpretation", `Transfer taxes above 10% are reported (buy ${s.buyTaxPct}%, sell ${s.sellTaxPct}%).`, ids);
  } else if (security.ok) {
    limitations.push("No security record exists for this contract in CoinMarketCap's DEX security data.");
  } else {
    limitations.push(`Security indicators unavailable: ${security.error.message}`);
  }

  limitations.push(...dataNotices(tools));
  if (cb.claims.length === 0) return emptyOutput("TokenGuard could not retrieve liquidity or security data for this token.", limitations);
  const summary = `TokenGuard assessment for ${target.symbol} (${chain} ${addr.slice(0, 6)}…${addr.slice(-4)}): ${conclusions.map((c) => c.text).join(" ")}`;
  const status = limitations.some((l) => l.includes("unavailable")) ? "partial" : "ok";
  return { status, summary, claims: cb.claims, conclusions, tables, limitations };
};
