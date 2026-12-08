/** Capability taxonomy used for discovery, routing, permissions and benchmarks. */

export const CATEGORIES = [
  "Market Intelligence",
  "Trading and Derivatives",
  "Portfolio Analytics",
  "DEX and Liquidity",
  "Token Security",
  "Stablecoins",
  "Research",
  "Real World Assets",
  "Automation",
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface CapabilityDef {
  id: string;
  name: string;
  description: string;
  category: Category;
  /** Factual capabilities must produce verifiable claims; interpretive ones produce conclusions too. */
  factual: boolean;
  /** Keywords used by the rule-based intent parser. */
  keywords: string[];
}

export const CAPABILITIES: CapabilityDef[] = [
  { id: "market.quote", name: "Asset quotes", description: "Price, volume, market cap and % changes for specific assets.", category: "Market Intelligence", factual: true, keywords: ["price", "volume", "market cap", "quote", "trading at", "worth"] },
  { id: "market.conditions", name: "Market conditions", description: "Market-wide state: total market cap, dominance, breadth, liquidations.", category: "Market Intelligence", factual: true, keywords: ["market conditions", "market overview", "dominance", "total market", "sentiment", "market state", "current market"] },
  { id: "market.analysis", name: "Market interpretation", description: "Evidence-backed interpretation of price, volume and derivatives conditions.", category: "Market Intelligence", factual: false, keywords: ["analyze", "analysis", "trend", "momentum", "why", "explain"] },
  { id: "derivatives.funding", name: "Funding rates", description: "Perpetual funding rates by exchange.", category: "Trading and Derivatives", factual: true, keywords: ["funding", "funding rate", "perp", "perpetual"] },
  { id: "derivatives.open_interest", name: "Open interest", description: "Open interest across derivatives venues.", category: "Trading and Derivatives", factual: true, keywords: ["open interest", "oi", "leverage"] },
  { id: "derivatives.liquidations", name: "Liquidations", description: "Long/short liquidations by asset and market-wide.", category: "Trading and Derivatives", factual: true, keywords: ["liquidation", "liquidations", "derivatives exposure", "derivatives risk", "derivatives"] },
  { id: "dex.liquidity", name: "DEX liquidity", description: "Pool liquidity, concentration and trend for on-chain tokens.", category: "DEX and Liquidity", factual: true, keywords: ["liquidity", "pool", "pools", "dex", "slippage"] },
  { id: "token.identity", name: "Token identity", description: "Chain and contract identity resolution for tokens.", category: "Token Security", factual: true, keywords: ["contract", "address", "which token", "identity"] },
  { id: "token.security", name: "Token security indicators", description: "Available contract and trading risk indicators.", category: "Token Security", factual: true, keywords: ["security", "honeypot", "rug", "scam", "safe", "risk of token", "audit", "mintable"] },
  { id: "portfolio.valuation", name: "Portfolio valuation", description: "Value user-provided holdings at reference prices.", category: "Portfolio Analytics", factual: true, keywords: ["portfolio", "holdings", "my", "worth of my", "value of my"] },
  { id: "portfolio.allocation", name: "Allocation & concentration", description: "Weights, concentration (HHI) and market-cap distribution.", category: "Portfolio Analytics", factual: true, keywords: ["allocation", "concentration", "diversification", "weights", "diversified"] },
  { id: "portfolio.risk_indicators", name: "Portfolio risk indicators", description: "Liquidity and volatility indicators for holdings.", category: "Portfolio Analytics", factual: true, keywords: ["volatility", "liquidity-related", "liquidity risk", "risk indicators", "exposure"] },
  { id: "stablecoin.peg", name: "Stablecoin peg monitoring", description: "Deviation from target peg, liquidity and volume.", category: "Stablecoins", factual: true, keywords: ["peg", "depeg", "stablecoin", "usdt", "usdc", "dai"] },
  { id: "stablecoin.stress", name: "Stablecoin stress scenarios", description: "User-defined deviation scenarios applied to stablecoin exposure.", category: "Stablecoins", factual: false, keywords: ["stress", "scenario", "what if"] },
  { id: "research.synthesis", name: "Research synthesis", description: "Multi-source written research with cited evidence.", category: "Research", factual: false, keywords: ["research", "report", "due diligence", "deep dive"] },
  { id: "rwa.market", name: "Real-world asset markets", description: "Tokenized real-world asset market data.", category: "Real World Assets", factual: true, keywords: ["rwa", "real world asset", "tokenized treasury"] },
  { id: "automation.screen", name: "Screening & thresholds", description: "Deterministic screens and threshold checks over market data.", category: "Automation", factual: true, keywords: ["screen", "threshold", "alert", "above", "below", "filter"] },
];

export const CAPABILITY_IDS = CAPABILITIES.map((c) => c.id);

export function capabilityById(id: string) {
  return CAPABILITIES.find((c) => c.id === id);
}
