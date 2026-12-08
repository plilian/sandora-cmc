/**
 * DEVELOPMENT FIXTURES — NOT MARKET DATA.
 *
 * Used only when no CoinMarketCap credentials are configured (CMC_ACCESS_MODE=fixtures). Bodies follow the
 * documented response shapes so the same normalizers, agents and validators run end to end, but every value is
 * illustrative. Responses produced here are tagged `fixture: true` and the UI labels them prominently.
 * The BTC quote is modeled on the example response in CMC's official quotes documentation.
 */

export const FIXTURE_NOTICE =
  "Development fixture data — illustrative values, not live CoinMarketCap market data. Configure CMC_PRO_API_KEY for real data.";

type FixtureAsset = {
  id: number;
  symbol: string;
  name: string;
  slug: string;
  rank: number;
  price: number;
  vol: number;
  mcap: number;
  dom: number;
  ch1h: number;
  ch24h: number;
  ch7d: number;
  ch30d: number;
  circ: number;
  total: number;
  max: number | null;
  tags: string[];
  platform?: { id: number; name: string; symbol: string; slug: string; token_address: string };
};

const ASSETS: FixtureAsset[] = [
  { id: 1, symbol: "BTC", name: "Bitcoin", slug: "bitcoin", rank: 1, price: 81696.41, vol: 27172704242.8, mcap: 1642284698366.27, dom: 59.9972, ch1h: 0.0836, ch24h: -0.312, ch7d: -0.5665, ch30d: -5.1734, circ: 20102287, total: 20102287, max: 21000000, tags: ["mineable", "pow"] },
  { id: 1027, symbol: "ETH", name: "Ethereum", slug: "ethereum", rank: 2, price: 3012.55, vol: 14820193344.1, mcap: 363601234567.12, dom: 13.2814, ch1h: 0.1412, ch24h: 1.2071, ch7d: -2.4411, ch30d: -8.0215, circ: 120695000, total: 120695000, max: null, tags: ["pos", "smart-contracts"] },
  { id: 825, symbol: "USDT", name: "Tether USDt", slug: "tether", rank: 3, price: 1.00012, vol: 52113004211.5, mcap: 186412330019.4, dom: 6.8093, ch1h: 0.001, ch24h: 0.004, ch7d: -0.008, ch30d: 0.011, circ: 186390000000, total: 189120000000, max: null, tags: ["stablecoin"] },
  { id: 1839, symbol: "BNB", name: "BNB", slug: "bnb", rank: 4, price: 921.4, vol: 1720332114.9, mcap: 128211004112.4, dom: 4.6834, ch1h: -0.0712, ch24h: 0.6123, ch7d: 1.0214, ch30d: -3.4412, circ: 139150000, total: 139150000, max: 200000000, tags: ["bnb-chain"] },
  { id: 52, symbol: "XRP", name: "XRP", slug: "xrp", rank: 5, price: 2.0841, vol: 3120004112.3, mcap: 125501334213.9, dom: 4.5843, ch1h: 0.2201, ch24h: -1.0442, ch7d: -4.1201, ch30d: -10.211, circ: 60218000000, total: 99986000000, max: 100000000000, tags: ["payments"] },
  { id: 5426, symbol: "SOL", name: "Solana", slug: "solana", rank: 6, price: 141.73, vol: 4210993201.7, mcap: 78301442100.5, dom: 2.8602, ch1h: 0.3122, ch24h: 2.4104, ch7d: -3.9121, ch30d: -15.0021, circ: 552460000, total: 610330000, max: null, tags: ["pos", "smart-contracts"] },
  { id: 3408, symbol: "USDC", name: "USDC", slug: "usd-coin", rank: 7, price: 0.99978, vol: 9811230022.1, mcap: 76011223014.2, dom: 2.7765, ch1h: -0.002, ch24h: -0.006, ch7d: 0.003, ch30d: -0.004, circ: 76027900000, total: 76027900000, max: null, tags: ["stablecoin"] },
  { id: 74, symbol: "DOGE", name: "Dogecoin", slug: "dogecoin", rank: 9, price: 0.1621, vol: 1203300441.2, mcap: 24502299101.8, dom: 0.895, ch1h: 0.0521, ch24h: -2.1022, ch7d: -6.2211, ch30d: -18.4402, circ: 151150000000, total: 151150000000, max: null, tags: ["memes"] },
  { id: 2010, symbol: "ADA", name: "Cardano", slug: "cardano", rank: 10, price: 0.4812, vol: 611200331.2, mcap: 17611100332.1, dom: 0.6433, ch1h: 0.112, ch24h: -0.8811, ch7d: -5.0121, ch30d: -14.2201, circ: 36598000000, total: 45000000000, max: 45000000000, tags: ["pos"] },
  { id: 1975, symbol: "LINK", name: "Chainlink", slug: "chainlink", rank: 14, price: 14.02, vol: 512330221.8, mcap: 9502233101.2, dom: 0.3471, ch1h: 0.0412, ch24h: 0.9102, ch7d: -2.1022, ch30d: -11.2011, circ: 677100000, total: 1000000000, max: 1000000000, tags: ["oracles"], platform: { id: 1027, name: "Ethereum", symbol: "ETH", slug: "ethereum", token_address: "0x514910771af9ca656af840dff83e8264ecf986ca" } },
  { id: 4943, symbol: "DAI", name: "Dai", slug: "multi-collateral-dai", rank: 28, price: 0.99941, vol: 201330112.4, mcap: 4402211330.9, dom: 0.1608, ch1h: -0.003, ch24h: -0.021, ch7d: 0.012, ch30d: -0.009, circ: 4404810000, total: 4404810000, max: null, tags: ["stablecoin"], platform: { id: 1027, name: "Ethereum", symbol: "ETH", slug: "ethereum", token_address: "0x6b175474e89094c44da98b954eedeac495271d0f" } },
  { id: 24478, symbol: "PEPE", name: "Pepe", slug: "pepe", rank: 31, price: 0.00000822, vol: 611002331.9, mcap: 3458012334.1, dom: 0.1263, ch1h: -0.4412, ch24h: -4.1102, ch7d: -9.8812, ch30d: -22.1102, circ: 420690000000000, total: 420690000000000, max: 420690000000000, tags: ["memes"], platform: { id: 1027, name: "Ethereum", symbol: "ETH", slug: "ethereum", token_address: "0x6982508145454ce325ddbe47a25d4ec3d2311933" } },
];

