/**
 * Inventory of every CoinMarketCap endpoint Sandora integrates. Paths and parameters were taken from the
 * official TypeScript SDK (@coinmarketcap/sdk 6.0.0, generated from CMC's OpenAPI spec) and the official
 * skills repository (coinmarketcap-official/skills-for-ai-agents-by-CoinMarketCap @ a1eb84fc).
 * This file is the source for docs/CMC_ENDPOINTS.md and the runtime capability matrix.
 */

export type EndpointGroup = "quotes" | "global" | "derivatives" | "dex" | "map" | "account";

export interface EndpointDef {
  id: string;
  path: string;
  group: EndpointGroup;
  purpose: string;
  usedBy: string[];
  params: string[];
  validationUse: string;
  limitations: string;
  /** Path on the pay-per-request x402 surface, when CMC documents one. */
  x402Path?: string;
  /** Listed in CMC's keyless reference (`/public-api` prefix, no key). */
  keyless?: boolean;
}

export const CMC_ENDPOINTS = {
  quotesLatest: {
    id: "quotesLatest",
    keyless: true,
    path: "/v3/cryptocurrency/quotes/latest",
    group: "quotes",
    purpose: "Latest price, volume, market cap, dominance and % changes for assets resolved by CMC ID.",
    usedBy: ["Data Gateway (direct mode)", "MarketDNA", "Portfolio Analyst", "StableShield", "Validation Engine", "Template tools"],
    params: ["id (comma-separated CMC IDs)", "convert=USD", "skip_invalid=true"],
    validationUse: "Reference for price, volume_24h, market_cap, percent_change_*, market_cap_dominance, supply claims.",
    limitations: "Always queried by CMC ID (never by ambiguous symbol). `data` is an array sorted by ID; matched by id.",
    x402Path: "/x402/v3/cryptocurrency/quotes/latest",
  },
  listingsLatest: {
    id: "listingsLatest",
    keyless: true,
    path: "/v3/cryptocurrency/listings/latest",
    group: "quotes",
    purpose: "Ranked market listings used to put assets in market-cap context (rank buckets).",
    usedBy: ["LLM agents built in Agent Studio (cmc.listings tool)"],
    params: ["start", "limit", "convert=USD"],
    validationUse: "Reference for cmc_rank claims.",
    limitations: "Only the first page (limit<=100) is requested to bound credit usage.",
    x402Path: "/x402/v3/cryptocurrency/listings/latest",
  },
  cryptoMap: {
    id: "cryptoMap",
    keyless: true,
    path: "/v1/cryptocurrency/map",
    group: "map",
    purpose: "Entity resolution: symbol → CMC ID, slug, rank and token platform/contract.",
    usedBy: ["Master Orchestrator (entity resolution)", "Validation Engine (asset identity)"],
    params: ["symbol (comma-separated)", "listing_status=active"],
    validationUse: "Asset identity verification (symbol ↔ CMC ID).",
    limitations: "A symbol can map to several assets; the active asset with the best rank is chosen and alternatives are recorded.",
  },
  globalMetrics: {
    id: "globalMetrics",
    keyless: true,
    path: "/v1/global-metrics/quotes/latest",
    group: "global",
    purpose: "Total market cap, volume, BTC/ETH dominance, stablecoin and derivatives volume.",
    usedBy: ["MarketDNA", "StableShield", "Validation Engine"],
    params: ["convert=USD"],
    validationUse: "Reference for total_market_cap, total_volume_24h, btc_dominance, eth_dominance, stablecoin_market_cap claims.",
    limitations: "Market-wide aggregates only.",
  },
  fearGreedLatest: {
    id: "fearGreedLatest",
    keyless: true,
    path: "/v3/fear-and-greed/latest",
    group: "global",
    purpose: "CMC Crypto Fear and Greed index (0–100) with its classification, as a market-sentiment reading.",
    usedBy: ["MarketDNA", "Validation Engine", "LLM agents built in Agent Studio (cmc.fear_greed tool)"],
    params: [],
    validationUse: "Reference for fear_greed_index claims.",
    limitations: "CMC updates the index every 15 minutes. It is a sentiment indicator, not a forecast; Sandora reports it as reported.",
  },
  derivativesPairs: {
    id: "derivativesPairs",
    path: "/v5/cryptocurrency/derivatives/market-pairs/list/latest",
    group: "derivatives",
    purpose: "Perpetual and futures markets for an asset: exchange, price, open interest, funding rate, volume.",
    usedBy: ["FundingPilot", "MarketDNA", "Validation Engine (funding / open-interest claims)"],
    params: ["crypto_id", "category=perpetual", "limit=100", "convert=USD"],
    validationUse: "Reference for funding_rate, open_interest and derivatives volume claims per exchange/pair.",
    limitations: "Funding interval is not part of the response; Sandora never assumes one. Funding rate is shown as reported.",
  },
  liquidationsTotal: {
    id: "liquidationsTotal",
    path: "/v5/derivatives/liquidations/quotes/latest",
    group: "derivatives",
    purpose: "Market-wide long/short liquidations over 1h/4h/24h windows.",
    usedBy: ["Validation Engine (market-wide liquidation claims)", "LLM agents (cmc.liquidations_total tool)"],
    params: ["convert=USD"],
    validationUse: "Reference for market-wide liquidation claims.",
    limitations: "Aggregate across exchanges covered by CMC.",
  },
  liquidationsByCrypto: {
    id: "liquidationsByCrypto",
    path: "/v5/derivatives/liquidations/cryptocurrency/list/latest",
    group: "derivatives",
    purpose: "Per-asset long/short liquidations — needed to attribute liquidation pressure to portfolio assets.",
    usedBy: ["MarketDNA", "Validation Engine (per-asset liquidation claims)"],
    params: ["crypto_id (comma-separated)", "convert=USD"],
    validationUse: "Reference for per-asset liquidation claims.",
    limitations: "Added beyond the suggested endpoint list because per-asset liquidations are needed to attribute liquidation pressure to specific assets.",
  },
  dexSearch: {
    id: "dexSearch",
    path: "/v1/dex/search",
    group: "dex",
    purpose: "Find DEX tokens by keyword/contract: chain, address, price, liquidity, FDV.",
    usedBy: ["TokenGuard", "Master Orchestrator (token entity resolution)"],
    params: ["q", "platform (optional)", "limit"],
    validationUse: "Token identity (chain + contract).",
    limitations: "Abbreviated field names (plt, addr, liq, …) are normalized by the gateway.",
    x402Path: "/x402/v1/dex/search",
  },
  dexTokenPools: {
    id: "dexTokenPools",
    path: "/v1/dex/token/pools",
    group: "dex",
    purpose: "Top liquidity pools for a token; used to compute liquidity concentration.",
    usedBy: ["TokenGuard", "StableShield (Ethereum stablecoin pools)", "Validation Engine (liquidity claims)"],
    params: ["platform", "address", "size"],
    validationUse: "Reference for pool liquidity and concentration claims.",
    limitations: "Liquidity values arrive as strings and are parsed to numbers.",
  },
  dexTokenLiquidity: {
    id: "dexTokenLiquidity",
    path: "/v1/dex/token-liquidity/query",
    group: "dex",
    purpose: "Liquidity history for a token; used for liquidity trend.",
    usedBy: ["TokenGuard"],
    params: ["platform", "address", "interval", "limit"],
    validationUse: "Reference for liquidity trend claims.",
    limitations: "Series granularity depends on CMC; only a short window is requested.",
  },
  dexSecurity: {
    id: "dexSecurity",
    path: "/v1/dex/security/detail",
    group: "dex",
    purpose: "Available token security indicators (honeypot, mintable, verified contract, taxes, risk items).",
    usedBy: ["TokenGuard"],
    params: ["platformName", "address"],
    validationUse: "Reference for security-indicator claims.",
    limitations: "Indicators are not a safety guarantee; Sandora never labels a token as safe.",
  },
  dexPairsQuotes: {
    id: "dexPairsQuotes",
    path: "/v4/dex/pairs/quotes/latest",
    group: "dex",
    purpose: "Latest quote, liquidity and buy/sell activity for a specific DEX pair.",
    usedBy: ["LLM agents built in Agent Studio (cmc.dex_pair tool)"],
    params: ["contract_address", "network_slug"],
    validationUse: "Reference for pair-level price and liquidity claims.",
    limitations: "Requires a pair (pool) address.",
    x402Path: "/x402/v4/dex/pairs/quotes/latest",
  },
  keyInfo: {
    id: "keyInfo",
    path: "/v1/key/info",
    group: "account",
    purpose: "Plan, rate limits and credit usage of the configured key; populates the capability matrix.",
    usedBy: ["Administration (API usage)"],
    params: [],
    validationUse: "—",
    limitations: "Pro API key mode only.",
  },
} as const satisfies Record<string, EndpointDef>;

