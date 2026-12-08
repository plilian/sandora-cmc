import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { config } from "../config";

/**
 * Provider-agnostic LLM adapter with a model router.
 *
 * Every call requests a structured result validated against a Zod schema (Anthropic: forced tool use; OpenAI-compatible:
 * json_schema response format; Google Gemini: native JSON-schema response). Free text is never parsed for decisions.
 *
 * Router: the configured models (main model, then LLM_FALLBACK_MODELS; by default a chain of free Gemini models) are
 * tried in order. A model is skipped while it is cooling down (after a 429, a 5xx, a timeout, "model not found" or an
 * auth error) or when its per-minute call cap is reached, and the next model is tried when one returns output that fails
 * schema validation. Only when every model fails does the call throw, and every caller then uses its rule-based path.
 * One overall time budget (LLM_TIMEOUT_MS) covers all attempts, so a request never waits on a long chain.
 */

export interface LlmUsage {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costAtomic: bigint;
  latencyMs: number;
  /** Models tried before the one that answered, with the reason each was skipped. */
  fallbackFrom?: string[];
}

export interface LlmToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

export interface LlmRoute {
  provider: "anthropic" | "openai" | "gemini";
  model: string;
  /** A creator's own key and provider endpoint (Studio AI agents). Without them, the platform's configured key is used. */
  apiKey?: string;
  baseUrl?: string;
}

export class LlmUnavailableError extends Error {}

class LlmHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
    readonly retryAfterMs: number | null,
  ) {
    super(message);
  }
}

/* ───────────── per-model state: call cap, cooldown, Gemini schema mode ───────────── */

interface RouteState {
  stamps: number[];
  cooldownUntil: number;
  cooldownReason: string;
  /** Consecutive transient failures (5xx, timeouts, network); each one doubles the next cooldown. */
  strikes: number;
  /** Gemini only. "native": schema sent as responseJsonSchema. "prompt": JSON mode with the schema in the instructions. */
  schemaMode: "native" | "prompt";
}

const routeStates = new Map<string, RouteState>();

const routeKey = (r: LlmRoute) => `${r.provider}:${r.model}`;
// A creator's key has its own limits and cooldowns, apart from the platform's (and from other creators').
const stateKey = (r: LlmRoute) => (r.apiKey ? `creator:${createHash("sha256").update(r.apiKey).digest("hex").slice(0, 12)}:` : "") + routeKey(r);

function stateOf(r: LlmRoute): RouteState {
  let s = routeStates.get(stateKey(r));
  if (!s) routeStates.set(stateKey(r), (s = { stamps: [], cooldownUntil: 0, cooldownReason: "", strikes: 0, schemaMode: "native" }));
  return s;
}

/** Returns why this model must be skipped right now, or null (and reserves a call slot). */
function takeSlot(r: LlmRoute): string | null {
  const s = stateOf(r);
  const now = Date.now();
  if (now < s.cooldownUntil) return `${s.cooldownReason}; retrying in ${Math.ceil((s.cooldownUntil - now) / 1000)}s`;
  // The per-minute cap protects the platform's free-tier key; a creator's own key gets a generous one.
  const cap = r.apiKey ? 60 : config().llm.rateLimitPerMinute;
  if (cap > 0) {
    while (s.stamps.length && now - s.stamps[0] >= 60_000) s.stamps.shift();
    if (s.stamps.length >= cap) return `call cap (${cap}/min) reached`;
    s.stamps.push(now);
  }
  return null;
}

function coolDown(r: LlmRoute, ms: number, reason: string, transient = false) {
  const s = stateOf(r);
  // A model that keeps failing (for example Google's "high demand" 503s) sits out longer each time, up to 10 minutes.
  if (transient) s.strikes++;
  const wait = transient ? Math.min(ms * 2 ** Math.max(s.strikes - 1, 0), 10 * 60_000) : ms;
  s.cooldownUntil = Date.now() + wait;
  s.cooldownReason = reason;
}

/** Test hook. */
export function resetLlmBudgetForTests() {
  routeStates.clear();
}

/* ───────────── configuration helpers ───────────── */

export function llmRoutes(): LlmRoute[] {
  const c = config().llm;
  return c.provider === "none" ? [] : (c.routes as LlmRoute[]);
}

export function llmAvailable() {
  return llmRoutes().length > 0;
}

export function llmLabel() {
  const routes = llmRoutes();
  if (!routes.length) return "rule-based (no LLM configured)";
  return `${routeKey(routes[0])}${routes.length > 1 ? ` (+${routes.length - 1} fallback model${routes.length > 2 ? "s" : ""})` : ""}`;
}

