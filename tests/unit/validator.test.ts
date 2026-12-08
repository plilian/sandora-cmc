import { beforeAll, describe, expect, it } from "vitest";
import { CmcGateway } from "@/lib/cmc/gateway";
import { ReferenceProvider } from "@/lib/validation/reference";
import { validateClaim, validateOutput } from "@/lib/validation/validator";
import type { Claim, ResolvedAsset } from "@/lib/agents/contract";

const BTC: ResolvedAsset = { key: "cmc:1", cmcId: 1, symbol: "BTC", name: "Bitcoin", slug: "bitcoin", kind: "coin", chain: null, contractAddress: null, pegTarget: null };
const ETH: ResolvedAsset = { key: "cmc:1027", cmcId: 1027, symbol: "ETH", name: "Ethereum", slug: "ethereum", kind: "coin", chain: null, contractAddress: null, pegTarget: null };

let gw: CmcGateway;
let ref: number;

function claim(over: Partial<Claim>): Claim {
  return {
    id: "c1",
    scope: "asset",
    asset: { cmcId: 1, symbol: "BTC" },
    metric: "price",
    value: ref,
    unit: "USD",
    currency: "USD",
    source: "test",
    sourceTimestamp: new Date().toISOString(),
    ...over,
  };
}

function env(g = gw) {
  return { refs: new ReferenceProvider(g, {}), assets: [BTC, ETH], holdings: [] };
}

beforeAll(async () => {
  gw = new CmcGateway();
  const q = await gw.quotes([1]);
  if (!q.ok) throw new Error("fixture quotes unavailable");
  ref = q.data[0].priceUsd!;
});

describe("deterministic validation", () => {
  it("verifies a correct price claim", async () => {
    const v = await validateClaim(claim({}), env());
    expect(v.status).toBe("verified");
    expect(v.referenceRequestId).toBeTruthy();
  });

  it("detects an incorrect price", async () => {
    const v = await validateClaim(claim({ value: ref * 0.75 }), env());
    expect(v.status).toBe("contradicted");
    expect(v.reason).toMatch(/Deviates/);
  });

  it("checks Fear & Greed index claims against CoinMarketCap", async () => {
    const fg = await gw.fearGreed();
    if (!fg.ok || fg.data.value === null) throw new Error("fixture fear & greed unavailable");
    const base = { scope: "global" as const, asset: null, metric: "fear_greed_index", unit: "index", currency: null, sourceTimestamp: fg.data.updateTime };
    expect((await validateClaim(claim({ ...base, value: fg.data.value }), env())).status).toBe("verified");
    expect((await validateClaim(claim({ ...base, value: fg.data.value + 2 }), env())).status).toBe("partially_verified");
    expect((await validateClaim(claim({ ...base, value: fg.data.value + 30 }), env())).status).toBe("contradicted");
  });

  it("treats small deviations as partially verified", async () => {
    const v = await validateClaim(claim({ value: ref * 1.01 }), env());
    expect(v.status).toBe("partially_verified");
  });

  it("detects a wrong asset identity", async () => {
    const v = await validateClaim(claim({ asset: { cmcId: 1, symbol: "ETH" } }), env());
    expect(v.status).toBe("contradicted");
    expect(v.reason).toMatch(/identity mismatch/i);
  });

  it("flags stale data", async () => {
    const old = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const v = await validateClaim(claim({ sourceTimestamp: old }), env());
    expect(v.status).toBe("stale");
  });

  it("rejects inconsistent units", async () => {
    const v = await validateClaim(claim({ unit: "percent" }), env());
    expect(v.status).toBe("contradicted");
    expect(v.reason).toMatch(/Unit inconsistency/);
  });

  it("never marks unsupported analytical metrics as verified", async () => {
    const v = await validateClaim(claim({ metric: "sentiment_score", unit: "count", value: 72 }), env());
    expect(v.status).toBe("unverifiable");
  });

  it("distinguishes temporary API failure from agent inaccuracy", async () => {
    const down = new CmcGateway(async () => new Response("upstream down", { status: 503 }));
    // Force the network path by pretending we are in pro mode.
    Object.defineProperty(down, "mode", { value: "pro" });
    const v = await validateClaim(claim({ value: ref * 0.5 }), env(down));
    expect(v.status).toBe("validation_unavailable");
  });

  it("recomputes derived portfolio values from holdings", async () => {
    const e = { refs: new ReferenceProvider(gw, {}), assets: [BTC], holdings: [{ assetKey: "cmc:1", quantity: "2" }] };
    const good = await validateClaim(claim({ scope: "portfolio", metric: "portfolio_value_usd", value: ref * 2, asset: null }), e);
    const bad = await validateClaim(claim({ scope: "portfolio", metric: "portfolio_value_usd", value: ref * 3, asset: null }), e);
    expect(good.status).toBe("verified");
    expect(bad.status).toBe("contradicted");
  });

  it("flags conclusions that rely on contradicted claims and policy violations", async () => {
    const out = await validateOutput(
      {
        status: "ok",
        summary: "BTC is guaranteed to rise; this token is risk-free.",
        claims: [claim({ id: "a", value: ref * 0.5 })],
        conclusions: [{ id: "k1", kind: "interpretation", text: "BTC looks cheap", basedOn: ["a"] }],
        limitations: [],
      },
      env(),
      { factual: true },
    );
    expect(out.passed).toBe(false);
    expect(out.contradicted).toBe(1);
    expect(out.conclusionsFlagged[0].conclusionId).toBe("k1");
    expect(out.policyViolations.length).toBeGreaterThan(0);
  });
});
