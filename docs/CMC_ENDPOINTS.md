# CoinMarketCap endpoint inventory

Generated from `src/lib/cmc/endpoints.ts` (`npx tsx scripts/gen-endpoint-docs.ts`).
Paths and parameter names were verified against CoinMarketCap's official TypeScript SDK (`@coinmarketcap/sdk` 6.0.0, generated from CMC's OpenAPI spec)
and the official skills repository (`coinmarketcap-official/skills-for-ai-agents-by-CoinMarketCap` @ `a1eb84fc`).

All calls go through the CoinMarketCap Data Gateway (`src/lib/cmc/gateway.ts`), which adds TTL caching, in-flight de-duplication, client-side rate limiting,
retries with exponential backoff (honouring `Retry-After`), timeouts, normalization, usage/credit tracking, explicit unavailable states and source attribution.
Assets are always requested by CMC ID (resolved once through `/v1/cryptocurrency/map`), never by ambiguous symbol.

**Plan availability.** CoinMarketCap's API reference (checked 6 December 2026) lists every endpoint below (v3 quotes and listings, the ID map, global metrics,
the Fear & Greed index, the v5 derivatives and liquidations endpoints, the five DEX endpoints and key info) on every plan from **Basic** upward, so Sandora
does not depend on endpoints that need a paid tier.
Credits on Basic are limited, so set `CMC_RATE_LIMIT_PER_MINUTE` and the cache TTLs to match the key's plan.

The official MCP server (`https://mcp.coinmarketcap.com/mcp`, header `X-CMC-MCP-API-KEY`) is integrated in `src/lib/cmc/mcp.ts`: tools are discovered with
`tools/list` at runtime and only the reviewed allowlist (global derivatives metrics, global metrics, technical analysis, narratives, macro events, quotes, search) is exposed.

### `GET /v3/cryptocurrency/quotes/latest`

| | |
|---|---|
| Purpose | Latest price, volume, market cap, dominance and % changes for assets resolved by CMC ID. |
| Used by | Data Gateway (direct mode), MarketDNA, Portfolio Analyst, StableShield, Validation Engine, Template tools |
| Gateway tool | `cmc.quotes` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`); x402 pay-per-request at `/x402/v3/cryptocurrency/quotes/latest` (no key); also keyless at `/public-api` when `CMC_ACCESS_MODE=public` |
| Parameters | `id (comma-separated CMC IDs)`, `convert=USD`, `skip_invalid=true` |
| Validation usage | Reference for price, volume_24h, market_cap, percent_change_*, market_cap_dominance, supply claims. |
| Cache group / TTL | `quotes` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Always queried by CMC ID (never by ambiguous symbol). `data` is an array sorted by ID; matched by id. |

### `GET /v3/cryptocurrency/listings/latest`

| | |
|---|---|
| Purpose | Ranked market listings used to put assets in market-cap context (rank buckets). |
| Used by | LLM agents built in Agent Studio (cmc.listings tool) |
| Gateway tool | `cmc.listings` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`); x402 pay-per-request at `/x402/v3/cryptocurrency/listings/latest` (no key); also keyless at `/public-api` when `CMC_ACCESS_MODE=public` |
| Parameters | `start`, `limit`, `convert=USD` |
| Validation usage | Reference for cmc_rank claims. |
| Cache group / TTL | `quotes` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Only the first page (limit<=100) is requested to bound credit usage. |

### `GET /v1/cryptocurrency/map`

| | |
|---|---|
| Purpose | Entity resolution: symbol → CMC ID, slug, rank and token platform/contract. |
| Used by | Master Orchestrator (entity resolution), Validation Engine (asset identity) |
| Gateway tool | `internal` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`); also keyless at `/public-api` when `CMC_ACCESS_MODE=public` |
| Parameters | `symbol (comma-separated)`, `listing_status=active` |
| Validation usage | Asset identity verification (symbol ↔ CMC ID). |
| Cache group / TTL | `map` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | A symbol can map to several assets; the active asset with the best rank is chosen and alternatives are recorded. |

### `GET /v1/global-metrics/quotes/latest`

| | |
|---|---|
| Purpose | Total market cap, volume, BTC/ETH dominance, stablecoin and derivatives volume. |
| Used by | MarketDNA, StableShield, Validation Engine |
| Gateway tool | `cmc.global` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`); also keyless at `/public-api` when `CMC_ACCESS_MODE=public` |
| Parameters | `convert=USD` |
| Validation usage | Reference for total_market_cap, total_volume_24h, btc_dominance, eth_dominance, stablecoin_market_cap claims. |
| Cache group / TTL | `global` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Market-wide aggregates only. |

### `GET /v3/fear-and-greed/latest`

