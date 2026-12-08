/**
 * Normalizers from raw CoinMarketCap response bodies (shapes per @coinmarketcap/sdk 6.0.0 generated types)
 * into the stable internal types used by agents and validation. Parsing is defensive: unknown fields are
 * ignored, missing numbers become null, and nothing is invented.
 */

export interface AssetQuote {
  cmcId: number;
  symbol: string;
  name: string;
  slug: string;
  rank: number | null;
  isActive: boolean;
  platform: { name: string | null; slug: string | null; tokenAddress: string | null } | null;
  priceUsd: number | null;
  volume24hUsd: number | null;
  volumeChange24hPct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  marketCapDominancePct: number | null;
  percentChange1h: number | null;
  percentChange24h: number | null;
  percentChange7d: number | null;
  percentChange30d: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  maxSupply: number | null;
  tags: string[];
  lastUpdated: string | null;
}

export interface GlobalMetrics {
  btcDominancePct: number | null;
  ethDominancePct: number | null;
  btcDominanceChange24hPct: number | null;
  totalMarketCapUsd: number | null;
  totalVolume24hUsd: number | null;
  totalMarketCapChange24hPct: number | null;
  totalVolumeChange24hPct: number | null;
  stablecoinMarketCapUsd: number | null;
  stablecoinVolume24hUsd: number | null;
  derivativesVolume24hUsd: number | null;
  defiMarketCapUsd: number | null;
  activeCryptocurrencies: number | null;
  lastUpdated: string | null;
}

export interface FearGreed {
  /** Index value, 0 (extreme fear) to 100 (extreme greed). */
  value: number | null;
  classification: string | null;
  updateTime: string | null;
}

export interface DerivativesPair {
  marketId: number | null;
  pairSymbol: string;
  category: string | null;
  exchangeName: string;
  exchangeSlug: string;
  quoteSymbol: string | null;
  priceUsd: number | null;
  volume24hUsd: number | null;
  openInterestUsd: number | null;
  fundingRate: number | null;
  indexPrice: number | null;
  indexBasis: number | null;
  outlierDetected: boolean;
  excluded: boolean;
  lastUpdated: string | null;
}

export interface DerivativesMarkets {
  cryptoId: number | null;
  symbol: string | null;
  numMarketPairs: number | null;
  pairs: DerivativesPair[];
}

export interface LiquidationWindowSet {
  total1hUsd: number | null;
  long1hUsd: number | null;
  short1hUsd: number | null;
  total4hUsd: number | null;
  long4hUsd: number | null;
  short4hUsd: number | null;
  total24hUsd: number | null;
  long24hUsd: number | null;
  short24hUsd: number | null;
  lastUpdated: string | null;
}

export interface AssetLiquidations extends LiquidationWindowSet {
  cryptoId: number | null;
  symbol: string | null;
}

export interface DexToken {
  name: string | null;
  symbol: string | null;
  chain: string | null;
  platformId: number | null;
  address: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  cmcId: number | null;
}

export interface DexPool {
  address: string | null;
  dexName: string | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  token0: { symbol: string | null; address: string | null };
  token1: { symbol: string | null; address: string | null };
  publishedAt: string | null;
}

export interface LiquidityPoint {
  time: string;
  liquidityUsd: number | null;
}

export interface DexSecurity {
  chain: string | null;
  contractAddress: string | null;
  exists: boolean | null;
  securityLevel: string | null;
  categoryLevel: string | null;
  buyTaxPct: number | null;
  sellTaxPct: number | null;
  contractVerified: boolean | null;
  flaggedByVendor: boolean | null;
  reported: boolean | null;
  vendorSource: string | null;
  indicators: Array<{ code: string; riskLevel: string | null; hit: boolean; description: string | null }>;
  display: Record<string, string>;
  tags: string[];
}

export interface DexPairQuote {
  pairAddress: string | null;
  name: string | null;
  network: string | null;
  dex: string | null;
  baseSymbol: string | null;
  quoteSymbol: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  buys24h: number | null;
  sells24h: number | null;
  transactions24h: number | null;
  buyTaxPct: number | null;
  sellTaxPct: number | null;
  lastUpdated: string | null;
}

export interface MapEntry {
  cmcId: number;
  rank: number | null;
  name: string;
  symbol: string;
  slug: string;
  isActive: boolean;
  platform: { name: string | null; slug: string | null; tokenAddress: string | null } | null;
}

export interface KeyInfo {
  plan: Record<string, unknown> | null;
  usage: Record<string, unknown> | null;
}

