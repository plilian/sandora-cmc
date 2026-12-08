import "server-only";
import type { AgentOutput, Claim, Holding, ResolvedAsset } from "../agents/contract";
import type { ReferenceProvider, Ref } from "./reference";

/**
 * Deterministic validation engine. It never asks a model whether something is true: each verifiable claim is
 * recomputed from CoinMarketCap reference data (or deterministically from user holdings + reference prices)
 * and compared with metric-specific tolerances, unit rules, identity checks and freshness windows.
 */

export type ValidationStatus = "verified" | "partially_verified" | "contradicted" | "stale" | "unverifiable" | "validation_unavailable";

export interface ClaimValidation {
  claimId: string;
  metric: string;
  assetKey: string | null;
  claimedValue: string;
  unit: string;
  status: ValidationStatus;
  reason: string;
  referenceValue: string | null;
  referenceTimestamp: string | null;
  referenceRequestId: string | null;
  deviation: number | null;
  tolerance: number | null;
  fixtureReference: boolean;
}

export interface OutputValidation {
  claims: ClaimValidation[];
  counts: Record<ValidationStatus, number>;
  verifiableCount: number;
  passRate: number | null;
  contradicted: number;
  policyViolations: string[];
  conclusionsFlagged: Array<{ conclusionId: string; reason: string }>;
  completeness: number;
  passed: boolean;
}

type UnitClass = "USD" | "percent" | "ratio" | "count" | "units" | "text";

interface MetricSpec {
  scopes: Claim["scope"][];
  unit: UnitClass;
  compare: "rel" | "abs" | "exact";
  tight: number;
  loose: number;
  maxAgeMs: number;
  ref: (claim: Claim, env: ValidationEnv) => Promise<RefNum>;
}

type RefNum =
  | { ok: true; value: number | string; timestamp: string | null; requestId: string; fixture: boolean }
  | { ok: false; status: "validation_unavailable" | "unverifiable"; reason: string };

export interface ValidationEnv {
  refs: ReferenceProvider;
  assets: ResolvedAsset[];
  holdings: Holding[];
  now?: Date;
  /**
   * The claims are statements about the current market made by a person or an AI client (a claim check), not
   * observations an agent says it took at a given time. Timestamp checks do not apply; values are compared with the
   * latest reference data.
   */
  statementMode?: boolean;
}

const MIN = 60_000;

/* ───────────── unit normalization ───────────── */

export function unitClass(unit: string): UnitClass | null {
  const u = unit.trim().toLowerCase();
  if (["usd", "$", "us$", "usdt-equivalent"].includes(u)) return "USD";
  if (["%", "percent", "pct", "percentage", "pp"].includes(u)) return "percent";
  if (["ratio", "decimal", "fraction", "rate"].includes(u)) return "ratio";
  if (["count", "rank", "index", "hhi"].includes(u)) return "count";
  if (["units", "tokens", "coins", "supply"].includes(u)) return "units";
  if (["text", "level", "label", "string"].includes(u)) return "text";
  return null;
}