const byId = new Map(ASSETS.map((a) => [a.id, a]));

function iso(offsetMs = 0) {
  return new Date(Date.now() - offsetMs).toISOString();
}

function status() {
  // Fixtures consume no CoinMarketCap credits.
  return { timestamp: iso(), error_code: "0", error_message: "", elapsed: 3, credit_count: 0, notice: FIXTURE_NOTICE };
}

function quoteOf(a: FixtureAsset) {
  return {
    id: a.id,
    name: a.name,
    symbol: a.symbol,
    slug: a.slug,
    cmc_rank: a.rank,
    num_market_pairs: 1000,
    circulating_supply: a.circ,
    total_supply: a.total,
    max_supply: a.max,
    infinite_supply: a.max === null,
    last_updated: iso(60_000),
    date_added: "2015-01-01T00:00:00.000Z",
    tags: a.tags.map((t) => ({ slug: t, name: t, category: "OTHERS" })),
    platform: a.platform ?? null,
    is_active: 1,
    is_fiat: 0,
    quote: [
      {
        id: 2781,
        symbol: "USD",
        price: a.price,
        volume_24h: a.vol,
        volume_change_24h: -4.2,
        percent_change_1h: a.ch1h,
        percent_change_24h: a.ch24h,
        percent_change_7d: a.ch7d,
        percent_change_30d: a.ch30d,
        market_cap: a.mcap,
        market_cap_dominance: a.dom,
        fully_diluted_market_cap: a.max ? a.price * a.max : a.mcap,
        last_updated: iso(60_000),
      },
    ],
  };
}