/* ─────────────── helpers ─────────────── */

type Obj = Record<string, unknown>;

export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : typeof v === "number" ? String(v) : null;
}

function obj(v: unknown): Obj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function pickUsdQuote(quote: unknown): Obj {
  // v3 endpoints return quote as an array of per-convert objects; older shapes use a map keyed by symbol.
  if (Array.isArray(quote)) {
    const usd = quote.find((q) => obj(q).symbol === "USD" || obj(q).id === 2781);
    return obj(usd ?? quote[0]);
  }
  const m = obj(quote);
  return obj(m.USD ?? Object.values(m)[0]);
}

function platformOf(p: unknown): AssetQuote["platform"] {
  if (!p || typeof p !== "object") return null;
  const o = obj(p);
  return { name: str(o.name), slug: str(o.slug), tokenAddress: str(o.token_address) };
}

/* ─────────────── normalizers ─────────────── */

export function normalizeQuotes(body: unknown): AssetQuote[] {
  const data = obj(body).data;
  const rows = Array.isArray(data) ? data : Object.values(obj(data)).flatMap((v) => (Array.isArray(v) ? v : [v]));
  return rows
    .map((r) => {
      const o = obj(r);
      const q = pickUsdQuote(o.quote);
      const id = num(o.id);
      if (id === null) return null;
      const tags = arr(o.tags).map((t) => (typeof t === "string" ? t : str(obj(t).slug) ?? "")).filter(Boolean);
      return {
        cmcId: id,
        symbol: str(o.symbol) ?? "",
        name: str(o.name) ?? "",
        slug: str(o.slug) ?? "",
        rank: num(o.cmc_rank),
        isActive: num(o.is_active) !== 0,
        platform: platformOf(o.platform),
        priceUsd: num(q.price),
        volume24hUsd: num(q.volume_24h),
        volumeChange24hPct: num(q.volume_change_24h),
        marketCapUsd: num(q.market_cap),
        fdvUsd: num(q.fully_diluted_market_cap),
        marketCapDominancePct: num(q.market_cap_dominance),
        percentChange1h: num(q.percent_change_1h),
        percentChange24h: num(q.percent_change_24h),
        percentChange7d: num(q.percent_change_7d),
        percentChange30d: num(q.percent_change_30d),
        circulatingSupply: num(o.circulating_supply),
        totalSupply: num(o.total_supply),
        maxSupply: num(o.max_supply),
        tags,
        lastUpdated: str(q.last_updated) ?? str(o.last_updated),
      } satisfies AssetQuote;
    })
    .filter((x): x is AssetQuote => x !== null);
}

export function normalizeGlobal(body: unknown): GlobalMetrics {
  const d = obj(obj(body).data);
  const q = pickUsdQuote(d.quote);
  return {
    btcDominancePct: num(d.btc_dominance),
    ethDominancePct: num(d.eth_dominance),
    btcDominanceChange24hPct: num(d.btc_dominance_24h_percentage_change),
    totalMarketCapUsd: num(q.total_market_cap),
    totalVolume24hUsd: num(q.total_volume_24h),
    totalMarketCapChange24hPct: num(q.total_market_cap_yesterday_percentage_change),
    totalVolumeChange24hPct: num(q.total_volume_24h_yesterday_percentage_change),
    stablecoinMarketCapUsd: num(q.stablecoin_market_cap ?? d.stablecoin_market_cap),
    stablecoinVolume24hUsd: num(q.stablecoin_volume_24h ?? d.stablecoin_volume_24h),
    derivativesVolume24hUsd: num(q.derivatives_volume_24h ?? d.derivatives_volume_24h),
    defiMarketCapUsd: num(q.defi_market_cap ?? d.defi_market_cap),
    activeCryptocurrencies: num(d.active_cryptocurrencies),
    lastUpdated: str(q.last_updated) ?? str(d.last_updated),
  };
}

export function normalizeFearGreed(body: unknown): FearGreed {
  const d = obj(obj(body).data);
  return {
    value: num(d.value),
    classification: str(d.value_classification),
    updateTime: str(d.update_time),
  };
}

