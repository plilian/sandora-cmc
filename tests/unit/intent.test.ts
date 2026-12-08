import { describe, expect, it } from "vitest";
import { ruleBasedIntent } from "@/lib/orchestrator/intent";

describe("rule-based intent extraction", () => {
  it("treats a simple price question as a direct CMC query (no marketplace agents)", () => {
    const i = ruleBasedIntent("What is the current Bitcoin price and 24-hour volume?");
    expect(i.kind).toBe("direct_quote");
    expect(i.requiredCapabilities).toEqual([]);
    expect(i.assets.map((a) => a.symbol)).toContain("BTC");
    expect(i.metrics).toEqual(expect.arrayContaining(["price", "volume_24h"]));
  });

  it("decomposes the hackathon portfolio query into complementary capabilities", () => {
    const i = ruleBasedIntent(
      "Analyze my portfolio containing BTC, ETH, and SOL. Evaluate concentration, current market conditions, derivatives exposure, and liquidity-related risks. Optimize the analysis for a maximum budget of $1.",
    );
    expect(i.kind).toBe("multi");
    expect(i.assets.map((a) => a.symbol).sort()).toEqual(["BTC", "ETH", "SOL"]);
    expect(i.requiredCapabilities).toEqual(expect.arrayContaining(["portfolio.valuation", "portfolio.allocation", "portfolio.risk_indicators", "market.conditions", "derivatives.funding"]));
    // Native coins: DEX token security is not applicable and must not be requested.
    expect(i.requiredCapabilities).not.toContain("token.security");
    expect(i.missingInputs.join(" ")).toMatch(/Quantities/);
  });

  it("extracts quantities", () => {
    const i = ruleBasedIntent("Value my holdings: 0.5 BTC, 4 ETH and 120 sol");
    const q = Object.fromEntries(i.assets.map((a) => [a.symbol, a.quantity]));
    expect(q).toMatchObject({ BTC: "0.5", ETH: "4", SOL: "120" });
  });

  it("detects a token contract for security analysis", () => {
    const i = ruleBasedIntent("Analyze the liquidity and security risks of 0x6982508145454Ce325dDbE47a25d4ec3d2311933 on ethereum");
    expect(i.requiredCapabilities).toEqual(expect.arrayContaining(["token.security", "dex.liquidity"]));
    expect(i.assets[0].contractAddress).toBe("0x6982508145454ce325ddbe47a25d4ec3d2311933");
    expect(i.assets[0].chain).toBe("ethereum");
  });

  it("extracts claims to verify", () => {
    const i = ruleBasedIntent("Verify this claim: BTC is trading at $20,000 right now");
    expect(i.kind).toBe("claim_check");
    expect(i.claimsToCheck[0]).toMatchObject({ symbol: "BTC", metric: "price", value: 20000 });
  });

  it("flags out-of-scope requests", () => {
    expect(ruleBasedIntent("Write me a poem about the ocean").kind).toBe("unsupported");
  });
});
