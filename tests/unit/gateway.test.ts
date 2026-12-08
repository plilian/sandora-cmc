import { describe, expect, it } from "vitest";
import { CmcGateway, classify } from "@/lib/cmc/gateway";
import { fixtureResponse } from "@/lib/cmc/fixtures";

function proGateway(fetchImpl: typeof fetch) {
  const gw = new CmcGateway(fetchImpl);
  Object.defineProperty(gw, "mode", { value: "pro" });
  return gw;
}

function okBody(path: string, params: Record<string, string | number>) {
  return JSON.stringify(fixtureResponse(path, params).body);
}

describe("CoinMarketCap Data Gateway", () => {
  it("normalizes v3 quotes and attributes the source", async () => {
    const gw = new CmcGateway();
    const r = await gw.quotes([1027, 1]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.map((q) => q.symbol)).toEqual(["BTC", "ETH"]);
    expect(r.meta.attribution).toMatch(/CoinMarketCap/);
    expect(r.meta.fixture).toBe(true);
    expect(r.meta.notice).toMatch(/not live/i);
  });

  it("normalizes the CMC Fear & Greed index", async () => {
    let requested = "";
    const gw = proGateway(async (input) => {
      requested = new URL(String(input)).pathname;
      return new Response(JSON.stringify({ status: { timestamp: "2026-12-06T10:00:00.000Z", error_code: 0, credit_count: 1 }, data: { value: 40, value_classification: "Neutral", update_time: "2026-12-06T09:45:00.000Z" } }), { status: 200 });
    });
    const r = await gw.fearGreed();
    expect(requested).toBe("/v3/fear-and-greed/latest");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toEqual({ value: 40, classification: "Neutral", updateTime: "2026-12-06T09:45:00.000Z" });
    expect(r.meta.creditCount).toBe(1);
  });

  it("falls back through the documented DEX liquidity parameter forms on a 400 and remembers the one CMC accepts", async () => {
    const seen: string[] = [];
    const gw = proGateway(async (input) => {
      const url = new URL(String(input));
      seen.push(url.search);
      if (url.searchParams.get("interval") === "1d" && url.searchParams.has("platform"))
        return new Response(JSON.stringify({ status: { error_code: 400, error_message: "Parameter error", credit_count: 0 } }), { status: 400 });
      return new Response(JSON.stringify({ status: { error_code: 0, credit_count: 1 }, data: [{ snapshotTime: 1765065600, liquidityUsd: 1200000 }, { snapshotTime: 1765152000, liquidityUsd: "1300000" }] }), { status: 200 });
    });
    const r = await gw.dexLiquidity("ethereum", "0xABC");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(seen).toHaveLength(2);
    expect(seen[1]).toContain("interval=1h");
    expect(r.data.map((p) => p.liquidityUsd)).toEqual([1200000, 1300000]);
    expect(gw.dexLiquidityForm).toBe(1);
    await gw.dexLiquidity("ethereum", "0xdef");
    expect(seen).toHaveLength(3);
    expect(seen[2]).toContain("interval=1h");
  });

  it("stops calling the liquidity endpoint after every parameter form was rejected", async () => {
    let calls = 0;
    const gw = proGateway(async () => {
      calls++;
      return new Response(JSON.stringify({ status: { error_code: 400, error_message: "Parameter error", credit_count: 0 } }), { status: 400 });
    });
    const a = await gw.dexLiquidity("ethereum", "0xabc");
    expect(a.ok).toBe(false);
    const tried = calls;
    expect(tried).toBe(5);
    const b = await gw.dexLiquidity("ethereum", "0xdef");
    expect(b.ok).toBe(false);
    expect(calls).toBe(tried);
  });

  it("reads the Skills-reference liquidity history shape too", async () => {
    const gw = proGateway(async () => new Response(JSON.stringify({ status: { error_code: 0, credit_count: 1 }, data: { liquidity_history: [{ timestamp: "2026-12-06T00:00:00Z", liquidity: 5000 }] } }), { status: 200 }));
    const r = await gw.dexLiquidity("ethereum", "0xabc");
    expect(r.ok && r.data).toEqual([{ time: "2026-12-06T00:00:00.000Z", liquidityUsd: 5000 }]);
  });

  it("caches responses and de-duplicates concurrent identical requests", async () => {
    let calls = 0;
    const gw = proGateway(async (input) => {
      calls++;
      await new Promise((r) => setTimeout(r, 30));
      const url = new URL(String(input));
      return new Response(okBody(url.pathname, Object.fromEntries(url.searchParams)), { status: 200 });
    });
    const [a, b, c] = await Promise.all([gw.quotes([1, 1027]), gw.quotes([1027, 1]), gw.quotes([1, 1027])]);
    expect(calls).toBe(1);
    expect([a, b, c].filter((x) => x.meta.deduped)).toHaveLength(2);
    const d = await gw.quotes([1, 1027]);
    expect(calls).toBe(1);
    expect(d.meta.cacheHit).toBe(true);
    expect(d.meta.costAtomic).toBe(0n);
  });

  it("retries rate-limited requests with backoff and then succeeds", async () => {
    let calls = 0;
    const gw = proGateway(async (input) => {
      calls++;
      if (calls === 1) return new Response(JSON.stringify({ status: { error_code: 1008, error_message: "minute rate limit" } }), { status: 429, headers: { "retry-after": "0" } });
      const url = new URL(String(input));
      return new Response(okBody(url.pathname, Object.fromEntries(url.searchParams)), { status: 200 });
    });
    const r = await gw.global();
    expect(r.ok).toBe(true);
    expect(calls).toBe(2);
  });

  it("reports plan-restricted endpoints explicitly and updates the capability matrix", async () => {
    const gw = proGateway(async () => new Response(JSON.stringify({ status: { error_code: 1006, error_message: "Your API Key subscription plan doesn't support this endpoint." } }), { status: 403 }));
    const r = await gw.derivatives(1);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.kind).toBe("plan_restricted");
    expect(gw.capabilityMatrix().find((c) => c.endpointId === "derivativesPairs")?.status).toBe("restricted");
  });

  it("classifies CMC error codes", () => {
    expect(classify(401, { status: { error_code: 1001 } }, "cmc-pro", 1, null).errorKind).toBe("auth");
    expect(classify(429, { status: { error_code: 1009, error_message: "daily" } }, "cmc-pro", 1, null).errorKind).toBe("rate_limited");
    expect(classify(200, { status: { error_code: "0" }, data: [] }, "cmc-pro", 1, null).ok).toBe(true);
  });

  it("times out slow upstream calls", async () => {
    process.env.CMC_TIMEOUT_MS = "50";
    const { resetConfigForTests } = await import("@/lib/config");
    resetConfigForTests();
    const gw = proGateway((async (_i: unknown, init?: RequestInit) =>
      new Promise((_r, rej) => init?.signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))))) as typeof fetch);
    const r = await gw.global();
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe("timeout");
    delete process.env.CMC_TIMEOUT_MS;
    resetConfigForTests();
  });
});