export function normalizeDerivatives(body: unknown): DerivativesMarkets {
  const d = obj(obj(body).data);
  const pairs = arr(d.market_pairs).map((p) => {
    const o = obj(p);
    const ex = obj(o.exchange);
    const norm = pickUsdQuote(o.quotes);
    const reported = obj(arr(o.exchange_reported_quotes).find((q) => obj(q).convert_symbol === "USD") ?? arr(o.exchange_reported_quotes)[0]);
    const exclusions = arr(o.exclusions);
    return {
      marketId: num(o.market_id),
      pairSymbol: str(o.market_pair_symbol) ?? "",
      category: str(o.category),
      exchangeName: str(ex.exchange_name) ?? "Unknown exchange",
      exchangeSlug: str(ex.exchange_slug) ?? "",
      quoteSymbol: str(obj(o.market_pair_quote).symbol),
      priceUsd: num(norm.price) ?? num(reported.price),
      volume24hUsd: num(norm.volume_24h),
      openInterestUsd: num(norm.open_interest) ?? num(reported.open_interest),
      fundingRate: num(reported.funding_rate),
      indexPrice: num(reported.index_price),
      indexBasis: num(reported.index_basis),
      outlierDetected: o.outlier_detected === true,
      excluded: exclusions.length > 0,
      lastUpdated: str(norm.last_updated) ?? str(reported.last_updated),
    } satisfies DerivativesPair;
  });
  return { cryptoId: num(d.crypto_id), symbol: str(d.symbol), numMarketPairs: num(d.num_market_pairs), pairs };
}

function liqWindows(q: Obj): LiquidationWindowSet {
  return {
    total1hUsd: num(q.total_liquidations_1h),
    long1hUsd: num(q.long_liquidations_1h),
    short1hUsd: num(q.short_liquidations_1h),
    total4hUsd: num(q.total_liquidations_4h),
    long4hUsd: num(q.long_liquidations_4h),
    short4hUsd: num(q.short_liquidations_4h),
    total24hUsd: num(q.total_liquidations_24h),
    long24hUsd: num(q.long_liquidations_24h),
    short24hUsd: num(q.short_liquidations_24h),
    lastUpdated: str(q.last_updated),
  };
}

export function normalizeLiquidationsTotal(body: unknown): LiquidationWindowSet {
  const d = obj(obj(body).data);
  return liqWindows(pickUsdQuote(d.quotes));
}

export function normalizeLiquidationsByCrypto(body: unknown): AssetLiquidations[] {
  const d = obj(obj(body).data);
  return arr(d.cryptocurrencies).map((c) => {
    const o = obj(c);
    return { cryptoId: num(o.crypto_id), symbol: str(o.symbol), ...liqWindows(pickUsdQuote(o.quotes)) };
  });
}

export function normalizeDexSearch(body: unknown): DexToken[] {
  const d = obj(obj(body).data);
  return arr(d.tks).map((t) => {
    const o = obj(t);
    return {
      name: str(o.n),
      symbol: str(o.s),
      chain: str(o.plt),
      platformId: num(o.pltId ?? o.plti),
      address: str(o.addr),
      priceUsd: num(o.pu),
      priceChange24hPct: num(o.pc24h),
      volume24hUsd: num(o.v24h),
      liquidityUsd: num(o.liq),
      marketCapUsd: num(o.mc),
      fdvUsd: num(o.fdv),
      cmcId: num(o.cid),
    };
  });
}

export function normalizeDexPools(body: unknown): DexPool[] {
  return arr(obj(body).data).map((p) => {
    const o = obj(p);
    const t0 = obj(o.t0);
    const t1 = obj(o.t1);
    return {
      address: str(o.addr),
      dexName: str(o.exn),
      liquidityUsd: num(o.liqUsd),
      volume24hUsd: num(o.v24),
      token0: { symbol: str(t0.sym), address: str(t0.addr) },
      token1: { symbol: str(t1.sym), address: str(t1.addr) },
      publishedAt: str(o.pubAt),
    };
  });
}

export function normalizeDexLiquidity(body: unknown): LiquidityPoint[] {
  const data = obj(body).data;
  // SDK shape: data = [{ snapshotTime, liquidityUsd }]. Skills-reference shape: data = { liquidity_history: [{ timestamp, liquidity }] }.
  const rows = Array.isArray(data) ? data : arr(obj(data).liquidity_history);
  return rows
    .map((p) => {
      const o = obj(p);
      if (o.snapshotTime === undefined && o.timestamp !== undefined) {
        const ts = typeof o.timestamp === "string" && !/^\d+$/.test(o.timestamp) ? Date.parse(o.timestamp) : num(o.timestamp);
        if (ts === null || Number.isNaN(ts)) return null;
        return { time: new Date(ts < 1e12 ? ts * 1000 : ts).toISOString(), liquidityUsd: num(o.liquidity ?? o.liquidityUsd) };
      }
      const t = num(o.snapshotTime);
      if (t === null) return null;
      const ms = t < 1e12 ? t * 1000 : t;
      return { time: new Date(ms).toISOString(), liquidityUsd: num(o.liquidityUsd) };
    })
    .filter((x): x is LiquidityPoint => x !== null)
    .sort((a, b) => a.time.localeCompare(b.time));
}

