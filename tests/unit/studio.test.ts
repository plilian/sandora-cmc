import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { agentManifests, executions, listingVersions, listings } from "@/lib/db/schema";
import { benchmarkDraft, createDraft, newVersion, publishDraft, testDraft, updateDraft, type DraftInput } from "@/lib/studio/service";
import { loadListings } from "@/lib/registry/listings";
import { createWorkflow } from "@/lib/orchestrator/workflows";
import type { Plan } from "@/lib/orchestrator/planner";
import { makeUser, waitForWorkflow } from "../support/helpers";

const draft: DraftInput = {
  type: "tool",
  name: "Drawdown Radar",
  description: "Screens assets for 24h and 7d drawdowns using CoinMarketCap quotes and flags threshold breaches.",
  category: "Automation",
  capabilities: ["automation.screen"],
  executionKind: "template",
  template: "metric_screener",
  templateConfig: { metrics: ["price", "percent_change_24h", "percent_change_7d"], rules: [{ metric: "percent_change_7d", op: "<", value: -3, label: "7d drawdown beyond 3%" }] },
  cmcTools: [],
  skills: ["cmc-api-crypto"],
  priceUsd: "0.03",
  payoutAddress: "",
  expectedLatencyMs: 800,
  timeoutMs: 10000,
  maxToolCalls: 3,
  supportedChains: [],
};

describe("Agent Studio", () => {
  it("creates, tests, benchmarks and publishes a tool that the orchestrator can then discover", async () => {
    const u = await makeUser("Creator");
    const { listingId } = await createDraft(u, draft);
    const test = (await testDraft(u, listingId, { query: "Screen BTC and SOL for drawdowns" })) as { status: string; validation: { counts: Record<string, number> } };
    expect(test.status).toBe("succeeded");
    expect(test.validation.counts.verified).toBeGreaterThan(0);

    const bench = await benchmarkDraft(u, listingId);
    expect(bench.status).toBe("passed");
    await publishDraft(u, listingId);

    const db = await getDb();
    const active = await loadListings(db, { activeOnly: true });
    expect(active.some((l) => l.listing.id === listingId)).toBe(true);

    const id = await createWorkflow(u, { query: "Screen ETH and SOL against a threshold on 7d change", preference: "lowest_cost", budgetUsd: "1" });
    const w = await waitForWorkflow(id);
    const plan = w.plan as Plan;
    expect(plan.steps.some((s) => s.listingId === listingId)).toBe(true);
  });

  it("blocks publication when mandatory benchmarks fail", async () => {
    const u = await makeUser("Creator 2");
    // Claims funding-rate capability but the screener template cannot produce funding claims.
    const { listingId } = await createDraft(u, { ...draft, name: "Fake Funding Tool", category: "Trading and Derivatives", capabilities: ["derivatives.funding"] });
    const bench = await benchmarkDraft(u, listingId);
    expect(bench.status).toBe("failed");
    await expect(publishDraft(u, listingId)).rejects.toThrow(/benchmark/i);
    const db = await getDb();
    const [l] = await db.select().from(listings).where(eq(listings.id, listingId));
    expect(l.status).toBe("draft");
  });

  it("requires benchmarks before publishing", async () => {
    const u = await makeUser("Creator 3");
    const { listingId } = await createDraft(u, { ...draft, name: "Unbenchmarked Tool" });
    await expect(publishDraft(u, listingId)).rejects.toThrow(/benchmark/i);
  });

  it("keeps historical versions immutable when a new version is created", async () => {
    const u = await makeUser("Creator 4");
    const { listingId, versionId } = await createDraft(u, { ...draft, name: "Versioned Tool" });
    await benchmarkDraft(u, listingId);
    await publishDraft(u, listingId);
    const db = await getDb();
    const [m1] = await db.select().from(agentManifests).where(eq(agentManifests.versionId, versionId));
    await expect(updateDraft(u, listingId, { ...draft, name: "Versioned Tool", priceUsd: "0.05" })).rejects.toThrow(/draft/i);
    const nv = await newVersion(u, listingId);
    await updateDraft(u, listingId, { ...draft, name: "Versioned Tool", priceUsd: "0.05" });
    const [m1After] = await db.select().from(agentManifests).where(eq(agentManifests.versionId, versionId));
    expect(m1After.contentHash).toBe(m1.contentHash);
    const [v2] = await db.select().from(listingVersions).where(eq(listingVersions.id, nv.versionId));
    expect(v2.priceAtomic).toBe(50_000n);
    expect(v2.version).toBe("0.2.0");
    const [l] = await db.select().from(listings).where(eq(listings.id, listingId));
    expect(l.currentVersionId).toBe(versionId); // still serving the published version
    // Execution evidence remains tied to the original version id.
    const ex = await db.select().from(executions).where(eq(executions.versionId, versionId));
    expect(ex.length).toBeGreaterThan(0);
  });

  it("prevents users from modifying another creator's listing", async () => {
    const owner = await makeUser("Owner");
    const other = await makeUser("Other");
    const { listingId } = await createDraft(owner, { ...draft, name: "Owned Tool" });
    await expect(updateDraft(other, listingId, draft)).rejects.toThrow(/not found/i);
    await expect(publishDraft(other, listingId)).rejects.toThrow(/not found/i);
    await expect(benchmarkDraft(other, listingId)).rejects.toThrow(/not found/i);
  });

  it("rejects external endpoints that target private networks", async () => {
    const u = await makeUser("Creator 5");
    await expect(
      createDraft(u, { ...draft, type: "agent", name: "Internal Agent", executionKind: "external", externalUrl: "https://169.254.169.254/latest", externalAuthType: "none", template: undefined }),
    ).rejects.toThrow(/private|reserved/i);
  });
});
