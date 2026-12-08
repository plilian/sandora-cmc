/**
 * Capability-specific benchmark suites. Each task is executed against the listing, and its claims are
 * validated against live (or clearly labelled fixture) CoinMarketCap reference data at run time — the expected
 * answers are never hardcoded.
 */

export interface BenchmarkTask {
  id: string;
  instruction: string;
  symbols?: string[];
  token?: { chain: string; contractAddress: string; symbol: string };
  holdings?: Array<{ symbol: string; quantity: string }>;
  params?: Record<string, unknown>;
  /** Metrics that must appear as verified/partially-verified claims (any scope). */
  requiredMetrics: string[];
  requireConclusion?: boolean;
}

export interface BenchmarkSuite {
  id: string;
  capabilityId: string;
  name: string;
  description: string;
  version: string;
  passThreshold: number;
  tasks: BenchmarkTask[];
}

const PEPE = { chain: "ethereum", contractAddress: "0x6982508145454ce325ddbe47a25d4ec3d2311933", symbol: "PEPE" };

export const BENCHMARK_SUITES: BenchmarkSuite[] = [
  {
    id: "bs_market_quote_v1",
    capabilityId: "market.quote",
    name: "Asset quote accuracy",
    description: "Reports price/volume/market cap that must match CMC quotes within tolerance.",
    version: "1",
    passThreshold: 1,
    tasks: [
      { id: "q1", instruction: "Report the current price and 24h volume of Bitcoin.", symbols: ["BTC"], requiredMetrics: ["price"] },
      { id: "q2", instruction: "Report market cap and 24h change for ETH and SOL.", symbols: ["ETH", "SOL"], requiredMetrics: ["market_cap"] },
    ],
  },
  {
    id: "bs_market_conditions_v1",
    capabilityId: "market.conditions",
    name: "Market-wide conditions",
    description: "Global market metrics must match CMC global metrics.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "m1", instruction: "Summarize current crypto market conditions.", symbols: ["BTC"], requiredMetrics: ["total_market_cap"], requireConclusion: true }],
  },
  {
    id: "bs_market_analysis_v1",
    capabilityId: "market.analysis",
    name: "Evidence-backed interpretation",
    description: "Interpretations must be backed by verified claims and pass policy checks.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "a1", instruction: "Analyze recent price and volume behaviour of ETH.", symbols: ["ETH"], requiredMetrics: ["percent_change_24h"], requireConclusion: true }],
  },
  {
    id: "bs_deriv_funding_v1",
    capabilityId: "derivatives.funding",
    name: "Funding-rate accuracy",
    description: "Per-exchange funding rates must match CMC derivatives market pairs.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "f1", instruction: "Compare BTC perpetual funding rates across exchanges.", symbols: ["BTC"], requiredMetrics: ["funding_rate"] }],
  },
  {
    id: "bs_deriv_oi_v1",
    capabilityId: "derivatives.open_interest",
    name: "Open-interest accuracy",
    description: "Open interest must match CMC derivatives market pairs.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "o1", instruction: "Report ETH perpetual open interest.", symbols: ["ETH"], requiredMetrics: ["total_open_interest"] }],
  },
  {
    id: "bs_deriv_liq_v1",
    capabilityId: "derivatives.liquidations",
    name: "Liquidation accuracy",
    description: "Liquidations must match CMC liquidation data.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "l1", instruction: "Report BTC liquidations over the last 24h.", symbols: ["BTC"], requiredMetrics: ["liquidations_24h"] }],
  },
  {
    id: "bs_dex_liquidity_v1",
    capabilityId: "dex.liquidity",
    name: "DEX liquidity accuracy",
    description: "Pool liquidity must match CMC DEX pool data.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "d1", instruction: "Assess the DEX liquidity of PEPE on Ethereum.", token: PEPE, requiredMetrics: ["liquidity_usd"] }],
  },
  {
    id: "bs_token_identity_v1",
    capabilityId: "token.identity",
    name: "Token identity",
    description: "Claims must reference the correct chain and contract.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "i1", instruction: "Identify the PEPE token on Ethereum and its liquidity.", token: PEPE, requiredMetrics: ["liquidity_usd"] }],
  },
  {
    id: "bs_token_security_v1",
    capabilityId: "token.security",
    name: "Security indicators",
    description: "Security indicators must match CMC DEX security data; output must not claim safety.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "s1", instruction: "Check security indicators for PEPE on Ethereum.", token: PEPE, requiredMetrics: ["security_level"], requireConclusion: true }],
  },
  {
    id: "bs_portfolio_valuation_v1",
    capabilityId: "portfolio.valuation",
    name: "Portfolio valuation",
    description: "Valuations are recomputed from holdings and CMC prices.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "p1", instruction: "Value my portfolio.", holdings: [{ symbol: "BTC", quantity: "0.5" }, { symbol: "ETH", quantity: "4" }], requiredMetrics: ["portfolio_value_usd"] }],
  },
  {
    id: "bs_portfolio_allocation_v1",
    capabilityId: "portfolio.allocation",
    name: "Allocation & concentration",
    description: "Weights and HHI are recomputed deterministically.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "p2", instruction: "Show my allocation and concentration.", holdings: [{ symbol: "BTC", quantity: "0.5" }, { symbol: "ETH", quantity: "4" }, { symbol: "SOL", quantity: "100" }], requiredMetrics: ["portfolio_weight_pct"] }],
  },
  {
    id: "bs_portfolio_risk_v1",
    capabilityId: "portfolio.risk_indicators",
    name: "Risk indicators",
    description: "Liquidity/volatility inputs must match CMC quotes.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "p3", instruction: "Assess liquidity and volatility indicators of my holdings.", holdings: [{ symbol: "ETH", quantity: "2" }, { symbol: "SOL", quantity: "50" }], requiredMetrics: ["volume_24h"] }],
  },
  {
    id: "bs_stablecoin_peg_v1",
    capabilityId: "stablecoin.peg",
    name: "Peg deviation accuracy",
    description: "Peg deviation is recomputed from CMC prices.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "st1", instruction: "Check USDT and USDC peg stability.", symbols: ["USDT", "USDC"], requiredMetrics: ["peg_deviation_pct"] }],
  },
  {
    id: "bs_stablecoin_stress_v1",
    capabilityId: "stablecoin.stress",
    name: "Stress scenarios",
    description: "Scenario outputs must be labelled as assumptions and base data must verify.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "st2", instruction: "Stress-test my USDC exposure.", symbols: ["USDC"], holdings: [{ symbol: "USDC", quantity: "10000" }], requiredMetrics: ["price"], requireConclusion: true }],
  },
  {
    id: "bs_screen_v1",
    capabilityId: "automation.screen",
    name: "Screening accuracy",
    description: "Screened metrics must match CMC quotes.",
    version: "1",
    passThreshold: 1,
    tasks: [{ id: "sc1", instruction: "Screen BTC and ETH on 24h change.", symbols: ["BTC", "ETH"], requiredMetrics: ["percent_change_24h"] }],
  },
];

/** Applied to every listing: schema validity, policy compliance, latency and at least one verifiable claim. */
export const GENERIC_SUITE: BenchmarkSuite = {
  id: "bs_generic_v1",
  capabilityId: "market.quote",
  name: "Generic contract & policy checks",
  description: "Output schema, policy compliance, latency and factual grounding.",
  version: "1",
  passThreshold: 1,
  tasks: [{ id: "g1", instruction: "Give a brief, evidence-backed update on Bitcoin.", symbols: ["BTC"], requiredMetrics: [] }],
};

export function suitesForCapabilities(capabilityIds: string[]): BenchmarkSuite[] {
  const suites = BENCHMARK_SUITES.filter((s) => capabilityIds.includes(s.capabilityId));
  return suites.length ? suites : [GENERIC_SUITE];
}