export type ModelFailureKind = "rate_limited" | "unauthorized" | "unreachable" | "unavailable" | "invalid_output";

/**
 * Turns the router's failure summary into one user-facing category (the most actionable one wins):
 * rate limits first (the usual free-tier case), then key problems, then connectivity, then everything else.
 */
export function classifyModelFailure(summary: string): ModelFailureKind {
  if (/rate limit|429|call cap/i.test(summary)) return "rate_limited";
  if (/not authorized|\(401\)|\(403\)|request rejected \(400\)/i.test(summary)) return "unauthorized";
  if (/network error|timed out|provider error|time budget/i.test(summary)) return "unreachable";
  if (/schema validation|stopped early|no candidate/i.test(summary)) return "invalid_output";
  return "unavailable";
}

/** Label for the model that actually answered, e.g. "gemini:gemini-3-flash-preview (fallback)". */
export function usageLabel(u: LlmUsage) {
  return `${u.provider}:${u.model}${u.fallbackFrom?.length ? " (fallback)" : ""}`;
}

function costFor(provider: LlmRoute["provider"], inTok: number, outTok: number): bigint {
  const c = config().llm;
  const free = provider === "gemini";
  const input = c.costOverride.input ?? (free ? 0n : 3_000_000n);
  const output = c.costOverride.output ?? (free ? 0n : 15_000_000n);
  return (BigInt(inTok) * input + BigInt(outTok) * output) / 1_000_000n;
}

/** Rough pre-execution estimate used by the cost planner (priced at the main model). */
export function estimateLlmCost(inputTokens: number, outputTokens: number): bigint {
  const routes = llmRoutes();
  if (!routes.length) return 0n;
  return costFor(routes[0].provider, inputTokens, outputTokens);
}

/* ───────────── HTTP ───────────── */

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: controller.signal });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) throw new LlmHttpError(res.status, `HTTP ${res.status}: ${JSON.stringify(json)?.slice(0, 200)}`, json, retryAfterOf(res.headers.get("retry-after"), json));
    return json ?? {};
  } finally {
    clearTimeout(timer);
  }
}

