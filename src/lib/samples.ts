/** The sample questions on the home page and the dashboard. tests/unit/samples.test.ts runs each one and expects agents to answer it. */
export const DEMO_QUERY =
  "Analyze my portfolio containing BTC, ETH, and SOL. Evaluate concentration, current market conditions, derivatives exposure, and liquidity-related risks. Optimize the analysis for a maximum budget of $1.";

export const SAMPLE_QUESTIONS = [
  { id: "token", label: "Check a token", query: "Analyze the liquidity and security risks of 0x6982508145454Ce325dDbE47a25d4ec3d2311933 on Ethereum" },
  { id: "funding", label: "Compare funding rates", query: "Compare BTC and ETH perpetual funding rates and open interest across exchanges" },
  { id: "quote", label: "BTC price & volume", query: "What is the current Bitcoin price and 24-hour volume?" },
  { id: "portfolio", label: "Portfolio check", query: DEMO_QUERY },
  { id: "stablecoins", label: "Stablecoin pegs", query: "Are USDT, USDC and DAI holding their peg? Stress test -1%, -5% and -10% depegs." },
  { id: "claim", label: "Verify a claim", query: "Verify this claim: BTC is trading at $20,000" },
  { id: "market", label: "Market mood", query: "Is the crypto market in fear or greed today, and what is driving it?" },
] as const;
