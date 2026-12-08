import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { resetConfigForTests, config, GEMINI_FREE_CHAIN } from "@/lib/config";
import { resetLlmBudgetForTests, structuredCompletion, toGeminiSchema, llmLabel, llmRoutes } from "@/lib/llm/adapter";
import { extractIntent, ruleBasedIntent, TaskIntentSchema } from "@/lib/orchestrator/intent";
import { approveWorkflow, createWorkflow } from "@/lib/orchestrator/workflows";
import type { WorkflowResult } from "@/lib/orchestrator/synthesis";
import { sameStatement } from "@/lib/agents/runtime";
import { makeUser, waitForWorkflow } from "../support/helpers";

/**
 * Google Gemini provider and the model router, tested against mocked provider endpoints (the build sandbox cannot reach
 * Google). `npm run llm:check` makes the same calls against the real API with your key.
 */

const QUERY = "Compare BTC and ETH perpetual funding rates and open interest across exchanges";
type Call = { url: string; model: string; headers: Record<string, string>; body: Record<string, unknown> };
let calls: Call[] = [];
let responder: (call: Call) => Response;

function ok(json: unknown) {
  return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
}
function geminiText(text: string) {
  return ok({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 150 } });
}
const validIntent = () => geminiText(JSON.stringify(ruleBasedIntent(QUERY)));
const rateLimited = () =>
  new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "30s" }] } }), { status: 429 });
const overloaded = () => new Response(JSON.stringify({ error: { code: 503, message: "This model is currently experiencing high demand.", status: "UNAVAILABLE" } }), { status: 503 });
const notFound = () => new Response(JSON.stringify({ error: { code: 404, message: "models/x is not found", status: "NOT_FOUND" } }), { status: 404 });

function setEnv(vars: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetConfigForTests();
}

beforeEach(() => {
  setEnv({ LLM_PROVIDER: "gemini", GEMINI_API_KEY: "test-gemini-key", LLM_MODEL: undefined, LLM_RATE_LIMIT_PER_MINUTE: undefined, LLM_FALLBACK_MODELS: undefined, ANTHROPIC_API_KEY: undefined });
  resetLlmBudgetForTests();
  calls = [];
  responder = validIntent;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? "{}"));
    const model = /models\/([^:]+):generateContent/.exec(url)?.[1] ?? String(body.model ?? "");
    const call = { url, model: decodeURIComponent(model), headers: (init?.headers ?? {}) as Record<string, string>, body };
    calls.push(call);
    return responder(call);
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
  setEnv({ LLM_PROVIDER: "none", GEMINI_API_KEY: undefined, ANTHROPIC_API_KEY: undefined, LLM_FALLBACK_MODELS: undefined, LLM_RATE_LIMIT_PER_MINUTE: undefined });
});