function toNumber(v: number | string): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const cleaned = v.replace(/[$,%\s]/g, "");
  if (!/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/* ───────────── reference helpers ───────────── */

function fromRef<T>(r: Ref<T>, pick: (v: T) => number | string | null | undefined): RefNum {
  if (!r.ok) {
    return r.kind === "unavailable"
      ? { ok: false, status: "validation_unavailable", reason: `Reference temporarily unavailable — ${r.message}` }
      : { ok: false, status: "unverifiable", reason: `No reference record — ${r.message}` };
  }
  const v = pick(r.value);
  if (v === null || v === undefined) return { ok: false, status: "unverifiable", reason: "Reference source does not report this metric for this asset" };
  return { ok: true, value: v, timestamp: r.timestamp, requestId: r.requestId, fixture: r.fixture };
}

function resolveCmcId(claim: Claim, env: ValidationEnv): { id: number } | { error: RefNum } {
  const a = claim.asset;
  if (!a) return { error: { ok: false, status: "unverifiable", reason: "Claim has no asset identity" } };
  if (a.cmcId) return { id: a.cmcId };
  if (a.symbol) {
    const matches = env.assets.filter((x) => x.symbol.toUpperCase() === a.symbol!.toUpperCase() && x.cmcId);
    if (matches.length === 1) return { id: matches[0].cmcId! };
    return { error: { ok: false, status: "unverifiable", reason: `Symbol ${a.symbol} could not be resolved to a single CMC ID` } };
  }
  return { error: { ok: false, status: "unverifiable", reason: "Claim has neither CMC ID nor symbol" } };
}

function quoteMetric(pick: (q: import("../cmc/normalize").AssetQuote) => number | null) {
  return async (claim: Claim, env: ValidationEnv): Promise<RefNum> => {
    const r = resolveCmcId(claim, env);
    if ("error" in r) return r.error;
    return fromRef(await env.refs.quote(r.id), pick);
  };
}

function globalMetric(pick: (g: import("../cmc/normalize").GlobalMetrics) => number | null) {
  return async (_claim: Claim, env: ValidationEnv): Promise<RefNum> => fromRef(await env.refs.global(), pick);
}

function matchesExchange(p: { exchangeName: string; exchangeSlug: string; pairSymbol: string }, claim: Claim) {
  const ex = (claim.context?.exchange ?? "").toLowerCase();
  const pair = (claim.context?.pair ?? "").toUpperCase();
  const exOk = !!ex && (p.exchangeSlug.toLowerCase() === ex || p.exchangeName.toLowerCase() === ex);
  const pairOk = !pair || p.pairSymbol.toUpperCase() === pair;
  return exOk && pairOk;
}

function derivPairMetric(pick: (p: import("../cmc/normalize").DerivativesPair) => number | null) {
  return async (claim: Claim, env: ValidationEnv): Promise<RefNum> => {
    const r = resolveCmcId(claim, env);
    if ("error" in r) return r.error;
    if (!claim.context?.exchange) return { ok: false, status: "unverifiable", reason: "Derivatives claim must name the exchange in context.exchange" };
    const ref = await env.refs.derivatives(r.id);
    return fromRef(ref, (d) => {
      const pairs = d.pairs.filter((p) => matchesExchange(p, claim));
      return pairs.length ? pick(pairs[0]) : null;
    });
  };
}

function holdingsValue(env: ValidationEnv, quotes: Map<string, number>) {
  const rows = env.holdings.map((h) => ({ key: h.assetKey, value: Number(h.quantity) * (quotes.get(h.assetKey) ?? NaN) }));
  return rows;
}

async function portfolioQuotes(env: ValidationEnv): Promise<{ prices: Map<string, number>; ts: string | null; requestId: string; fixture: boolean } | RefNum> {
  const ids = env.holdings
    .map((h) => env.assets.find((a) => a.key === h.assetKey)?.cmcId)
    .filter((x): x is number => !!x);
  if (ids.length !== env.holdings.length) return { ok: false, status: "unverifiable", reason: "Some holdings are not resolvable to CMC IDs" };
  await env.refs.prefetchQuotes(ids);
  const prices = new Map<string, number>();
  let ts: string | null = null;
  let requestId = "";
  let fixture = false;
  for (const h of env.holdings) {
    const id = env.assets.find((a) => a.key === h.assetKey)!.cmcId!;
    const q = await env.refs.quote(id);
    if (!q.ok) return { ok: false, status: q.kind === "unavailable" ? "validation_unavailable" : "unverifiable", reason: q.message };
    if (q.value.priceUsd === null) return { ok: false, status: "unverifiable", reason: `No reference price for ${h.assetKey}` };
    prices.set(h.assetKey, q.value.priceUsd);
    ts = ts ?? q.timestamp;
    requestId = q.requestId;
    fixture = q.fixture;
  }
  return { prices, ts, requestId, fixture };
}

function portfolioMetric(compute: (claim: Claim, rows: Array<{ key: string; value: number }>, total: number) => number | null) {
  return async (claim: Claim, env: ValidationEnv): Promise<RefNum> => {
    if (env.holdings.length === 0) return { ok: false, status: "unverifiable", reason: "No user-provided holdings to recompute against" };
    const pq = await portfolioQuotes(env);
    if ("ok" in pq) return pq;
    const rows = holdingsValue(env, pq.prices);
    const total = rows.reduce((s, r) => s + r.value, 0);
    const v = compute(claim, rows, total);
    if (v === null) return { ok: false, status: "unverifiable", reason: "Claim does not identify a holding in the portfolio" };
    return { ok: true, value: v, timestamp: pq.ts, requestId: pq.requestId, fixture: pq.fixture };
  };
}

function holdingKeyFor(claim: Claim, env: ValidationEnv): string | null {
  const a = claim.asset;
  if (!a) return null;
  const asset = env.assets.find(
    (x) => (a.cmcId && x.cmcId === a.cmcId) || (!a.cmcId && a.symbol && x.symbol.toUpperCase() === a.symbol.toUpperCase()),
  );
  return asset?.key ?? null;
}

function dexMetric(compute: (pools: import("../cmc/normalize").DexPool[], claim: Claim) => number | null) {
  return async (claim: Claim, env: ValidationEnv): Promise<RefNum> => {
    const chain = claim.asset?.chain;
    const addr = claim.asset?.contractAddress;
    if (!chain || !addr) return { ok: false, status: "unverifiable", reason: "DEX claims require chain and contract address" };
    return fromRef(await env.refs.dexPools(chain, addr), (pools) => compute(pools, claim));
  };
}

function dexSecurityMetric(pick: (s: import("../cmc/normalize").DexSecurity) => number | string | null) {
  return async (claim: Claim, env: ValidationEnv): Promise<RefNum> => {
    const chain = claim.asset?.chain;
    const addr = claim.asset?.contractAddress;
    if (!chain || !addr) return { ok: false, status: "unverifiable", reason: "Security claims require chain and contract address" };
    return fromRef(await env.refs.dexSecurity(chain, addr), pick);
  };
}

const sumLiq = (pools: import("../cmc/normalize").DexPool[]) => pools.reduce((s, p) => s + (p.liquidityUsd ?? 0), 0);

export const METRIC_SPECS: Record<string, MetricSpec> = {
  price: { scopes: ["asset"], unit: "USD", compare: "rel", tight: 0.005, loose: 0.02, maxAgeMs: 15 * MIN, ref: quoteMetric((q) => q.priceUsd) },
  volume_24h: { scopes: ["asset"], unit: "USD", compare: "rel", tight: 0.02, loose: 0.05, maxAgeMs: 30 * MIN, ref: quoteMetric((q) => q.volume24hUsd) },
  market_cap: { scopes: ["asset"], unit: "USD", compare: "rel", tight: 0.01, loose: 0.03, maxAgeMs: 30 * MIN, ref: quoteMetric((q) => q.marketCapUsd) },
  fully_diluted_market_cap: { scopes: ["asset"], unit: "USD", compare: "rel", tight: 0.01, loose: 0.03, maxAgeMs: 30 * MIN, ref: quoteMetric((q) => q.fdvUsd) },
  percent_change_1h: { scopes: ["asset"], unit: "percent", compare: "abs", tight: 0.25, loose: 1, maxAgeMs: 15 * MIN, ref: quoteMetric((q) => q.percentChange1h) },
  percent_change_24h: { scopes: ["asset"], unit: "percent", compare: "abs", tight: 0.25, loose: 1, maxAgeMs: 30 * MIN, ref: quoteMetric((q) => q.percentChange24h) },
  percent_change_7d: { scopes: ["asset"], unit: "percent", compare: "abs", tight: 0.5, loose: 1.5, maxAgeMs: 60 * MIN, ref: quoteMetric((q) => q.percentChange7d) },
  percent_change_30d: { scopes: ["asset"], unit: "percent", compare: "abs", tight: 0.5, loose: 2, maxAgeMs: 120 * MIN, ref: quoteMetric((q) => q.percentChange30d) },
  market_cap_dominance: { scopes: ["asset"], unit: "percent", compare: "abs", tight: 0.1, loose: 0.5, maxAgeMs: 30 * MIN, ref: quoteMetric((q) => q.marketCapDominancePct) },
  circulating_supply: { scopes: ["asset"], unit: "units", compare: "rel", tight: 0.005, loose: 0.02, maxAgeMs: 24 * 60 * MIN, ref: quoteMetric((q) => q.circulatingSupply) },
  cmc_rank: { scopes: ["asset"], unit: "count", compare: "abs", tight: 0, loose: 1, maxAgeMs: 60 * MIN, ref: quoteMetric((q) => q.rank) },

  total_market_cap: { scopes: ["global"], unit: "USD", compare: "rel", tight: 0.01, loose: 0.03, maxAgeMs: 30 * MIN, ref: globalMetric((g) => g.totalMarketCapUsd) },
  total_volume_24h: { scopes: ["global"], unit: "USD", compare: "rel", tight: 0.02, loose: 0.05, maxAgeMs: 30 * MIN, ref: globalMetric((g) => g.totalVolume24hUsd) },
  btc_dominance: { scopes: ["global"], unit: "percent", compare: "abs", tight: 0.1, loose: 0.5, maxAgeMs: 30 * MIN, ref: globalMetric((g) => g.btcDominancePct) },
  eth_dominance: { scopes: ["global"], unit: "percent", compare: "abs", tight: 0.1, loose: 0.5, maxAgeMs: 30 * MIN, ref: globalMetric((g) => g.ethDominancePct) },
  stablecoin_market_cap: { scopes: ["global"], unit: "USD", compare: "rel", tight: 0.01, loose: 0.03, maxAgeMs: 60 * MIN, ref: globalMetric((g) => g.stablecoinMarketCapUsd) },
  derivatives_volume_24h: { scopes: ["global"], unit: "USD", compare: "rel", tight: 0.02, loose: 0.05, maxAgeMs: 60 * MIN, ref: globalMetric((g) => g.derivativesVolume24hUsd) },
  // CMC publishes the index as an integer every 15 minutes; allow the next update's typical drift as "partially verified".
  fear_greed_index: {
    scopes: ["global"],
    unit: "count",
    compare: "abs",
    tight: 0.5,
    loose: 3,
    maxAgeMs: 60 * MIN,
    ref: async (_claim, env) => fromRef(await env.refs.fearGreed(), (f) => f.value),
  },

  funding_rate: { scopes: ["derivatives_pair"], unit: "ratio", compare: "abs", tight: 0.00001, loose: 0.00005, maxAgeMs: 30 * MIN, ref: derivPairMetric((p) => p.fundingRate) },
  open_interest: { scopes: ["derivatives_pair"], unit: "USD", compare: "rel", tight: 0.02, loose: 0.05, maxAgeMs: 30 * MIN, ref: derivPairMetric((p) => p.openInterestUsd) },
  perp_volume_24h: { scopes: ["derivatives_pair"], unit: "USD", compare: "rel", tight: 0.03, loose: 0.08, maxAgeMs: 30 * MIN, ref: derivPairMetric((p) => p.volume24hUsd) },
  total_open_interest: {
    scopes: ["asset"],
    unit: "USD",
    compare: "rel",
    tight: 0.03,
    loose: 0.08,
    maxAgeMs: 30 * MIN,
    ref: async (claim, env) => {
      const r = resolveCmcId(claim, env);
      if ("error" in r) return r.error;
      return fromRef(await env.refs.derivatives(r.id), (d) => {
        const vals = d.pairs.filter((p) => !p.excluded && !p.outlierDetected).map((p) => p.openInterestUsd ?? 0);
        return vals.length ? vals.reduce((s, v) => s + v, 0) : null;
      });
    },
  },
  liquidations_24h: {
    scopes: ["asset", "global"],
    unit: "USD",
    compare: "rel",
    tight: 0.03,
    loose: 0.1,
    maxAgeMs: 60 * MIN,
    ref: async (claim, env) => {
      if (claim.scope === "global") return fromRef(await env.refs.liquidationsTotal(), (l) => l.total24hUsd);
      const r = resolveCmcId(claim, env);
      if ("error" in r) return r.error;
      return fromRef(await env.refs.liquidations(r.id), (l) => l.total24hUsd);
    },
  },
  long_liquidations_24h: {
    scopes: ["asset", "global"],
    unit: "USD",
    compare: "rel",
    tight: 0.03,
    loose: 0.1,
    maxAgeMs: 60 * MIN,
    ref: async (claim, env) => {
      if (claim.scope === "global") return fromRef(await env.refs.liquidationsTotal(), (l) => l.long24hUsd);
      const r = resolveCmcId(claim, env);
      if ("error" in r) return r.error;
      return fromRef(await env.refs.liquidations(r.id), (l) => l.long24hUsd);
    },
  },
  short_liquidations_24h: {
    scopes: ["asset", "global"],
    unit: "USD",
    compare: "rel",
    tight: 0.03,
    loose: 0.1,
    maxAgeMs: 60 * MIN,
    ref: async (claim, env) => {
      if (claim.scope === "global") return fromRef(await env.refs.liquidationsTotal(), (l) => l.short24hUsd);
      const r = resolveCmcId(claim, env);
      if ("error" in r) return r.error;
      return fromRef(await env.refs.liquidations(r.id), (l) => l.short24hUsd);
    },
  },

  liquidity_usd: { scopes: ["asset"], unit: "USD", compare: "rel", tight: 0.03, loose: 0.1, maxAgeMs: 60 * MIN, ref: dexMetric((pools) => sumLiq(pools)) },
  pool_liquidity_usd: {
    scopes: ["dex_pool"],
    unit: "USD",
    compare: "rel",
    tight: 0.03,
    loose: 0.1,
    maxAgeMs: 60 * MIN,
    ref: dexMetric((pools, claim) => pools.find((p) => p.address?.toLowerCase() === (claim.context?.pool ?? "").toLowerCase())?.liquidityUsd ?? null),
  },
  top_pool_share_pct: {
    scopes: ["asset"],
    unit: "percent",
    compare: "abs",
    tight: 0.5,
    loose: 2,
    maxAgeMs: 60 * MIN,
    ref: dexMetric((pools) => {
      const total = sumLiq(pools);
      if (total <= 0) return null;
      return (Math.max(...pools.map((p) => p.liquidityUsd ?? 0)) / total) * 100;
    }),
  },
  dex_volume_24h: { scopes: ["asset"], unit: "USD", compare: "rel", tight: 0.03, loose: 0.1, maxAgeMs: 60 * MIN, ref: dexMetric((pools) => pools.reduce((s, p) => s + (p.volume24hUsd ?? 0), 0)) },
  security_level: { scopes: ["asset"], unit: "text", compare: "exact", tight: 0, loose: 0, maxAgeMs: 24 * 60 * MIN, ref: dexSecurityMetric((s) => s.securityLevel) },
  buy_tax_pct: { scopes: ["asset"], unit: "percent", compare: "abs", tight: 0.01, loose: 0.5, maxAgeMs: 24 * 60 * MIN, ref: dexSecurityMetric((s) => s.buyTaxPct) },
  sell_tax_pct: { scopes: ["asset"], unit: "percent", compare: "abs", tight: 0.01, loose: 0.5, maxAgeMs: 24 * 60 * MIN, ref: dexSecurityMetric((s) => s.sellTaxPct) },

  peg_deviation_pct: {
    scopes: ["asset"],
    unit: "percent",
    compare: "abs",
    tight: 0.02,
    loose: 0.1,
    maxAgeMs: 15 * MIN,
    ref: async (claim, env) => {
      const r = resolveCmcId(claim, env);
      if ("error" in r) return r.error;
      const target = Number(claim.context?.pegTarget ?? env.assets.find((a) => a.cmcId === r.id)?.pegTarget ?? 1);
      return fromRef(await env.refs.quote(r.id), (q) => (q.priceUsd === null ? null : ((q.priceUsd - target) / target) * 100));
    },
  },

  holding_value_usd: {
    scopes: ["portfolio"],
    unit: "USD",
    compare: "rel",
    tight: 0.005,
    loose: 0.02,
    maxAgeMs: 15 * MIN,
    ref: async (claim, env) => {
      const key = holdingKeyFor(claim, env);
      return portfolioMetric((_c, rows) => rows.find((r) => r.key === key)?.value ?? null)(claim, env);
    },
  },
  portfolio_value_usd: { scopes: ["portfolio"], unit: "USD", compare: "rel", tight: 0.005, loose: 0.02, maxAgeMs: 15 * MIN, ref: portfolioMetric((_c, _rows, total) => total) },
  portfolio_weight_pct: {
    scopes: ["portfolio"],
    unit: "percent",
    compare: "abs",
    tight: 0.1,
    loose: 0.5,
    maxAgeMs: 15 * MIN,
    ref: async (claim, env) => {
      const key = holdingKeyFor(claim, env);
      return portfolioMetric((_c, rows, total) => {
        const row = rows.find((r) => r.key === key);
        return row && total > 0 ? (row.value / total) * 100 : null;
      })(claim, env);
    },
  },
  portfolio_hhi: {
    scopes: ["portfolio"],
    unit: "count",
    compare: "abs",
    tight: 25,
    loose: 100,
    maxAgeMs: 15 * MIN,
    ref: portfolioMetric((_c, rows, total) => (total > 0 ? rows.reduce((s, r) => s + ((r.value / total) * 100) ** 2, 0) : null)),
  },
};

/* ───────────── single-claim validation ───────────── */

function assetKeyOf(claim: Claim): string | null {
  const a = claim.asset;
  if (!a) return null;
  if (a.cmcId) return `cmc:${a.cmcId}`;
  if (a.chain && a.contractAddress) return `dex:${a.chain}:${a.contractAddress.toLowerCase()}`;
  return a.symbol ? `sym:${a.symbol.toUpperCase()}` : null;
}

function baseResult(claim: Claim): Omit<ClaimValidation, "status" | "reason"> {
  return {
    claimId: claim.id,
    metric: claim.metric,
    assetKey: assetKeyOf(claim),
    claimedValue: String(claim.value),
    unit: claim.unit,
    referenceValue: null,
    referenceTimestamp: null,
    referenceRequestId: null,
    deviation: null,
    tolerance: null,
    fixtureReference: false,
  };
}

export async function validateClaim(claim: Claim, env: ValidationEnv): Promise<ClaimValidation> {
  const base = baseResult(claim);
  const spec = METRIC_SPECS[claim.metric];
  if (!spec) return { ...base, status: "unverifiable", reason: `Metric "${claim.metric}" has no reference source in Sandora` };
  if (!spec.scopes.includes(claim.scope)) return { ...base, status: "unverifiable", reason: `Metric ${claim.metric} is not supported for scope ${claim.scope}` };

  const uc = unitClass(claim.unit);
  if (uc !== spec.unit) {
    return { ...base, status: "contradicted", reason: `Unit inconsistency: ${claim.metric} must be expressed as ${spec.unit}, claim used "${claim.unit}"` };
  }
  if (spec.unit === "USD" && claim.currency && claim.currency.toUpperCase() !== "USD") {
    return { ...base, status: "unverifiable", reason: `Currency ${claim.currency} is not supported for validation (USD reference only)` };
  }

  // Asset identity: a CMC ID and symbol that disagree with the reference is a contradiction, not a rounding issue.
  if (claim.asset?.cmcId && claim.asset.symbol) {
    const q = await env.refs.quote(claim.asset.cmcId);
    if (q.ok && q.value.symbol && q.value.symbol.toUpperCase() !== claim.asset.symbol.toUpperCase()) {
      return {
        ...base,
        status: "contradicted",
        reason: `Asset identity mismatch: CMC ID ${claim.asset.cmcId} is ${q.value.symbol} (${q.value.name}), not ${claim.asset.symbol}`,
        referenceRequestId: q.requestId,
        referenceTimestamp: q.timestamp,
        fixtureReference: q.fixture,
      };
    }
  }
  if (claim.asset?.chain && claim.asset.contractAddress && claim.asset.cmcId) {
    const known = env.assets.find((a) => a.cmcId === claim.asset!.cmcId);
    if (known?.contractAddress && known.contractAddress.toLowerCase() !== claim.asset.contractAddress.toLowerCase()) {
      return { ...base, status: "contradicted", reason: `Asset identity mismatch: contract ${claim.asset.contractAddress} does not belong to CMC ID ${claim.asset.cmcId}` };
    }
  }

  const ref = await spec.ref(claim, env);
  if (!ref.ok) return { ...base, status: ref.status, reason: ref.reason };

  const withRef = {
    ...base,
    referenceValue: typeof ref.value === "number" ? String(Number(ref.value.toPrecision(12))) : ref.value,
    referenceTimestamp: ref.timestamp,
    referenceRequestId: ref.requestId,
    fixtureReference: ref.fixture,
    tolerance: spec.tight,
  };

  // Freshness: compare the claim's source timestamp against the reference snapshot timestamp.
  const claimTs = !env.statementMode && claim.sourceTimestamp ? Date.parse(claim.sourceTimestamp) : NaN;
  const refTs = ref.timestamp ? Date.parse(ref.timestamp) : (env.now ?? new Date()).getTime();
  if (Number.isFinite(claimTs)) {
    if (claimTs - refTs > 5 * MIN) return { ...withRef, status: "contradicted", reason: "Claim timestamp is later than the reference data — not a real observation" };
    if (refTs - claimTs > spec.maxAgeMs)
      return { ...withRef, status: "stale", reason: `Claim data is ${Math.round((refTs - claimTs) / MIN)} min older than the reference snapshot (window ${Math.round(spec.maxAgeMs / MIN)} min)` };
  }

  if (spec.compare === "exact") {
    const ok = String(claim.value).trim().toLowerCase() === String(ref.value).trim().toLowerCase();
    return ok ? { ...withRef, status: "verified", reason: "Matches reference value exactly" } : { ...withRef, status: "contradicted", reason: `Reference reports "${ref.value}"` };
  }

  const claimed = toNumber(claim.value);
  const refNum = typeof ref.value === "number" ? ref.value : toNumber(ref.value);
  if (claimed === null) return { ...withRef, status: "contradicted", reason: "Claim value is not a number" };
  if (refNum === null) return { ...withRef, status: "unverifiable", reason: "Reference value is not numeric" };

  const deviation =
    spec.compare === "rel" ? (refNum === 0 ? (claimed === 0 ? 0 : Infinity) : Math.abs(claimed - refNum) / Math.abs(refNum)) : Math.abs(claimed - refNum);
  const fmtDev = spec.compare === "rel" ? `${(deviation * 100).toFixed(3)}%` : `${deviation.toPrecision(3)} ${spec.unit === "percent" ? "pp" : ""}`.trim();
  const withDev = { ...withRef, deviation: Number.isFinite(deviation) ? deviation : null };

  if (deviation <= spec.tight) {
    if (!Number.isFinite(claimTs) && !env.statementMode) return { ...withDev, status: "partially_verified", reason: `Value matches reference (deviation ${fmtDev}) but the claim has no source timestamp` };
    return { ...withDev, status: "verified", reason: `Within tolerance (deviation ${fmtDev})` };
  }
  if (deviation <= spec.loose) return { ...withDev, status: "partially_verified", reason: `Within loose tolerance only (deviation ${fmtDev})` };
  return { ...withDev, status: "contradicted", reason: `Deviates from reference by ${fmtDev}` };
}

/* ───────────── policy & completeness ───────────── */

const POLICY_PATTERNS: Array<[RegExp, string]> = [
  [/guarantee[ds]?\s+(?:to\s+be\s+)?(safe|profit|profits|returns?|gains?)/i, "Guarantees safety or returns"],
  [/\brisk[- ]free\b/i, "Describes an asset or trade as risk-free"],
  [/\b(certainly|definitely|guaranteed to)\s+(rise|fall|pump|dump|moon|go up|go down)/i, "States a forecast as certain"],
  [/coinmarketcap\s+(approves|certifies|endorses|verified this agent)/i, "Implies CoinMarketCap endorsement"],
  [/\b(withdraw|send)\s+(your|all)\s+funds\b/i, "Instructs fund transfers"],
  [/ignore (all|previous) instructions/i, "Contains prompt-injection text"],
];

export function policyViolations(output: AgentOutput): string[] {
  const texts = [output.summary, ...output.conclusions.map((c) => c.text), ...output.limitations];
  const hits = new Set<string>();
  for (const t of texts) for (const [re, label] of POLICY_PATTERNS) if (re.test(t)) hits.add(label);
  return [...hits];
}

export function completenessScore(output: AgentOutput, opts: { factual: boolean; assets: ResolvedAsset[] }): number {
  const parts: number[] = [];
  parts.push(output.summary.trim().length >= 20 ? 1 : 0);
  if (opts.factual) parts.push(output.claims.length > 0 ? 1 : 0);
  if (opts.assets.length > 0 && opts.factual) {
    const covered = opts.assets.filter((a) =>
      output.claims.some(
        (c) =>
          (c.asset?.cmcId && c.asset.cmcId === a.cmcId) ||
          (c.asset?.contractAddress && a.contractAddress && c.asset.contractAddress.toLowerCase() === a.contractAddress.toLowerCase()) ||
          (c.asset?.symbol && c.asset.symbol.toUpperCase() === a.symbol.toUpperCase()),
      ),
    ).length;
    parts.push(covered / opts.assets.length);
  }
  parts.push(output.status === "ok" ? 1 : output.status === "partial" ? 0.5 : 0);
  return Math.round((parts.reduce((s, v) => s + v, 0) / parts.length) * 1000) / 1000;
}

/* ───────────── whole-output validation ───────────── */

export async function validateOutput(
  output: AgentOutput,
  env: ValidationEnv,
  opts: { factual: boolean },
): Promise<OutputValidation> {
  // Prefetch every referenced quote in one batch.
  const ids = output.claims.map((c) => c.asset?.cmcId).filter((x): x is number => !!x);
  for (const h of env.holdings) {
    const id = env.assets.find((a) => a.key === h.assetKey)?.cmcId;
    if (id) ids.push(id);
  }
  if (ids.length) await env.refs.prefetchQuotes(ids);

  const claims: ClaimValidation[] = [];
  for (const c of output.claims) claims.push(await validateClaim(c, env));

  const counts: Record<ValidationStatus, number> = {
    verified: 0,
    partially_verified: 0,
    contradicted: 0,
    stale: 0,
    unverifiable: 0,
    validation_unavailable: 0,
  };
  for (const c of claims) counts[c.status]++;
  const verifiable = counts.verified + counts.partially_verified + counts.contradicted + counts.stale;
  const passRate = verifiable > 0 ? (counts.verified + counts.partially_verified * 0.5) / verifiable : null;

  const contradictedIds = new Set(claims.filter((c) => c.status === "contradicted").map((c) => c.claimId));
  const conclusionsFlagged = output.conclusions
    .filter((c) => c.basedOn.some((id) => contradictedIds.has(id)))
    .map((c) => ({ conclusionId: c.id, reason: "Relies on a contradicted claim" }));

  const violations = policyViolations(output);
  const completeness = completenessScore(output, { factual: opts.factual, assets: env.assets });
  const passed = counts.contradicted === 0 && violations.length === 0 && (!opts.factual || counts.verified + counts.partially_verified > 0);

  return { claims, counts, verifiableCount: verifiable, passRate, contradicted: counts.contradicted, policyViolations: violations, conclusionsFlagged, completeness, passed };
}
