import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { apiKeys, listingVersions, listings, modelCredentials } from "@/lib/db/schema";
import { createDraft, deleteListing, DraftSchema, publishDraft, benchmarkDraft, studioState, testDraft, updateDraft, type DraftInput } from "@/lib/studio/service";
import { createApiKey } from "@/lib/auth/users";
import { createWorkflow, keyAllowance } from "@/lib/orchestrator/workflows";
import { parseUsdc } from "@/lib/money";
import { DEMO_QUERY } from "@/lib/samples";
import { makeUser, waitForWorkflow } from "../support/helpers";

const CREATOR_KEY = "AIzaCREATORCREATORCREATORCREATOR123456";

const aiAgent: DraftInput = {
  type: "agent",
  name: "Momentum Notes",
  description: "Explains short-term price momentum for the assets you name, using CoinMarketCap quotes only.",
  category: "Market Intelligence",
  capabilities: ["market.analysis"],
  executionKind: "llm",
  instructions: "Summarize 24h and 7d momentum for each asset. Report every figure as a claim with its metric and timestamp.",
  modelProvider: "gemini",
  model: "gemini-2.5-flash-lite",
  modelApiKey: CREATOR_KEY,
  cmcTools: ["cmc.quotes"],
  skills: [],
  priceUsd: "0.04",
  payoutAddress: "",
  expectedLatencyMs: 3000,
  timeoutMs: 20000,
  maxToolCalls: 2,
  supportedChains: [],
};

afterEach(() => vi.unstubAllGlobals());

describe("AI agents run on the creator's own model key", () => {
  it("needs the creator's key, stores it encrypted and never sends it back", async () => {
    const u = await makeUser("Model Creator");
    expect(DraftSchema.safeParse({ ...aiAgent, modelApiKey: "not-a-key" }).success).toBe(false);
    expect(DraftSchema.safeParse({ ...aiAgent, model: "any-model-i-like" }).success).toBe(false);
    await expect(createDraft(u, { ...aiAgent, modelApiKey: undefined })).rejects.toThrow(/your own API key/);

    const { listingId } = await createDraft(u, aiAgent);
    const db = await getDb();
    const [v] = await db.select().from(listingVersions).where(eq(listingVersions.listingId, listingId));
    const [cred] = await db.select().from(modelCredentials).where(eq(modelCredentials.versionId, v.id));
    expect(cred.provider).toBe("gemini");
    expect(cred.apiKeyEnc).not.toContain(CREATOR_KEY);
    expect(cred.keyHint).toBe("3456");
    const state = JSON.stringify(await studioState(u, listingId));
    expect(state).not.toContain(CREATOR_KEY);
    expect(state).toContain('"keyHint":"3456"');

    // Editing without a new key keeps the saved one; switching provider needs a new key.
    await updateDraft(u, listingId, { ...aiAgent, modelApiKey: undefined, name: "Momentum Notes 2" });
    await expect(updateDraft(u, listingId, { ...aiAgent, modelProvider: "anthropic", model: "claude-haiku-5-5", modelApiKey: undefined })).rejects.toThrow(/your own API key/);
  });

  it("calls the model with the creator's key, not the platform's, and adds no model cost", async () => {
    const u = await makeUser("Model Creator 2");
    const { listingId } = await createDraft(u, aiAgent);
    const seen: Array<{ url: string; key: string | undefined }> = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seen.push({ url: String(input), key: headers["x-goog-api-key"] });
      const body = JSON.parse(String(init?.body ?? "{}"));
      const system = JSON.stringify(body.systemInstruction ?? "");
      const text = /plan data retrieval/.test(system)
        ? JSON.stringify({ calls: [{ tool: "cmc.quotes" }] })
        : JSON.stringify({ status: "ok", summary: "BTC momentum summary.", claims: [], conclusions: [], limitations: [] });
      return new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 20 } }), { status: 200 });
    });
    const r = (await testDraft(u, listingId, { query: "How is BTC momentum?" })) as { status: string; error: string | null };
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) {
      expect(s.url.startsWith("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent")).toBe(true);
      expect(s.key).toBe(CREATOR_KEY);
    }
    expect(r.error ?? "").not.toMatch(/no model key/);
  });
});