describe("Gemini provider", () => {
  it("defaults to a chain of free-tier models with zero cost and a per-model call cap", () => {
    const c = config().llm;
    expect(c.provider).toBe("gemini");
    expect(c.model).toBe(GEMINI_FREE_CHAIN[0]);
    expect(llmRoutes().map((r) => r.model)).toEqual(GEMINI_FREE_CHAIN);
    expect(c.inputCostPerMTokAtomic).toBe(0n);
    expect(c.rateLimitPerMinute).toBe(8);
    expect(llmLabel()).toBe(`gemini:${GEMINI_FREE_CHAIN[0]} (+${GEMINI_FREE_CHAIN.length - 1} fallback models)`);
  });

  it("reduces Zod JSON Schemas to the keywords Gemini supports", () => {
    const s = JSON.stringify(toGeminiSchema(z.toJSONSchema(TaskIntentSchema, { target: "draft-7" })));
    expect(s).not.toContain("$schema");
    expect(s).not.toContain("maxLength");
    expect(s).not.toContain("exclusiveMinimum");
    expect(s).toContain('"type":["string","null"]');
    expect(s).toContain('"required"');
  });

  it("extracts intent through generateContent with a native JSON schema", async () => {
    const r = await extractIntent(QUERY);
    expect(r.fallbackReason).toBeUndefined();
    expect(r.planner).toBe(`gemini:${GEMINI_FREE_CHAIN[0]}`);
    expect(r.intent.requiredCapabilities.length).toBeGreaterThan(0);
    expect(r.usage?.costAtomic).toBe(0n);
    const [call] = calls;
    expect(call.url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_FREE_CHAIN[0]}:generateContent`);
    expect(call.headers["x-goog-api-key"]).toBe("test-gemini-key");
    const gen = call.body.generationConfig as Record<string, unknown>;
    expect(gen.responseMimeType).toBe("application/json");
    expect(gen.responseJsonSchema).toBeTruthy();
    expect(JSON.stringify(call.body.systemInstruction)).toContain("intent extractor");
  });

  it("keeps DEX token checks out of a portfolio of native coins, as the rule-based parser does", async () => {
    const PQ = "Analyze my portfolio containing BTC, ETH, and SOL. Evaluate concentration and liquidity-related risks.";
    const base = ruleBasedIntent(PQ);
    responder = () => geminiText(JSON.stringify({ ...base, requiredCapabilities: [...base.requiredCapabilities, "dex.liquidity", "token.security"] }));
    const r = await extractIntent(PQ);
    expect(r.usage?.provider).toBe("gemini");
    expect(r.intent.requiredCapabilities).not.toContain("dex.liquidity");
    expect(r.intent.requiredCapabilities).not.toContain("token.security");
    expect(r.intent.requiredCapabilities).toContain("portfolio.risk_indicators");
  });

  it("turns off thinking for Gemini 2.5 Flash models", async () => {
    setEnv({ LLM_MODEL: "gemini-2.5-flash", LLM_FALLBACK_MODELS: "none" });
    await extractIntent(QUERY);
    expect((calls[0].body.generationConfig as Record<string, unknown>).thinkingConfig).toEqual({ thinkingBudget: 0 });
  });

  it("retries in JSON mode with the schema in the prompt when the API rejects the schema", async () => {
    responder = (c) =>
      (c.body.generationConfig as Record<string, unknown>).responseJsonSchema
        ? new Response(JSON.stringify({ error: { code: 400, message: "Invalid JSON payload", status: "INVALID_ARGUMENT" } }), { status: 400 })
        : geminiText("```json\n" + JSON.stringify({ ok: true }) + "\n```");
    const schema = z.object({ ok: z.boolean() });
    const first = await structuredCompletion({ system: "s", messages: [{ role: "user", content: "x" }], schema, schemaName: "t" });
    expect(first.data.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1].body.systemInstruction)).toContain("JSON Schema");
    // Later calls to this model go straight to the mode that worked.
    await structuredCompletion({ system: "s", messages: [{ role: "user", content: "x" }], schema, schemaName: "t" });
    expect(calls).toHaveLength(3);
  });
});

describe("model router", () => {
  it("moves to the next model when the first is rate-limited, and skips it during the cooldown", async () => {
    responder = (c) => (c.model === GEMINI_FREE_CHAIN[0] ? rateLimited() : validIntent());
    const a = await extractIntent(QUERY);
    expect(a.fallbackReason).toBeUndefined();
    expect(a.usage?.model).toBe(GEMINI_FREE_CHAIN[1]);
    expect(a.usage?.fallbackFrom?.join(" ")).toMatch(/rate limit \(429\)/);
    expect(a.planner).toBe(`gemini:${GEMINI_FREE_CHAIN[1]} (fallback)`);
    expect(calls.map((c) => c.model)).toEqual([GEMINI_FREE_CHAIN[0], GEMINI_FREE_CHAIN[1]]);

    const b = await extractIntent(QUERY);
    expect(b.usage?.model).toBe(GEMINI_FREE_CHAIN[1]);
    expect(calls.map((c) => c.model)).toEqual([GEMINI_FREE_CHAIN[0], GEMINI_FREE_CHAIN[1], GEMINI_FREE_CHAIN[1]]); // first model not retried yet
  });

  it("skips models the key cannot use (404) and models that return invalid output", async () => {
    responder = (c) => (c.model === GEMINI_FREE_CHAIN[0] ? notFound() : c.model === GEMINI_FREE_CHAIN[1] ? geminiText(JSON.stringify({ kind: "nope" })) : validIntent());
    const r = await extractIntent(QUERY);
    expect(r.usage?.model).toBe(GEMINI_FREE_CHAIN[2]);
    const why = r.usage?.fallbackFrom?.join(" | ") ?? "";
    expect(why).toMatch(/model not found \(404\)/);
    expect(why).toMatch(/schema validation/);
  });

  it("falls back to the rule-based parser only when every model fails, then stops calling during the cooldown", async () => {
    responder = rateLimited;
    const a = await extractIntent(QUERY);
    expect(a.fallbackReason).toMatch(/No model answered/);
    expect(a.intent.kind).toBe(ruleBasedIntent(QUERY).kind);
    expect(calls).toHaveLength(GEMINI_FREE_CHAIN.length);
    const b = await extractIntent(QUERY);
    expect(b.fallbackReason).toMatch(/rate limit/);
    expect(calls).toHaveLength(GEMINI_FREE_CHAIN.length); // nothing sent during the cooldown
  });

  it("lets a model that keeps failing with 503 sit out longer each time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      responder = (c) => (c.model === GEMINI_FREE_CHAIN[0] ? overloaded() : validIntent());
      const first = () => calls.filter((c) => c.model === GEMINI_FREE_CHAIN[0]).length;
      expect((await extractIntent(QUERY)).usage?.model).toBe(GEMINI_FREE_CHAIN[1]);
      expect(first()).toBe(1);
      vi.advanceTimersByTime(31_000); // first cooldown (30 s) is over: tried again, fails again
      await extractIntent(QUERY);
      expect(first()).toBe(2);
      vi.advanceTimersByTime(31_000); // second cooldown is 60 s: still skipped
      await extractIntent(QUERY);
      expect(first()).toBe(2);
      vi.advanceTimersByTime(30_000);
      await extractIntent(QUERY);
      expect(first()).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops AI conclusions that only repeat the deterministic ones", () => {
    const det = "The portfolio is concentrated (HHI 3333, ≈3.0 effective holdings); the largest position is 33.3% of value.";
    expect(sameStatement(det, det)).toBe(true);
    expect(sameStatement(det, "the portfolio is concentrated (HHI 3333, ≈3.0 effective holdings), the largest position is 33.3% of value")).toBe(true);
    expect(sameStatement("BTC perpetual funding is mixed across venues.", "ETH perpetual funding is mixed across venues.")).toBe(false);
    expect(sameStatement(det, "The portfolio is concentrated (HHI 5000, ≈2.0 effective holdings); the largest position is 50.0% of value.")).toBe(false);
    expect(sameStatement(det, "Equal weights spread risk evenly, but all three assets fell sharply over 30 days.")).toBe(false);
  });

  it("uses the next model when one reaches its per-minute call cap", async () => {
    setEnv({ LLM_RATE_LIMIT_PER_MINUTE: "1", LLM_FALLBACK_MODELS: GEMINI_FREE_CHAIN[1] });
    expect((await extractIntent(QUERY)).usage?.model).toBe(GEMINI_FREE_CHAIN[0]);
    expect((await extractIntent(QUERY)).usage?.model).toBe(GEMINI_FREE_CHAIN[1]);
    const third = await extractIntent(QUERY);
    expect(third.fallbackReason).toMatch(/call cap/);
    expect(calls).toHaveLength(2);
  });

  it("can fall back to another provider, priced at that provider's rate", async () => {
    setEnv({ ANTHROPIC_API_KEY: "test-anthropic-key", LLM_FALLBACK_MODELS: "anthropic:claude-test-model" });
    expect(llmRoutes().map((r) => `${r.provider}:${r.model}`)).toEqual([`gemini:${GEMINI_FREE_CHAIN[0]}`, "anthropic:claude-test-model"]);
    responder = (c) =>
      c.url.includes("anthropic.com")
        ? ok({ content: [{ type: "tool_use", name: "task_intent", input: ruleBasedIntent(QUERY) }], usage: { input_tokens: 1000, output_tokens: 200 } })
        : rateLimited();
    const r = await extractIntent(QUERY);
    expect(r.usage?.provider).toBe("anthropic");
    expect(r.usage?.costAtomic).toBe((1000n * 3_000_000n + 200n * 15_000_000n) / 1_000_000n);
    expect(calls[1].headers["x-api-key"]).toBe("test-anthropic-key");
  });

  it("classifies why no model answered, for the user-facing notice", async () => {
    const { classifyModelFailure } = await import("@/lib/llm/adapter");
    expect(classifyModelFailure("gemini:a: rate limit (429); gemini:b: model not found (404)")).toBe("rate_limited");
    expect(classifyModelFailure("gemini:a: not authorized (403)")).toBe("unauthorized");
    expect(classifyModelFailure("gemini:a: network error")).toBe("unreachable");
    expect(classifyModelFailure("gemini:a: model not found (404)")).toBe("unavailable");
    expect(classifyModelFailure("gemini:a: output failed schema validation (x)")).toBe("invalid_output");
  });

  it("ignores fallback entries for providers without a key", () => {
    setEnv({ LLM_FALLBACK_MODELS: "openai:gpt-test, gemini-2.5-flash-lite" });
    expect(llmRoutes().map((r) => `${r.provider}:${r.model}`)).toEqual([`gemini:${GEMINI_FREE_CHAIN[0]}`, "gemini:gemini-2.5-flash-lite"]);
  });

  it("keeps workflows running end to end when no model answers", async () => {
    responder = rateLimited;
    const u = await makeUser("Router User");
    const id = await createWorkflow(u, { query: "What is the current Bitcoin price and 24-hour volume?", preference: "balanced", budgetUsd: "1" });
    const w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
    expect(w.status).toBe("completed");
    expect(w.planner).toBe("rule-based (LLM fallback)");
    expect(JSON.stringify(w.plan)).toMatch(/rule-based parser instead/);
    // The run page shows the rule-based popup from this status.
    expect((w.plan as { modelStatus: unknown }).modelStatus).toEqual({ mode: "rules_fallback", provider: "gemini", model: null, reason: "rate_limited" });
  });

  it("shows each conclusion once when the AI narrator echoes the deterministic ones", async () => {
    const PQ = "Analyze my portfolio containing BTC, ETH, and SOL. Evaluate concentration, current market conditions, derivatives exposure, and liquidity-related risks.";
    responder = (c) => {
      const system = JSON.stringify(c.body.systemInstruction ?? "");
      if (/intent extractor/.test(system)) return geminiText(JSON.stringify(ruleBasedIntent(PQ)));
      if (/Write a concise, neutral summary/.test(system)) {
        const input = JSON.parse((c.body.contents as Array<{ parts: Array<{ text: string }> }>)[0].parts[0].text) as { conclusions: Array<{ kind: string; text: string; basedOn: string[] }> };
        const echoed = input.conclusions.slice(0, 3).map(({ kind, text, basedOn }) => ({ kind, text, basedOn }));
        return geminiText(JSON.stringify({ summary: "AI summary.", conclusions: [...echoed, { kind: "interpretation", text: "All three positions moved together this week.", basedOn: [] }] }));
      }
      return notFound();
    };
    const u = await makeUser("Router User 3");
    const id = await createWorkflow(u, { query: PQ, preference: "balanced", budgetUsd: "1" });
    let w = await waitForWorkflow(id);
    if (w.status === "awaiting_approval") {
      await approveWorkflow(u, id, false);
      w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
    }
    const sections = (w.result as WorkflowResult).sections.filter((s) => s.listingId === "portfolio-analyst" || s.listingId === "marketdna");
    expect(sections).toHaveLength(2);
    for (const s of sections) {
      const texts = s.conclusions.map((k) => k.text);
      expect(new Set(texts).size).toBe(texts.length);
      expect(texts).toContain("All three positions moved together this week.");
      expect(s.summary).toBe("AI summary.");
    }
  });

  it("lets an AI agent answer in time with its own summary when the model hangs", async () => {
    setEnv({ LLM_NARRATION_TIMEOUT_MS: "1500" });
    try {
      const PQ = "Analyze my portfolio containing BTC, ETH, and SOL. Evaluate concentration, current market conditions, derivatives exposure, and liquidity-related risks.";
      vi.stubGlobal("fetch", (_input: RequestInfo | URL, init?: RequestInit) => {
        const system = JSON.stringify(JSON.parse(String(init?.body ?? "{}")).systemInstruction ?? "");
        if (/intent extractor/.test(system)) return Promise.resolve(geminiText(JSON.stringify(ruleBasedIntent(PQ))));
        // The summary request never answers: only the caller's time limit ends it.
        if (/Write a concise, neutral summary/.test(system))
          return new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
        return Promise.resolve(notFound());
      });
      const started = Date.now();
      const u = await makeUser("Router User 4");
      const id = await createWorkflow(u, { query: PQ, preference: "balanced", budgetUsd: "1" });
      let w = await waitForWorkflow(id);
      if (w.status === "awaiting_approval") {
        await approveWorkflow(u, id, false);
        w = await waitForWorkflow(id, ["completed", "partial", "failed"]);
      }
      expect(w.status).toBe("completed");
      const sections = (w.result as WorkflowResult).sections.filter((s) => s.listingId === "portfolio-analyst" || s.listingId === "marketdna");
      expect(sections).toHaveLength(2);
      for (const s of sections) expect(s.summary.length).toBeGreaterThan(20);
      expect(Date.now() - started).toBeLessThan(14_000);
    } finally {
      setEnv({ LLM_NARRATION_TIMEOUT_MS: undefined });
    }
  });

  it("records the fallback model that planned a workflow", async () => {
    responder = (c) => (c.model === GEMINI_FREE_CHAIN[0] ? rateLimited() : validIntent());
    const u = await makeUser("Router User 2");
    const id = await createWorkflow(u, { query: QUERY, preference: "balanced", budgetUsd: "1" });
    const w = await waitForWorkflow(id);
    expect(w.planner).toBe(`gemini:${GEMINI_FREE_CHAIN[1]} (fallback)`);
    expect((w.plan as { modelStatus: unknown }).modelStatus).toEqual({ mode: "fallback_model", provider: "gemini", model: GEMINI_FREE_CHAIN[1] });
  });
});