function pct(v: unknown): number | null {
  const n = num(v);
  if (n === null) return null;
  // CMC returns taxes as strings; values <= 1 are treated as fractions only when explicitly fractional.
  return n;
}

export function normalizeDexSecurity(body: unknown): DexSecurity | null {
  const first = arr(obj(body).data)[0];
  if (!first) return null;
  const o = obj(first);
  const extra = obj(o.extra);
  const display = { ...obj(o.evmDisplay), ...obj(o.solanaDisplay) };
  return {
    chain: str(o.platformName),
    contractAddress: str(o.tokenContractAddress),
    exists: typeof o.exist === "boolean" ? o.exist : null,
    securityLevel: str(o.securityLevel),
    categoryLevel: str(o.categoryLevel),
    buyTaxPct: pct(extra.buyTax),
    sellTaxPct: pct(extra.sellTax),
    contractVerified: typeof extra.isVerified === "boolean" ? extra.isVerified : null,
    flaggedByVendor: typeof extra.isFlaggedByVendor === "boolean" ? extra.isFlaggedByVendor : null,
    reported: typeof extra.isReported === "boolean" ? extra.isReported : null,
    vendorSource: str(extra.source),
    indicators: arr(o.securityItems).map((i) => {
      const it = obj(i);
      return {
        code: str(it.code) ?? str(it.riskCode) ?? "unknown",
        riskLevel: str(it.riskyLevel),
        hit: it.isHit === true,
        description: str(it.des),
      };
    }),
    display: Object.fromEntries(Object.entries(display).filter(([, v]) => typeof v === "string")) as Record<string, string>,
    tags: arr(o.tags).filter((t): t is string => typeof t === "string"),
  };
}

export function normalizeDexPairQuotes(body: unknown): DexPairQuote[] {
  return arr(obj(body).data).map((p) => {
    const o = obj(p);
    const q = obj(arr(o.quote)[0]);
    return {
      pairAddress: str(o.contract_address),
      name: str(o.name),
      network: str(o.network_slug),
      dex: str(o.dex_slug),
      baseSymbol: str(o.base_asset_symbol),
      quoteSymbol: str(o.quote_asset_symbol),
      priceUsd: num(q.price),
      liquidityUsd: num(q.liquidity),
      volume24hUsd: num(q.volume_24h),
      buys24h: num(o["24h_no_of_buys"]),
      sells24h: num(o["24h_no_of_sells"]),
      transactions24h: num(o.num_transactions_24h),
      buyTaxPct: num(o.buy_tax),
      sellTaxPct: num(o.sell_tax),
      lastUpdated: str(q.last_updated) ?? str(o.last_updated),
    };
  });
}

export function normalizeMap(body: unknown): MapEntry[] {
  return arr(obj(body).data)
    .map((r) => {
      const o = obj(r);
      const id = num(o.id);
      if (id === null) return null;
      return {
        cmcId: id,
        rank: num(o.rank),
        name: str(o.name) ?? "",
        symbol: str(o.symbol) ?? "",
        slug: str(o.slug) ?? "",
        isActive: num(o.is_active) !== 0 && o.status !== "inactive",
        platform: platformOf(o.platform),
      };
    })
    .filter((x): x is MapEntry => x !== null);
}

export function normalizeKeyInfo(body: unknown): KeyInfo {
  const d = obj(obj(body).data);
  return { plan: (d.plan as Obj) ?? null, usage: (d.usage as Obj) ?? null };
}

/** CMC `status` block (present on every Pro API response). */
export function statusOf(body: unknown): { timestamp: string | null; errorCode: string | null; errorMessage: string | null; creditCount: number } {
  const s = obj(obj(body).status);
  const code = s.error_code === undefined || s.error_code === null ? null : String(s.error_code);
  return {
    timestamp: str(s.timestamp),
    errorCode: code && code !== "0" ? code : null,
    errorMessage: str(s.error_message),
    creditCount: num(s.credit_count) ?? 0,
  };
}