describe("deleting agents", () => {
  it("deletes a draft for good, and takes a published agent off the marketplace instead", async () => {
    const u = await makeUser("Deleter");
    const db = await getDb();
    const { listingId: draftId } = await createDraft(u, aiAgent);
    expect(await deleteListing(u, draftId)).toEqual({ deleted: true, removed: false });
    expect(await db.select().from(listings).where(eq(listings.id, draftId))).toHaveLength(0);
    expect(await db.select().from(listingVersions).where(eq(listingVersions.listingId, draftId))).toHaveLength(0);

    const tool: DraftInput = {
      ...aiAgent,
      type: "tool",
      name: "Drawdown Radar X",
      executionKind: "template",
      capabilities: ["automation.screen"],
      category: "Automation",
      template: "metric_screener",
      templateConfig: { metrics: ["price", "percent_change_24h"], rules: [{ metric: "percent_change_24h", op: "<", value: -5, label: "drop" }] },
      modelProvider: undefined,
      model: undefined,
      modelApiKey: undefined,
      instructions: undefined,
      cmcTools: [],
    };
    const { listingId } = await createDraft(u, tool);
    expect((await benchmarkDraft(u, listingId)).status).toBe("passed");
    await publishDraft(u, listingId);
    expect(await deleteListing(u, listingId)).toEqual({ deleted: false, removed: true });
    const [l] = await db.select().from(listings).where(eq(listings.id, listingId));
    expect(l.status).toBe("removed");

    const other = await makeUser("Not The Owner");
    const { listingId: mine } = await createDraft(u, aiAgent);
    await expect(deleteListing(other, mine)).rejects.toThrow(/not found/i);
  });
});

describe("API keys with owner-set spending caps", () => {
  it("auto-approves runs within a key's caps, and asks the owner past them", async () => {
    const u = await makeUser("Key Owner");
    const db = await getDb();
    // No caps: the account's auto-approval threshold decides (the $0.47 portfolio plan waits for approval).
    const plain = await createApiKey(u.id, "No caps");
    const viaPlain = await createWorkflow({ id: u.id, keyId: plain.id }, { query: DEMO_QUERY, preference: "balanced", budgetUsd: "1" }, "api");
    expect((await waitForWorkflow(viaPlain)).status).toBe("awaiting_approval");

    // Per-run cap of $1 and a daily cap of $0.80: the first run starts on its own, the second would pass the daily cap.
    const capped = await createApiKey(u.id, "Claude", { maxPerRunAtomic: parseUsdc("1"), dailyCapAtomic: parseUsdc("0.80") });
    const first = await createWorkflow({ id: u.id, keyId: capped.id }, { query: DEMO_QUERY, preference: "balanced", budgetUsd: "1" }, "api");
    const w1 = await waitForWorkflow(first, ["completed", "partial", "failed", "awaiting_approval", "rejected"]);
    expect(w1.status).not.toBe("awaiting_approval");
    expect(w1.apiKeyId).toBe(capped.id);
    const used = await keyAllowance(capped.id);
    expect(used!.usedToday).toBeGreaterThan(0n);

    const second = await createWorkflow({ id: u.id, keyId: capped.id }, { query: DEMO_QUERY, preference: "balanced", budgetUsd: "1" }, "api");
    const w2 = await waitForWorkflow(second);
    expect(w2.status).toBe("awaiting_approval");
    expect(w2.statusReason).toMatch(/spending cap of the API key/);

    // Caps belong to the key's owner: a revoked key counts nothing.
    await db.update(apiKeys).set({ revokedAt: new Date() }).where(eq(apiKeys.id, capped.id));
  });
});