type Params = Record<string, string | number | boolean | undefined>;

const DERIV: Record<number, Array<[string, string, number, number, number, number]>> = {
  // [exchange name, slug, price, volume24h, openInterest, fundingRate]
  1: [
    ["Binance", "binance", 81702.1, 18211003210, 9812330112, 0.0001],
    ["Bybit", "bybit", 81699.4, 7120033211, 5422110331, 0.000085],
    ["OKX", "okx", 81705.9, 5110223311, 3120033210, 0.00011],
    ["Hyperliquid", "hyperliquid", 81690.2, 2210033211, 2410022331, 0.0000125],
  ],
  1027: [
    ["Binance", "binance", 3013.1, 9120033211, 6120033211, 0.000092],
    ["Bybit", "bybit", 3012.7, 4120033211, 2911002331, 0.00007],
    ["OKX", "okx", 3013.4, 2911003311, 1910022331, 0.000105],
  ],
  5426: [
    ["Binance", "binance", 141.79, 2110033211, 1211003311, 0.00012],
    ["Bybit", "bybit", 141.7, 910033211, 711003311, 0.0001],
    ["OKX", "okx", 141.81, 610022331, 411003311, 0.000135],
  ],
};

const LIQ: Record<number, [number, number, number]> = {
  // [total24h, long24h, short24h]
  1: [182_330_112, 121_004_331, 61_325_781],
  1027: [121_002_331, 80_110_221, 40_892_110],
  5426: [41_220_331, 30_110_221, 11_110_110],
};

const PEPE_ADDR = "0x6982508145454ce325ddbe47a25d4ec3d2311933";

