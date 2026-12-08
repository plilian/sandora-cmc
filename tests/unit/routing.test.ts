import { describe, expect, it } from "vitest";
import { hardConstraints, rankCandidates, selectCover, UNKNOWN_QUALITY, type RoutingContext } from "@/lib/routing/router";
import { computeReputationScore, wilsonLowerBound } from "@/lib/validation/reputation";
import { isBlockedIp, checkUrl } from "@/lib/security/ssrf";
import type { ListingRecord } from "@/lib/registry/listings";
import { FIRST_PARTY } from "@/lib/registry/first-party";

function rec(id: string, over: Partial<{ price: bigint; caps: string[]; status: string; rep: ListingRecord["reputation"]; kind: string }> = {}): ListingRecord {
  const fp = FIRST_PARTY.find((f) => f.id === id) ?? FIRST_PARTY[0];
  const manifest = { ...fp.manifest, capabilities: over.caps ?? fp.manifest.capabilities };
  return {
    listing: { id, creatorId: "c", name: id, description: "", type: manifest.type, category: manifest.category, status: (over.status ?? "approved") as never, firstParty: true, currentVersionId: `v_${id}`, statusReason: null, createdAt: new Date(), updatedAt: new Date() },
    version: { id: `v_${id}`, listingId: id, version: "1.0.0", status: "approved", executionKind: "builtin", priceAtomic: over.price ?? BigInt(fp.manifest.priceAtomic), expectedLatencyMs: fp.manifest.expectedLatencyMs, payoutAddress: null, changelog: null, createdAt: new Date(), submittedAt: null, publishedAt: null, rejectionReason: null },
    manifest,
    capabilities: manifest.capabilities,
    creatorName: "Sandora",
    external: null,
    reputation: over.rep ?? null,
    latestBenchmark: null,
  };
}

const ctx = (over: Partial<RoutingContext> = {}): RoutingContext => ({
  required: ["derivatives.funding"],
  assets: [{ key: "cmc:1", cmcId: 1, symbol: "BTC", name: "Bitcoin", slug: "bitcoin", kind: "coin", chain: null, contractAddress: null }],
  hasHoldings: false,
  preference: "balanced",
  maxPerTaskAtomic: 1_000_000n,
  budgetAtomic: 1_000_000n,
  llmAvailable: false,
  capabilityMatrix: [],
  ...over,
});

describe("routing & optimization", () => {
  it("eliminates candidates the budget cannot afford", () => {
    const r = rankCandidates([rec("fundingpilot")], ctx({ budgetAtomic: 50_000n }));
    expect(r.eligible).toHaveLength(0);
    expect(r.rejected[0].reasons.join()).toMatch(/budget/);
  });

  it("never treats new agents as perfectly reliable", () => {
    const r = rankCandidates([rec("fundingpilot")], ctx());
    expect(r.eligible[0].scores.quality).toBe(UNKNOWN_QUALITY);
    expect(computeReputationScore({ executions: 0, succeeded: 0, verifiedClaims: 0, partialClaims: 0, verifiableClaims: 0, contradictedClaims: 0, completenessAvg: null, latencies: [], expectedLatencyMs: 1000, policyViolations: 0, benchmarkAccuracy: 1, benchmarkTasks: 2 }).score).toBeLessThan(0.7);
    expect(wilsonLowerBound(1, 1)).toBeLessThan(0.3);
  });

  it("prefers a proven agent over an equally priced unproven one", () => {
    const proven = rec("fundingpilot", { rep: { score: 0.9, confidence: 0.8, sampleSize: 40, successRate: 1, validationPassRate: 0.98, benchmarkAccuracy: 1, p50LatencyMs: 900 } });
    const fresh = { ...rec("fundingpilot"), listing: { ...rec("fundingpilot").listing, id: "fresh" }, version: { ...rec("fundingpilot").version, id: "v_fresh" } };
    const r = rankCandidates([fresh, proven], ctx());
    expect(r.eligible[0].listingId).toBe("fundingpilot");
  });

  it("does not route native coins to DEX token-security tools", () => {
    expect(hardConstraints(rec("tokenguard"), ctx({ required: ["token.security"] })).join()).toMatch(/native coins/);
  });

  it("rejects listings whose CMC endpoints are restricted on the current plan", () => {
    const reasons = hardConstraints(rec("fundingpilot"), ctx({ capabilityMatrix: [{ endpointId: "derivativesPairs", path: "/v5/cryptocurrency/derivatives/market-pairs/list/latest", status: "restricted", provider: "cmc-pro", lastStatusCode: 403, lastError: "plan", lastCheckedAt: null, calls: 1, cacheHits: 0, credits: 0 }] }));
    expect(reasons.join()).toMatch(/unavailable under the current access plan/);
  });

  it("covers all capabilities with the minimum set of agents", () => {
    const required = ["portfolio.valuation", "portfolio.allocation", "market.conditions", "derivatives.funding"];
    const r = rankCandidates([rec("portfolio-analyst"), rec("marketdna"), rec("fundingpilot"), rec("stableshield")], ctx({ required }));
    const cover = selectCover(r.eligible, required, 1_000_000n);
    expect(cover.uncovered).toEqual([]);
    expect(cover.selections.map((s) => s.candidate.listingId).sort()).toEqual(["fundingpilot", "marketdna", "portfolio-analyst"]);
  });
});

describe("egress guard (SSRF)", () => {
  it("blocks private, loopback, link-local and metadata addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.5.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) expect(isBlockedIp(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) expect(isBlockedIp(ip)).toBe(false);
  });

  it("requires HTTPS, default port and no credentials", () => {
    expect(() => checkUrl("http://example.com/a", { allowedDevOrigins: [] })).toThrow(/HTTPS/);
    expect(() => checkUrl("https://user:pw@example.com/a", { allowedDevOrigins: [] })).toThrow(/Credentials/);
    expect(() => checkUrl("https://example.com:8443/a", { allowedDevOrigins: [] })).toThrow(/port/);
    expect(() => checkUrl("https://localhost/a", { allowedDevOrigins: [] })).toThrow();
    expect(checkUrl("http://localhost:4010/agent", { allowedDevOrigins: ["http://localhost:4010"] }).hostname).toBe("localhost");
  });
});