| | |
|---|---|
| Purpose | CMC Crypto Fear and Greed index (0–100) with its classification, as a market-sentiment reading. |
| Used by | MarketDNA, Validation Engine, LLM agents built in Agent Studio (cmc.fear_greed tool) |
| Gateway tool | `cmc.fear_greed` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`); also keyless at `/public-api` when `CMC_ACCESS_MODE=public` |
| Parameters | — |
| Validation usage | Reference for fear_greed_index claims. |
| Cache group / TTL | `global` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | CMC updates the index every 15 minutes. It is a sentiment indicator, not a forecast; Sandora reports it as reported. |

### `GET /v5/cryptocurrency/derivatives/market-pairs/list/latest`

| | |
|---|---|
| Purpose | Perpetual and futures markets for an asset: exchange, price, open interest, funding rate, volume. |
| Used by | FundingPilot, MarketDNA, Validation Engine (funding / open-interest claims) |
| Gateway tool | `cmc.derivatives` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`) |
| Parameters | `crypto_id`, `category=perpetual`, `limit=100`, `convert=USD` |
| Validation usage | Reference for funding_rate, open_interest and derivatives volume claims per exchange/pair. |
| Cache group / TTL | `derivatives` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Funding interval is not part of the response; Sandora never assumes one. Funding rate is shown as reported. |

### `GET /v5/derivatives/liquidations/quotes/latest`

| | |
|---|---|
| Purpose | Market-wide long/short liquidations over 1h/4h/24h windows. |
| Used by | Validation Engine (market-wide liquidation claims), LLM agents (cmc.liquidations_total tool) |
| Gateway tool | `cmc.liquidations_total` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`) |
| Parameters | `convert=USD` |
| Validation usage | Reference for market-wide liquidation claims. |
| Cache group / TTL | `derivatives` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Aggregate across exchanges covered by CMC. |

### `GET /v5/derivatives/liquidations/cryptocurrency/list/latest`

| | |
|---|---|
| Purpose | Per-asset long/short liquidations — needed to attribute liquidation pressure to portfolio assets. |
| Used by | MarketDNA, Validation Engine (per-asset liquidation claims) |
| Gateway tool | `cmc.liquidations` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`) |
| Parameters | `crypto_id (comma-separated)`, `convert=USD` |
| Validation usage | Reference for per-asset liquidation claims. |
| Cache group / TTL | `derivatives` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Added beyond the suggested endpoint list because per-asset liquidations are needed to attribute liquidation pressure to specific assets. |

### `GET /v1/dex/search`

| | |
|---|---|
| Purpose | Find DEX tokens by keyword/contract: chain, address, price, liquidity, FDV. |
| Used by | TokenGuard, Master Orchestrator (token entity resolution) |
| Gateway tool | `cmc.dex_search` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`); x402 pay-per-request at `/x402/v1/dex/search` (no key) |
| Parameters | `q`, `platform (optional)`, `limit` |
| Validation usage | Token identity (chain + contract). |
| Cache group / TTL | `dex` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Abbreviated field names (plt, addr, liq, …) are normalized by the gateway. |

### `GET /v1/dex/token/pools`

| | |
|---|---|
| Purpose | Top liquidity pools for a token; used to compute liquidity concentration. |
| Used by | TokenGuard, StableShield (Ethereum stablecoin pools), Validation Engine (liquidity claims) |
| Gateway tool | `cmc.dex_pools` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`) |
| Parameters | `platform`, `address`, `size` |
| Validation usage | Reference for pool liquidity and concentration claims. |
| Cache group / TTL | `dex` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Liquidity values arrive as strings and are parsed to numbers. |

### `GET /v1/dex/token-liquidity/query`

| | |
|---|---|
| Purpose | Liquidity history for a token; used for liquidity trend. |
| Used by | TokenGuard |
| Gateway tool | `cmc.dex_liquidity` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`) |
| Parameters | `platform`, `address`, `interval`, `limit` |
| Validation usage | Reference for liquidity trend claims. |
| Cache group / TTL | `dex` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Series granularity depends on CMC; only a short window is requested. |

### `GET /v1/dex/security/detail`

| | |
|---|---|
| Purpose | Available token security indicators (honeypot, mintable, verified contract, taxes, risk items). |
| Used by | TokenGuard |
| Gateway tool | `cmc.dex_security` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`) |
| Parameters | `platformName`, `address` |
| Validation usage | Reference for security-indicator claims. |
| Cache group / TTL | `dex` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Indicators are not a safety guarantee; Sandora never labels a token as safe. |

### `GET /v4/dex/pairs/quotes/latest`

| | |
|---|---|
| Purpose | Latest quote, liquidity and buy/sell activity for a specific DEX pair. |
| Used by | LLM agents built in Agent Studio (cmc.dex_pair tool) |
| Gateway tool | `cmc.dex_pair` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`); x402 pay-per-request at `/x402/v4/dex/pairs/quotes/latest` (no key) |
| Parameters | `contract_address`, `network_slug` |
| Validation usage | Reference for pair-level price and liquidity claims. |
| Cache group / TTL | `dex` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Requires a pair (pool) address. |

### `GET /v1/key/info`

| | |
|---|---|
| Purpose | Plan, rate limits and credit usage of the configured key; populates the capability matrix. |
| Used by | Administration (API usage) |
| Gateway tool | `internal` |
| Authentication | Pro API key (`X-CMC_PRO_API_KEY`) |
| Parameters | — |
| Validation usage | — |
| Cache group / TTL | `account` (configurable via `CMC_CACHE_TTL_*`) |
| Known limitations | Pro API key mode only. |