export function fixtureResponse(endpoint: string, params: Params): { status: number; body: unknown } {
  switch (endpoint) {
    case "/v3/cryptocurrency/quotes/latest":
    case "/v3/cryptocurrency/listings/latest": {
      if (endpoint.includes("listings")) {
        const limit = Number(params.limit ?? 100);
        return { status: 200, body: { status: status(), data: [...ASSETS].sort((a, b) => a.rank - b.rank).slice(0, limit).map(quoteOf) } };
      }
      const ids = String(params.id ?? "")
        .split(",")
        .map((s) => Number(s.trim()))
        .filter(Number.isFinite);
      const found = ids.map((i) => byId.get(i)).filter((x): x is FixtureAsset => !!x);
      if (found.length === 0)
        return { status: 400, body: { status: { ...status(), error_code: 400, error_message: 'Invalid value for "id"' } } };
      return { status: 200, body: { status: status(), data: found.sort((a, b) => a.id - b.id).map(quoteOf) } };
    }
    case "/v1/cryptocurrency/map": {
      const syms = String(params.symbol ?? "")
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const rows = ASSETS.filter((a) => syms.length === 0 || syms.includes(a.symbol)).map((a) => ({
        id: a.id,
        rank: a.rank,
        name: a.name,
        symbol: a.symbol,
        slug: a.slug,
        is_active: 1,
        platform: a.platform ?? null,
      }));
      return { status: 200, body: { status: status(), data: rows } };
    }
    case "/v1/global-metrics/quotes/latest":
      return {
        status: 200,
        body: {
          status: status(),
          data: {
            btc_dominance: 59.9972,
            eth_dominance: 13.2814,
            btc_dominance_24h_percentage_change: -0.11,
            active_cryptocurrencies: 9921,
            total_cryptocurrencies: 31022,
            active_market_pairs: 102331,
            active_exchanges: 812,
            total_exchanges: 9201,
            last_updated: iso(120_000),
            quote: {
              USD: {
                total_market_cap: 2737251210433.1,
                total_volume_24h: 121330221002.4,
                total_volume_24h_reported: 1820003311021.1,
                altcoin_volume_24h: 94157516759.6,
                altcoin_volume_24h_reported: 1520003311021.1,
                altcoin_market_cap: 1094966512066.8,
                stablecoin_volume_24h: 68110223311.2,
                stablecoin_market_cap: 271330112004.1,
                derivatives_volume_24h: 1120033221004.9,
                defi_market_cap: 101220331004.2,
                total_market_cap_yesterday_percentage_change: 0.4021,
                total_volume_24h_yesterday_percentage_change: -6.2211,
                last_updated: iso(120_000),
              },
            },
          },
        },
      };
    case "/v3/fear-and-greed/latest":
      return { status: 200, body: { status: status(), data: { value: 52, value_classification: "Neutral", update_time: iso(120_000) } } };
    case "/v5/cryptocurrency/derivatives/market-pairs/list/latest": {
      const id = Number(params.crypto_id);
      const asset = byId.get(id);
      const rows = DERIV[id] ?? [];
      return {
        status: 200,
        body: {
          status: status(),
          data: {
            crypto_id: id,
            crypto_name: asset?.name ?? null,
            symbol: asset?.symbol ?? null,
            num_market_pairs: rows.length,
            market_pairs: rows.map(([name, slug, price, vol, oi, fr], i) => ({
              market_id: id * 100 + i,
              market_pair_symbol: `${asset?.symbol ?? "X"}USDT`,
              category: "perpetual",
              fee_type: "percentage",
              outlier_detected: false,
              exclusions: null,
              exchange: { exchange_id: 270 + i, exchange_name: name, exchange_slug: slug },
              market_pair_base: { crypto_id: id, symbol: asset?.symbol, currency_type: "cryptocurrency" },
              market_pair_quote: { crypto_id: 825, symbol: "USDT", currency_type: "cryptocurrency" },
              exchange_reported_quotes: [
                { convert_id: 2781, convert_symbol: "USD", price, open_interest: oi, index_price: price * 0.9999, index_basis: price * 0.0001, funding_rate: fr, last_updated: iso(90_000) },
              ],
              quotes: [{ convert_id: 2781, convert_symbol: "USD", price, volume_24h: vol, open_interest: oi, last_updated: iso(90_000) }],
            })),
          },
        },
      };
    }
    case "/v5/derivatives/liquidations/quotes/latest":
      return {
        status: 200,
        body: {
          status: status(),
          data: {
            quotes: [
              {
                crypto_id: 2781,
                symbol: "USD",
                total_liquidations_1h: 12_330_221,
                long_liquidations_1h: 8_110_221,
                short_liquidations_1h: 4_220_000,
                total_liquidations_4h: 61_220_331,
                long_liquidations_4h: 40_110_221,
                short_liquidations_4h: 21_110_110,
                total_liquidations_24h: 512_330_221,
                long_liquidations_24h: 331_002_211,
                short_liquidations_24h: 181_328_010,
                last_updated: iso(120_000),
              },
            ],
          },
        },
      };
    case "/v5/derivatives/liquidations/cryptocurrency/list/latest": {
      const ids = String(params.crypto_id ?? "")
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => LIQ[n]);
      return {
        status: 200,
        body: {
          status: status(),
          data: {
            cryptocurrencies: ids.map((id) => {
              const [t, l, s] = LIQ[id];
              const a = byId.get(id)!;
              return {
                crypto_id: id,
                name: a.name,
                symbol: a.symbol,
                slug: a.slug,
                cmc_rank: a.rank,
                quotes: [{ crypto_id: 2781, symbol: "USD", total_liquidations_24h: t, long_liquidations_24h: l, short_liquidations_24h: s, last_updated: iso(120_000) }],
              };
            }),
            total_size: ids.length,
            has_more: false,
          },
        },
      };
    }
    case "/v1/dex/search": {
      const q = String(params.q ?? "").toLowerCase();
      const hit = q.includes("pepe") || q === PEPE_ADDR;
      return {
        status: 200,
        body: {
          status: status(),
          data: {
            total: hit ? 1 : 0,
            tks: hit
              ? [{ pltId: 1, plt: "ethereum", n: "Pepe", s: "PEPE", addr: PEPE_ADDR, pu: "0.00000822", pc24h: -4.11, v24h: 61100233.1, liq: 41220331.4, mc: 3458012334.1, fdv: 3458012334.1, cid: 24478 }]
              : [],
          },
        },
      };
    }
    case "/v1/dex/token/pools": {
      const addr = String(params.address ?? "").toLowerCase();
      if (addr !== PEPE_ADDR) return { status: 200, body: { status: status(), data: [] } };
      const pools: Array<[string, string, string, string]> = [
        ["0xa43fe16908251ee70ef74718545e4fe6c5ccec9f", "Uniswap V2", "24120331.22", "21003311.4"],
        ["0x11950d141ecb863f01007add7d1a342041227b58", "Uniswap V3", "11220331.08", "33110022.1"],
        ["0xf239009a101b6b930a527deaab6961b6e7dec8a6", "Uniswap V3", "4120331.51", "5110223.9"],
        ["0x5b7e3e37a1aa6369386e5939053779abd3597508", "Sushiswap", "1759337.59", "1220331.2"],
      ];
      return {
        status: 200,
        body: {
          status: status(),
          data: pools.map(([a, exn, liq, v24], i) => ({
            addr: a,
            exn,
            exid: 1 + i,
            liqUsd: liq,
            v24,
            pubAt: "2023-04-14T00:00:00.000Z",
            t0: { addr: PEPE_ADDR, sym: "PEPE" },
            t1: { addr: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2", sym: "WETH" },
          })),
        },
      };
    }
    case "/v1/dex/token-liquidity/query": {
      const addr = String(params.address ?? "").toLowerCase();
      if (addr !== PEPE_ADDR) return { status: 200, body: { status: status(), data: [] } };
      const now = Date.now();
      const series = [43.9, 43.1, 42.6, 42.2, 41.9, 41.6, 41.22].map((m, i) => ({
        snapshotTime: Math.floor((now - (6 - i) * 86_400_000) / 1000),
        liquidityUsd: m * 1_000_000,
      }));
      return { status: 200, body: { status: status(), data: series } };
    }
    case "/v1/dex/security/detail": {
      const addr = String(params.address ?? "").toLowerCase();
      if (addr !== PEPE_ADDR) return { status: 200, body: { status: status(), data: [] } };
      return {
        status: 200,
        body: {
          status: status(),
          data: [
            {
              platformName: "ethereum",
              platformId: 1,
              tokenContractAddress: PEPE_ADDR,
              securityLevel: "LOW_RISK",
              categoryLevel: "SAFE_CATEGORY",
              extra: { buyTax: "0", sellTax: "0", isFlaggedByVendor: false, isVerified: true, isReported: false, source: "fixture" },
              securityItems: [
                { code: "honeypot", riskyLevel: "HIGH", isHit: false, des: "Token can be sold" },
                { code: "mintable", riskyLevel: "MEDIUM", isHit: false, des: "No mint function detected" },
                { code: "owner_change_balance", riskyLevel: "HIGH", isHit: false, des: "Owner cannot modify balances" },
                { code: "proxy", riskyLevel: "MEDIUM", isHit: false, des: "Not a proxy contract" },
              ],
              evmDisplay: { honeypotStatus: "PASS", unverifiedContractStatus: "PASS", mintableStatus: "PASS", rugPullStatus: "PASS", fakeTokenStatus: "PASS" },
              exist: true,
              tags: [],
            },
          ],
        },
      };
    }
    case "/v4/dex/pairs/quotes/latest":
      return { status: 200, body: { status: status(), data: [] } };
    case "/v1/key/info":
      return { status: 200, body: { status: status(), data: { plan: { name: "fixtures" }, usage: {} } } };
    default:
      return { status: 404, body: { status: { ...status(), error_code: 404, error_message: "No fixture for endpoint" } } };
  }
}

export const FIXTURE_ASSET_IDS = ASSETS.map((a) => a.id);
