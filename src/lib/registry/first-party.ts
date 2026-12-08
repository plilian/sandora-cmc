import { DEFAULT_INPUT_SCHEMA, DEFAULT_OUTPUT_SCHEMA, type Manifest } from "../agents/contract";

/** The five first-party listings. Prices are creator-set service fees in USDC atomic units. */

export const SYSTEM_USER_ID = "usr_sandora_system";

export interface FirstPartyListing {
  id: string;
  version: string;
  manifest: Manifest;
}

const limits = (timeoutMs: number, maxToolCalls: number) => ({ timeoutMs, maxToolCalls });

export const FIRST_PARTY: FirstPartyListing[] = [
  {
    id: "marketdna",
    version: "1.0.0",
    manifest: {
      schemaVersion: 1,
      name: "MarketDNA",
      description:
        "Market intelligence on any asset: price and volume changes, market cap and dominance, the CMC Fear & Greed index, perpetual open interest and funding, and liquidations — with evidence-backed interpretation that never presents correlation as cause.",
      type: "agent",
      category: "Market Intelligence",
      capabilities: ["market.conditions", "market.analysis", "market.quote", "derivatives.liquidations"],
      supportedChains: [],
      supportedAssets: "any",
      inputSchema: { ...DEFAULT_INPUT_SCHEMA, title: "Assets (optional) and a market question" },
      outputSchema: DEFAULT_OUTPUT_SCHEMA,
      cmcTools: ["cmc.quotes", "cmc.global", "cmc.fear_greed", "cmc.liquidations", "cmc.derivatives"],
      skills: ["cmc-api-crypto", "cmc-api-market", "cmc-api-derivatives"],
      permissions: ["cmc.read", "llm.inference"],
      execution: { kind: "builtin", handler: "marketdna" },
      priceAtomic: "150000",
      expectedLatencyMs: 2500,
      payoutAddress: null,
      limits: limits(20_000, 8),
    },
  },
  {
    id: "tokenguard",
    version: "1.0.0",
    manifest: {
      schemaVersion: 1,
      name: "TokenGuard",
      description:
        "Deterministic token check: chain and contract identity, DEX pools, liquidity concentration and trend, and the security indicators CoinMarketCap reports — with explicit limitations. Never declares a token safe.",
      type: "tool",
      category: "Token Security",
      capabilities: ["token.identity", "token.security", "dex.liquidity"],
      supportedChains: ["ethereum", "bsc", "base", "arbitrum", "polygon", "solana"],
      supportedAssets: "any",
      inputSchema: { ...DEFAULT_INPUT_SCHEMA, title: "Token contract address + chain, or token name" },
      outputSchema: DEFAULT_OUTPUT_SCHEMA,
      cmcTools: ["cmc.dex_search", "cmc.dex_pools", "cmc.dex_liquidity", "cmc.dex_security"],
      skills: ["cmc-api-dex"],
      permissions: ["cmc.read"],
      execution: { kind: "builtin", handler: "tokenguard" },
      priceAtomic: "100000",
      expectedLatencyMs: 1500,
      payoutAddress: null,
      limits: limits(15_000, 5),
    },
  },
  {
    id: "fundingpilot",
    version: "1.0.0",
    manifest: {
      schemaVersion: 1,
      name: "FundingPilot",
      description:
        "Deterministic perpetual-market comparison: funding rates, open interest, volume and price by exchange. Estimates holding cost only when you supply the funding interval — it never invents fees or intervals.",
      type: "tool",
      category: "Trading and Derivatives",
      capabilities: ["derivatives.funding", "derivatives.open_interest"],
      supportedChains: [],
      supportedAssets: "any",
      inputSchema: { ...DEFAULT_INPUT_SCHEMA, title: "Assets; optional fundingIntervalHours, positionSizeUsd, holdingHours" },
      outputSchema: DEFAULT_OUTPUT_SCHEMA,
      cmcTools: ["cmc.derivatives"],
      skills: ["cmc-api-derivatives"],
      permissions: ["cmc.read"],
      execution: { kind: "builtin", handler: "fundingpilot" },
      priceAtomic: "120000",
      expectedLatencyMs: 1500,
      payoutAddress: null,
      limits: limits(15_000, 6),
    },
  },
  {
    id: "portfolio-analyst",
    version: "1.0.0",
    manifest: {
      schemaVersion: 1,
      name: "Portfolio Analyst",
      description:
        "Analyzes your holdings: valuation, allocation, concentration (HHI), market-cap distribution, and liquidity and volatility indicators. Every calculation is deterministic; the model only explains the results.",
      type: "agent",
      category: "Portfolio Analytics",
      capabilities: ["portfolio.valuation", "portfolio.allocation", "portfolio.risk_indicators"],
      supportedChains: [],
      supportedAssets: "any",
      inputSchema: { ...DEFAULT_INPUT_SCHEMA, title: "Holdings (asset + quantity)" },
      outputSchema: DEFAULT_OUTPUT_SCHEMA,
      cmcTools: ["cmc.quotes"],
      skills: ["cmc-api-crypto"],
      permissions: ["cmc.read", "portfolio.holdings", "llm.inference"],
      execution: { kind: "builtin", handler: "portfolio_analyst" },
      priceAtomic: "200000",
      expectedLatencyMs: 1800,
      payoutAddress: null,
      limits: limits(15_000, 3),
    },
  },
  {
    id: "stableshield",
    version: "1.0.0",
    manifest: {
      schemaVersion: 1,
      name: "StableShield",
      description:
        "Deterministic stablecoin market-risk monitor: deviation from peg, volume, market-cap concentration, DEX liquidity where available, and your own stress scenarios. Market data does not prove reserves or solvency — and it says so.",
      type: "tool",
      category: "Stablecoins",
      capabilities: ["stablecoin.peg", "stablecoin.stress"],
      supportedChains: ["ethereum"],
      supportedAssets: "any",
      inputSchema: { ...DEFAULT_INPUT_SCHEMA, title: "Stablecoins; optional holdings, depegThresholdPct, scenariosPct" },
      outputSchema: DEFAULT_OUTPUT_SCHEMA,
      cmcTools: ["cmc.quotes", "cmc.global", "cmc.dex_pools"],
      skills: ["cmc-api-crypto", "cmc-api-market", "cmc-api-dex"],
      permissions: ["cmc.read", "portfolio.holdings"],
      execution: { kind: "builtin", handler: "stableshield" },
      priceAtomic: "80000",
      expectedLatencyMs: 1200,
      payoutAddress: null,
      limits: limits(15_000, 6),
    },
  },
];
