import { afterAll, describe, expect, it, vi } from "vitest";
import { resetConfigForTests } from "@/lib/config";
import { resetLlmBudgetForTests } from "@/lib/llm/adapter";
import { getDb } from "@/lib/db/client";
import { runBenchmarks } from "@/lib/validation/benchmarks";
import { latencyBudgetMs } from "@/lib/agents/contract";

/**
 * On the hosted demo MarketDNA was paused at start-up: every answer was right, but a slow model made its optional AI
 * summary push two tasks past the latency limit (8.7 s and 9.2 s against 7.5 s). The summary now has to fit inside the
 * agent's latency budget, so a model that never answers cannot fail an agent's benchmark on speed.
 */
describe("latency budget", () => {
  afterAll(() => {
    vi.unstubAllGlobals();
    delete process.env.LLM_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    resetConfigForTests();
  });

  it("keeps a first-party agent inside its latency limit when the summary model hangs", async () => {
    process.env.LLM_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-gemini-key";
    resetConfigForTests();
    resetLlmBudgetForTests();
    let summaryRequests = 0;
    vi.stubGlobal("fetch", (_input: RequestInfo | URL, init?: RequestInit) => {
      summaryRequests++;
      // The model never answers: only the caller's time limit ends the request.
      return new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    });

    const db = await getDb();
    const run = await runBenchmarks(db, "lv_marketdna_1_0_0", null);
    const tasks = run.taskResults;
    const latency = tasks.flatMap((t) => t.checks.filter((c) => c.id === "latency"));

    expect(summaryRequests).toBeGreaterThan(0); // the summary was attempted
    expect(latency.length).toBe(tasks.length);
    for (const c of latency) expect(c.passed, c.detail).toBe(true);
    expect(run.status).not.toBe("failed");
    expect(latencyBudgetMs(2_500)).toBe(7_500);
  }, 90_000);
});