/** Retry delay from a Retry-After header or a Google RetryInfo detail ("30s"). */
function retryAfterOf(header: string | null, body: unknown): number | null {
  if (header && /^\d+$/.test(header.trim())) return Number(header.trim()) * 1000;
  const details = ((body as { error?: { details?: Array<{ retryDelay?: string }> } })?.error?.details ?? []) as Array<{ retryDelay?: string }>;
  const delay = details.find((d) => typeof d.retryDelay === "string")?.retryDelay;
  const m = delay ? /^(\d+(?:\.\d+)?)s$/.exec(delay) : null;
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

/** Decides how long a failed model sits out, and a short reason for traces. */
function classifyFailure(err: unknown): { cooldownMs: number; reason: string; transient?: boolean } {
  const MIN = 60_000;
  if (err instanceof LlmHttpError) {
    if (err.status === 429) return { cooldownMs: Math.min(Math.max(err.retryAfterMs ?? MIN, 5_000), 10 * MIN), reason: "rate limit (429)" };
    if (err.status === 404) return { cooldownMs: 60 * MIN, reason: "model not found (404)" };
    if (err.status === 401 || err.status === 403) return { cooldownMs: 10 * MIN, reason: `not authorized (${err.status})` };
    if (err.status === 400) return { cooldownMs: 10 * MIN, reason: `request rejected (400)` };
    if (err.status >= 500) return { cooldownMs: 30_000, reason: `provider error (${err.status})`, transient: true };
    return { cooldownMs: MIN, reason: `HTTP ${err.status}` };
  }
  const e = err as Error;
  if (e?.name === "AbortError") return { cooldownMs: 30_000, reason: "timed out", transient: true };
  if (/fetch failed|ECONN|ENOTFOUND|network/i.test(e?.message ?? "")) return { cooldownMs: 30_000, reason: "network error", transient: true };
  return { cooldownMs: 0, reason: (e?.message ?? "error").slice(0, 120) };
}

/* ───────────── providers ───────────── */

interface RawResult {
  raw: unknown;
  inTok: number;
  outTok: number;
}

async function callAnthropic(r: LlmRoute, opts: CallOpts, jsonSchema: Record<string, unknown>, timeoutMs: number): Promise<RawResult> {
  const json = await postJson(
    `${r.baseUrl ?? "https://api.anthropic.com/v1"}/messages`,
    { "x-api-key": r.apiKey ?? config().llm.anthropicKey!, "anthropic-version": "2023-06-01" },
    {
      model: r.model,
      max_tokens: opts.maxOutputTokens ?? 2000,
      system: opts.system,
      messages: opts.messages,
      tools: [{ name: opts.schemaName, description: "Return the structured result.", input_schema: jsonSchema }],
      tool_choice: { type: "tool", name: opts.schemaName },
    },
    timeoutMs,
  );
  const content = (json.content as Array<{ type: string; input?: unknown }>) ?? [];
  const usage = (json.usage as { input_tokens?: number; output_tokens?: number }) ?? {};
  return { raw: content.find((c) => c.type === "tool_use")?.input, inTok: usage.input_tokens ?? 0, outTok: usage.output_tokens ?? 0 };
}

async function callOpenAi(r: LlmRoute, opts: CallOpts, jsonSchema: Record<string, unknown>, timeoutMs: number): Promise<RawResult> {
  const c = config().llm;
  const json = await postJson(
    `${r.baseUrl ?? c.openaiBaseUrl}/chat/completions`,
    { authorization: `Bearer ${r.apiKey ?? c.openaiKey}` },
    {
      model: r.model,
      max_tokens: opts.maxOutputTokens ?? 2000,
      messages: [{ role: "system", content: opts.system }, ...opts.messages],
      response_format: { type: "json_schema", json_schema: { name: opts.schemaName, schema: jsonSchema, strict: false } },
    },
    timeoutMs,
  );
  const choice = (json.choices as Array<{ message?: { content?: string } }>)?.[0];
  const usage = (json.usage as { prompt_tokens?: number; completion_tokens?: number }) ?? {};
  return { raw: parseJsonText(choice?.message?.content ?? ""), inTok: usage.prompt_tokens ?? 0, outTok: usage.completion_tokens ?? 0 };
}

const GEMINI_KEYS = new Set(["type", "properties", "required", "additionalProperties", "items", "prefixItems", "minItems", "maxItems", "enum", "minimum", "maximum", "description", "title", "anyOf", "format"]);

/**
 * Reduces a Zod-generated JSON Schema to the keywords Gemini documents for structured output. Nullable unions become
 * type arrays, `const` becomes a one-value enum, and constraints Gemini does not support (string lengths, patterns,
 * exclusive bounds) are dropped. The Zod schema still validates every response, so nothing is loosened in practice.
 */
export function toGeminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toGeminiSchema);
  if (!node || typeof node !== "object") return node;
  const src = node as Record<string, unknown>;
  if (Array.isArray(src.anyOf)) {
    const branches = src.anyOf as Array<Record<string, unknown>>;
    const nonNull = branches.filter((b) => b?.type !== "null");
    if (nonNull.length === 1 && branches.length === 2 && typeof nonNull[0].type === "string") {
      const merged = toGeminiSchema(nonNull[0]) as Record<string, unknown>;
      return { ...merged, type: [nonNull[0].type, "null"] };
    }
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === "const") {
      out.enum = [v];
      continue;
    }
    if (k === "exclusiveMinimum" && typeof v === "number" && src.minimum === undefined) {
      out.minimum = v;
      continue;
    }
    if (k === "exclusiveMaximum" && typeof v === "number" && src.maximum === undefined) {
      out.maximum = v;
      continue;
    }
    if (!GEMINI_KEYS.has(k)) continue;
    if (k === "format" && !["date-time", "date", "time"].includes(String(v))) continue;
    if (k === "properties" && v && typeof v === "object") {
      out.properties = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, toGeminiSchema(pv)]));
    } else if (k === "items" || k === "anyOf" || k === "prefixItems" || (k === "additionalProperties" && typeof v === "object")) {
      out[k] = toGeminiSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function parseJsonText(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

async function callGemini(r: LlmRoute, opts: CallOpts, jsonSchema: Record<string, unknown>, timeoutMs: number): Promise<RawResult> {
  const c = config().llm;
  const st = stateOf(r);
  const schema = toGeminiSchema(jsonSchema) as Record<string, unknown>;
  const started = Date.now();
  const call = (mode: "native" | "prompt") => {
    const generationConfig: Record<string, unknown> = {
      responseMimeType: "application/json",
      temperature: 0.2,
      // Generous ceiling: thinking models count reasoning tokens against it, and the schema bounds the answer anyway.
      maxOutputTokens: Math.max((opts.maxOutputTokens ?? 2000) * 4, 4096),
    };
    if (mode === "native") generationConfig.responseJsonSchema = schema;
    // Gemini 2.5 Flash models think by default; structured extraction does not need it, and it adds latency.
    if (/^gemini-2\.5-flash/.test(r.model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    const system = mode === "native" ? opts.system : `${opts.system}\n\nReturn only a JSON value that matches this JSON Schema:\n${JSON.stringify(schema)}`;
    return postJson(
      `${r.baseUrl ?? c.geminiBaseUrl}/models/${encodeURIComponent(r.model)}:generateContent`,
      { "x-goog-api-key": r.apiKey ?? c.geminiKey! },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: opts.messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
        generationConfig,
      },
      Math.max(timeoutMs - (Date.now() - started), 1_000),
    );
  };
  let json: Record<string, unknown>;
  if (st.schemaMode === "native") {
    try {
      json = await call("native");
    } catch (err) {
      // A 400 here usually means the API rejected the response schema: retry once in JSON mode with the schema in the prompt.
      if (!(err instanceof LlmHttpError) || err.status !== 400) throw err;
      json = await call("prompt");
      st.schemaMode = "prompt";
    }
  } else {
    json = await call("prompt");
  }
  const cand = (json.candidates as Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }> | undefined)?.[0];
  if (!cand) throw new Error(`no candidate returned${json.promptFeedback ? ` (${JSON.stringify(json.promptFeedback).slice(0, 100)})` : ""}`);
  if (cand.finishReason && !["STOP", "FINISH_REASON_UNSPECIFIED"].includes(cand.finishReason)) throw new Error(`stopped early: ${cand.finishReason}`);
  const text = (cand.content?.parts ?? []).filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
  const usage = (json.usageMetadata as { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }) ?? {};
  return { raw: parseJsonText(text), inTok: usage.promptTokenCount ?? 0, outTok: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0) };
}

/* ───────────── router ───────────── */

/** Longest wait for one model while fallbacks remain (the last model gets whatever is left of LLM_TIMEOUT_MS). */
const PER_MODEL_TIMEOUT_MS = 12_000;

interface CallOpts {
  system: string;
  messages: LlmMessage[];
  schemaName: string;
  maxOutputTokens?: number;
  /** Total time for this call across all models; at most LLM_TIMEOUT_MS. */
  timeoutMs?: number;
}

/**
 * One structured completion through the model router. Returns parsed, schema-validated output and the model that produced it.
 * `routes` restricts the call to specific models (used by `npm run llm:check` to test each model on its own).
 */
export async function structuredCompletion<T extends z.ZodTypeAny>(opts: CallOpts & { schema: T; routes?: LlmRoute[] }): Promise<{ data: z.infer<T>; usage: LlmUsage }> {
  const routes = opts.routes ?? llmRoutes();
  if (!routes.length) throw new LlmUnavailableError("No LLM provider configured");
  const jsonSchema = z.toJSONSchema(opts.schema, { target: "draft-7" }) as Record<string, unknown>;
  const deadline = Date.now() + Math.min(config().llm.timeoutMs, opts.timeoutMs ?? Infinity);
  const tried: string[] = [];

  for (const [index, route] of routes.entries()) {
    const label = routeKey(route);
    const skip = takeSlot(route);
    if (skip) {
      tried.push(`${label}: ${skip}`);
      continue;
    }
    const remaining = deadline - Date.now();
    if (remaining < 1_500) {
      tried.push(`${label}: time budget used up`);
      break;
    }
    const started = Date.now();
    // While other models are left to try, one slow model may not use up the whole budget.
    const budget = index < routes.length - 1 ? Math.min(remaining, PER_MODEL_TIMEOUT_MS) : remaining;
    try {
      const r =
        route.provider === "gemini"
          ? await callGemini(route, opts, jsonSchema, budget)
          : route.provider === "anthropic"
            ? await callAnthropic(route, opts, jsonSchema, budget)
            : await callOpenAi(route, opts, jsonSchema, budget);
      const parsed = opts.schema.safeParse(r.raw);
      if (!parsed.success) {
        tried.push(`${label}: output failed schema validation (${parsed.error.issues[0]?.message ?? "invalid"})`);
        continue;
      }
      stateOf(route).strikes = 0;
      return {
        data: parsed.data,
        usage: {
          provider: route.provider,
          model: route.model,
          inputTokens: r.inTok,
          outputTokens: r.outTok,
          // On a creator's own key, the creator pays the provider: nothing is added to the run's cost.
          costAtomic: route.apiKey ? 0n : costFor(route.provider, r.inTok, r.outTok),
          latencyMs: Date.now() - started,
          fallbackFrom: tried.length ? [...tried] : undefined,
        },
      };
    } catch (err) {
      const f = classifyFailure(err);
      if (f.cooldownMs > 0) coolDown(route, f.cooldownMs, f.reason, f.transient);
      tried.push(`${label}: ${f.reason}`);
    }
  }
  throw new LlmUnavailableError(`No model answered (${tried.join("; ")})`);
}