export type EndpointId = keyof typeof CMC_ENDPOINTS;

/** Tools exposed to agents through the gateway (never raw HTTP). */
export const GATEWAY_TOOLS = [
  { id: "cmc.quotes", endpoint: "quotesLatest", label: "Quotes (price, volume, market cap)" },
  { id: "cmc.listings", endpoint: "listingsLatest", label: "Market listings (rank context)" },
  { id: "cmc.global", endpoint: "globalMetrics", label: "Global market metrics" },
  { id: "cmc.fear_greed", endpoint: "fearGreedLatest", label: "CMC Fear & Greed index" },
  { id: "cmc.derivatives", endpoint: "derivativesPairs", label: "Derivatives markets (funding, open interest)" },
  { id: "cmc.liquidations", endpoint: "liquidationsByCrypto", label: "Liquidations by asset" },
  { id: "cmc.liquidations_total", endpoint: "liquidationsTotal", label: "Market-wide liquidations" },
  { id: "cmc.dex_search", endpoint: "dexSearch", label: "DEX token search" },
  { id: "cmc.dex_pools", endpoint: "dexTokenPools", label: "DEX token pools" },
  { id: "cmc.dex_liquidity", endpoint: "dexTokenLiquidity", label: "DEX liquidity history" },
  { id: "cmc.dex_security", endpoint: "dexSecurity", label: "DEX token security indicators" },
  { id: "cmc.dex_pair", endpoint: "dexPairsQuotes", label: "DEX pair quotes" },
] as const satisfies ReadonlyArray<{ id: string; endpoint: EndpointId; label: string }>;

export type GatewayToolId = (typeof GATEWAY_TOOLS)[number]["id"] | `mcp.${string}`;

export const TTL_GROUP: Record<EndpointGroup, "quotes" | "global" | "derivatives" | "dex" | "map"> = {
  quotes: "quotes",
  global: "global",
  derivatives: "derivatives",
  dex: "dex",
  map: "map",
  account: "global",
};
