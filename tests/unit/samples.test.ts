import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { approveWorkflow, createWorkflow } from "@/lib/orchestrator/workflows";
import { ruleBasedIntent } from "@/lib/orchestrator/intent";
import { resetConfigForTests } from "@/lib/config";
import { resetLlmBudgetForTests } from "@/lib/llm/adapter";
import { SAMPLE_QUESTIONS } from "@/lib/samples";
import { makeUser, waitForWorkflow } from "../support/helpers";

async function run(query: string, name: string) {
  const u = await makeUser(name);
  const id = await createWorkflow(u, { query, preference: "balanced", budgetUsd: "1" });
  let w = await waitForWorkflow(id);
  if (w.status === "awaiting_approval") {
    await approveWorkflow(u, id, false);
    w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
  }
  const plan = w.plan as { uncovered?: string[] };
  return { status: w.status, uncovered: plan.uncovered ?? [], reason: w.statusReason, planner: w.planner };
}

describe("home-page sample questions", () => {
  for (const sample of SAMPLE_QUESTIONS) {
    it(`"${sample.label}" is answered, with nothing reported unavailable (rule-based)`, async () => {
      const r = await run(sample.query, `Sample ${sample.id}`);
      expect({ status: r.status, uncovered: r.uncovered, reason: r.reason }).toEqual({ status: "completed", uncovered: [], reason: null });
    });
  }
});

describe("home-page sample questions with an AI model that adds extras nobody serves", () => {
  const env = { ...process.env };
  beforeAll(() => {
    Object.assign(process.env, { LLM_PROVIDER: "gemini", GEMINI_API_KEY: "test-gemini-key", LLM_RATE_LIMIT_PER_MINUTE: "1000" });
    resetConfigForTests();
    resetLlmBudgetForTests();
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const system = JSON.stringify(body.systemInstruction ?? "");
      const text = (t: string) =>
        new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: t }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 } }), { status: 200 });
      if (/intent extractor/.test(system)) {
        const q = JSON.parse(body.contents[0].parts[0].text).query as string;
        const i = ruleBasedIntent(q);
        return text(JSON.stringify({ ...i, requiredCapabilities: [...i.requiredCapabilities, "research.synthesis", "rwa.market"] }));
      }
      return text("{}"); // summaries: invalid, so the deterministic ones are used
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    process.env = env;
    resetConfigForTests();
  });
  for (const sample of SAMPLE_QUESTIONS) {
    it(`"${sample.label}" still has agents for everything`, async () => {
      const r = await run(sample.query, `AI sample ${sample.id}`);
      expect(r.planner).toContain("gemini");
      expect({ status: r.status, uncovered: r.uncovered }).toEqual({ status: "completed", uncovered: [] });
    });
  }
  it("still reports what the user asked for when no agent offers it", async () => {
    const r = await run("Write a research report on tokenized treasuries (RWA) and their yields", "AI sample rwa");
    expect(r.uncovered.length).toBeGreaterThan(0);
  });
});
