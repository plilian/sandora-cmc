import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { agentManifests, executions, listingVersionCapabilities, listingVersions, listings, paymentIntents, toolCalls, wallets, workflowSteps } from "@/lib/db/schema";
import { approveWorkflow, createWorkflow } from "@/lib/orchestrator/workflows";
import { makeUser, waitForWorkflow } from "../support/helpers";
import type { Plan } from "@/lib/orchestrator/planner";
import type { WorkflowResult } from "@/lib/orchestrator/synthesis";
import { DEFAULT_INPUT_SCHEMA, DEFAULT_OUTPUT_SCHEMA, type Manifest } from "@/lib/agents/contract";

const base = { preference: "balanced" as const, budgetUsd: "1" };

describe("Master Orchestrator end-to-end (fixture data)", () => {
  it("answers a direct BTC query from CMC without marketplace agents or charges", async () => {
    const u = await makeUser();
    const id = await createWorkflow(u, { ...base, query: "What is the current Bitcoin price and 24-hour volume?" });
    const w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
    expect(w.status).toBe("completed");
    expect(w.mode).toBe("direct");
    const plan = w.plan as Plan;
    expect(plan.steps.some((s) => s.kind === "listing")).toBe(false);
    const result = w.result as WorkflowResult;
    expect(result.direct?.rows[0].symbol).toBe("BTC");
    expect(result.direct?.text).toMatch(/24h volume/);
    expect(result.dataSource).toBe("fixture");
    const db = await getDb();
    expect(await db.select().from(paymentIntents).where(eq(paymentIntents.workflowId, id))).toHaveLength(0);
  });

  it("runs a specialized paid tool (TokenGuard) and settles after validation", async () => {
    const u = await makeUser();
    const id = await createWorkflow(u, { ...base, query: "Analyze the liquidity and security risks of 0x6982508145454Ce325dDbE47a25d4ec3d2311933 on ethereum" });
    let w = await waitForWorkflow(id);
    if (w.status === "awaiting_approval") {
      await approveWorkflow(u, id, false);
      w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
    }
    expect(w.mode).toBe("single");
    expect(w.status).toBe("completed");
    const result = w.result as WorkflowResult;
    expect(result.sections[0].listingId).toBe("tokenguard");
    expect(result.sections[0].claims.some((c) => c.validation?.status === "verified")).toBe(true);
    const db = await getDb();
    const intents = await db.select().from(paymentIntents).where(eq(paymentIntents.workflowId, id));
    expect(intents.filter((i) => i.status === "settled")).toHaveLength(1);
    expect(intents[0].rail).toBe("simulated");
  });

  it("plans and executes the multi-agent portfolio workflow within a $1 budget", async () => {
    const u = await makeUser();
    const id = await createWorkflow(u, {
      ...base,
      query: "Analyze my portfolio containing BTC, ETH, and SOL. Evaluate concentration, current market conditions, derivatives exposure, and liquidity-related risks. Optimize the analysis for a maximum budget of $1.",
    });
    let w = await waitForWorkflow(id);
    expect(w.status).toBe("awaiting_approval");
    const plan = w.plan as Plan;
    const listingSteps = plan.steps.filter((s) => s.kind === "listing");
    expect(listingSteps.map((s) => s.listingId).sort()).toEqual(["fundingpilot", "marketdna", "portfolio-analyst"]);
    // Independent agent steps depend only on the shared snapshot, so they run in parallel.
    expect(listingSteps.every((s) => s.dependsOn.join() === "s1")).toBe(true);
    expect(BigInt(plan.estimate.totalAtomic)).toBeLessThanOrEqual(1_000_000n);
    expect(plan.rejected.find((r) => r.listingId === "tokenguard")).toBeUndefined(); // not even a candidate: no token capability requested

    await approveWorkflow(u, id, false);
    w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
    if (w.status !== "completed") {
      const st = await (await getDb()).select().from(workflowSteps).where(eq(workflowSteps.workflowId, id));
      console.log(JSON.stringify(st.map((s) => ({ k: s.key, st: s.status, e: s.error, a: (s.output as { attempts?: unknown })?.attempts })), null, 1).slice(0, 4000));
    }
    expect(w.status).toBe("completed");
    const result = w.result as WorkflowResult;
    expect(result.sections.filter((s) => s.status === "accepted")).toHaveLength(3);
    expect(result.assumptions.join(" ")).toMatch(/equal USD weights/);
    // MarketDNA reports the CMC Fear & Greed index as a claim that is checked against CoinMarketCap.
    const marketdna = result.sections.find((s) => s.listingId === "marketdna")!;
    const sentiment = marketdna.claims.find((c) => c.metric === "fear_greed_index");
    expect(sentiment?.validation?.status).toBe("verified");
    expect(marketdna.tables.some((t) => t.title === "Market sentiment")).toBe(true);

    // De-duplication: the shared quotes snapshot is reused by agents (cache hits recorded).
    const db = await getDb();
    const calls = await db.select().from(toolCalls).where(eq(toolCalls.workflowId, id));
    expect(calls.some((c) => c.cacheHit || c.deduped)).toBe(true);
    const settled = await db.select().from(paymentIntents).where(and(eq(paymentIntents.workflowId, id), eq(paymentIntents.status, "settled")));
    expect(settled.reduce((s, i) => s + i.amountAtomic, 0n)).toBe(470_000n);
    const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, u.id));
    expect(wallet.reservedAtomic).toBe(0n);
    expect(wallet.balanceAtomic).toBe(5_000_000n - 470_000n);
  });

  it("automatically rejects an over-budget plan before anything runs", async () => {
    const u = await makeUser();
    const id = await createWorkflow(u, {
      ...base,
      budgetUsd: "0.25",
      query: "Analyze my portfolio of BTC, ETH and SOL: concentration, market conditions and derivatives exposure",
    });
    const w = await waitForWorkflow(id);
    expect(w.status).toBe("rejected");
    expect(w.statusReason).toMatch(/budget/i);
    const db = await getDb();
    expect(await db.select().from(executions).where(eq(executions.workflowId, id))).toHaveLength(0);
  });

  it("detects a deliberately incorrect market claim", async () => {
    const u = await makeUser();
    const id = await createWorkflow(u, { ...base, query: "Verify this claim: BTC is trading at $20,000" });
    const w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
    const result = w.result as WorkflowResult;
    expect(result.claimChecks?.[0].validation.status).toBe("contradicted");
    expect(result.headline).toMatch(/contradicted/);
  });

  it("falls back to another listing when the selected agent fails, without charging for the failure", async () => {
    const u = await makeUser();
    const db = await getDb();
    // A cheap external agent that cannot be reached (private address → blocked by the egress guard).
    const manifest: Manifest = {
      schemaVersion: 1,
      name: "Broken Funding Bot",
      description: "Test agent that always fails because its endpoint is unreachable.",
      type: "agent",
      category: "Trading and Derivatives",
      capabilities: ["derivatives.funding", "derivatives.open_interest"],
      supportedChains: [],
      supportedAssets: "any",
      inputSchema: DEFAULT_INPUT_SCHEMA,
      outputSchema: DEFAULT_OUTPUT_SCHEMA,
      cmcTools: [],
      skills: [],
      permissions: ["cmc.read", "network.egress"],
      execution: { kind: "external", url: "https://10.0.0.5/agent", authType: "none", timeoutMs: 2000 },
      priceAtomic: "10000",
      expectedLatencyMs: 300,
      payoutAddress: null,
      limits: { timeoutMs: 3000, maxToolCalls: 0 },
    };
    await db.insert(listings).values({ id: "broken-bot", creatorId: u.id, name: manifest.name, description: manifest.description, type: "agent", category: manifest.category, status: "approved", currentVersionId: "lv_broken" });
    await db.insert(listingVersions).values({ id: "lv_broken", listingId: "broken-bot", version: "1.0.0", status: "approved", executionKind: "external", priceAtomic: 10_000n, expectedLatencyMs: 300 });
    await db.insert(agentManifests).values({ versionId: "lv_broken", manifest, inputSchema: {}, outputSchema: {}, contentHash: "x" });
    await db.insert(listingVersionCapabilities).values([{ versionId: "lv_broken", capabilityId: "derivatives.funding" }, { versionId: "lv_broken", capabilityId: "derivatives.open_interest" }]);

    const id = await createWorkflow(u, { ...base, preference: "lowest_cost", query: "Compare BTC funding rates across exchanges" });
    let w = await waitForWorkflow(id);
    const plan = w.plan as Plan;
    const step = plan.steps.find((s) => s.kind === "listing")!;
    expect(step.listingId).toBe("broken-bot");
    expect(step.selection?.alternatives.map((a) => a.listingId)).toContain("fundingpilot");
    if (w.status === "awaiting_approval") await approveWorkflow(u, id, false);
    w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
    if (w.status !== "completed") {
      const st = await db.select().from(workflowSteps).where(eq(workflowSteps.workflowId, id));
      console.log(w.statusReason, JSON.stringify(st.map((s) => ({ k: s.key, st: s.status, e: s.error, o: s.output })), null, 1).slice(0, 3000));
    }
    expect(w.status).toBe("completed");
    const result = w.result as WorkflowResult;
    expect(result.sections.find((s) => s.status === "accepted")?.listingId).toBe("fundingpilot");
    const intents = await db.select().from(paymentIntents).where(eq(paymentIntents.workflowId, id));
    expect(intents.find((i) => i.listingId === "broken-bot")?.status).toBe("voided");
    expect(intents.find((i) => i.listingId === "fundingpilot")?.status).toBe("settled");
    const steps = await db.select().from(workflowSteps).where(eq(workflowSteps.workflowId, id));
    expect(steps.find((s) => s.kind === "listing")?.status).toBe("succeeded");
    await db.update(listings).set({ status: "removed" }).where(eq(listings.id, "broken-bot"));
  });
});
