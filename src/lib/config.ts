import "server-only";
import { z } from "zod";

/**
 * Central, validated server configuration. Every credential stays server-side and is read only here.
 * Nothing in this module is ever serialized to the browser or to marketplace agents.
 */

const bool = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? def : ["1", "true", "yes", "on"].includes(v.toLowerCase())));

const int = (def: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? def : Number.parseInt(v, 10)))
    .pipe(z.number().int().nonnegative());

const atomic = (def: bigint) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? def : BigInt(v)));

/** Optional atomic amount: undefined when unset, so a provider-specific default can apply. */
const atomicOpt = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v === "" ? undefined : BigInt(v)));

const hexKey = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, "must be a 0x-prefixed 32-byte hex private key")
  .optional()
  .or(z.literal("").transform(() => undefined));

const address = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x-prefixed EVM address")
  .optional()
  .or(z.literal("").transform(() => undefined));

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),

  DATABASE_URL: z.string().optional(),
  PGLITE_DATA_DIR: z.string().default("./.data/pglite"),

  SESSION_SECRET: z.string().optional(),
  SECRETS_ENCRYPTION_KEY: z.string().optional(),
  ADMIN_EMAILS: z.string().default(""),

  CMC_ACCESS_MODE: z.enum(["auto", "pro", "public", "x402", "fixtures"]).default("auto"),
  CMC_PRO_API_KEY: z.string().optional(),
  CMC_API_BASE_URL: z.string().url().default("https://pro-api.coinmarketcap.com"),
  CMC_PUBLIC_API_BASE_URL: z.string().url().default("https://pro-api.coinmarketcap.com/public-api"),
  CMC_TIMEOUT_MS: int(10_000),
  CMC_MAX_RETRIES: int(2),
  CMC_RATE_LIMIT_PER_MINUTE: int(30),
  CMC_CREDIT_COST_ATOMIC: atomic(0n),
  /** Fixtures mode only: added delay per CMC call, to rehearse live latency in tests. */
  CMC_FIXTURE_LATENCY_MS: int(0),
  CMC_CACHE_TTL_QUOTES_S: int(30),
  CMC_CACHE_TTL_GLOBAL_S: int(60),
  CMC_CACHE_TTL_DERIVATIVES_S: int(60),
  CMC_CACHE_TTL_DEX_S: int(60),
  CMC_CACHE_TTL_MAP_S: int(86_400),

  CMC_MCP_ENABLED: bool(false),
  CMC_MCP_URL: z.string().url().default("https://mcp.coinmarketcap.com/mcp"),
  CMC_MCP_API_KEY: z.string().optional(),

  CMC_X402_ENABLED: bool(false),
  CMC_X402_BASE_URL: z.string().url().default("https://pro-api.coinmarketcap.com"),
  CMC_X402_PRIVATE_KEY: hexKey,
  CMC_X402_MAX_PER_REQUEST_ATOMIC: atomic(20_000n),
  CMC_X402_ALLOWED_PAY_TO: z.string().default(""),
  CMC_X402_ESTIMATED_PRICE_ATOMIC: atomic(10_000n),

  LLM_PROVIDER: z.enum(["auto", "none", "anthropic", "openai", "gemini"]).default("auto"),
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_BASE_URL: z.string().url().default("https://generativelanguage.googleapis.com/v1beta"),
  LLM_MODEL: z.string().optional(),
  LLM_INPUT_COST_PER_MTOK_ATOMIC: atomicOpt,
  LLM_OUTPUT_COST_PER_MTOK_ATOMIC: atomicOpt,
  LLM_TIMEOUT_MS: int(45_000),
  /** An AI agent's optional summary may use at most this long, so a slow model never makes the agent miss its own time limit. */
  LLM_NARRATION_TIMEOUT_MS: int(8_000),
  /** Client-side cap on calls per minute to each model; above it the router moves to the next model. 0 = no cap. */
  LLM_RATE_LIMIT_PER_MINUTE: z.string().optional(),
  /**
   * Fallback chain tried in order when the main model is rate-limited, unavailable or returns invalid output.
   * Comma-separated; an entry is a model of the main provider, or provider:model. "none" disables fallbacks.
   * Unset with Gemini: a chain of free-tier Gemini models.
   */
  LLM_FALLBACK_MODELS: z.string().optional(),

  PAYMENT_MODE: z.enum(["simulated", "testnet", "live"]).default("simulated"),
  /** One-click guest sessions ("Try the demo"). auto = on with simulated payments, off otherwise. */
  DEMO_GUEST_ACCESS: z.enum(["auto", "on", "off"]).default("auto"),
  COMMERCIAL_MONETIZATION_ENABLED: bool(false),
  PLATFORM_FEE_BPS: int(1000),
  SIMULATED_STARTING_CREDIT_ATOMIC: atomic(5_000_000n),
  X402_FACILITATOR_URL: z.string().url().default("https://x402.org/facilitator"),
  MARKETPLACE_X402_NETWORK: z.string().default("eip155:84532"),
  MARKETPLACE_TESTNET_PAYER_PRIVATE_KEY: hexKey,
  PLATFORM_PAYOUT_ADDRESS: address,
  BASE_SEPOLIA_RPC_URL: z.string().url().default("https://sepolia.base.org"),

  EXTERNAL_AGENT_ALLOWED_DEV_ORIGINS: z.string().default(""),
  EXTERNAL_AGENT_TIMEOUT_MS: int(15_000),
  EXTERNAL_AGENT_MAX_RESPONSE_BYTES: int(256_000),

  WORKFLOW_MAX_PARALLEL_STEPS: int(4),
  WORKFLOW_MAX_STEPS: int(8),
  WORKFLOW_STEP_TIMEOUT_MS: int(30_000),
  WORKFLOW_MAX_RETRIES_PER_STEP: int(1),
  WORKFLOW_MAX_TOOL_CALLS_PER_STEP: int(12),
});

export type AppConfig = ReturnType<typeof loadConfig>;

/**
 * Free-tier Gemini models, tried in this order. Google's model page (Nov 2026) lists 3.1 Flash-Lite and 3.5 Flash-Lite as stable
 * and says the 2.5 models stay available only to projects that used them before; the pricing page lists 3.1 Flash-Lite,
 * 3 Flash Preview, 2.5 Flash and 2.5 Flash-Lite as free. Models a key cannot use are skipped automatically.
 */
export const GEMINI_FREE_CHAIN = ["gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-flash-lite"];

const DEV_SESSION_SECRET = "sandora-dev-only-session-secret-change-me-0123456789";

function loadConfig() {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid Sandora configuration: ${issues}`);
  }
  const env = parsed.data;
  const isProd = env.NODE_ENV === "production" && process.env.SANDORA_ALLOW_DEV_SECRETS !== "true";

  let sessionSecret = env.SESSION_SECRET;
  if (!sessionSecret || sessionSecret.length < 32) {
    if (isProd) throw new Error("SESSION_SECRET must be set to at least 32 characters in production.");
    sessionSecret = DEV_SESSION_SECRET;
  }

  const cmcKey = env.CMC_PRO_API_KEY?.trim() || undefined;
  let cmcMode = env.CMC_ACCESS_MODE;
  if (cmcMode === "auto") cmcMode = cmcKey ? "pro" : env.CMC_X402_ENABLED && env.CMC_X402_PRIVATE_KEY ? "x402" : "fixtures";
  if (cmcMode === "pro" && !cmcKey) throw new Error("CMC_ACCESS_MODE=pro requires CMC_PRO_API_KEY.");
  if (cmcMode === "x402" && (!env.CMC_X402_ENABLED || !env.CMC_X402_PRIVATE_KEY))
    throw new Error("CMC_ACCESS_MODE=x402 requires CMC_X402_ENABLED=true and CMC_X402_PRIVATE_KEY.");

  let llmProvider = env.LLM_PROVIDER;
  if (llmProvider === "auto") llmProvider = env.ANTHROPIC_API_KEY ? "anthropic" : env.OPENAI_API_KEY ? "openai" : env.GEMINI_API_KEY ? "gemini" : "none";
  if (llmProvider === "anthropic" && !env.ANTHROPIC_API_KEY) throw new Error("LLM_PROVIDER=anthropic requires ANTHROPIC_API_KEY.");
  if (llmProvider === "gemini" && !env.GEMINI_API_KEY) throw new Error("LLM_PROVIDER=gemini requires GEMINI_API_KEY (free from Google AI Studio).");
  // Gemini's free tier costs nothing; the other providers default to typical per-token prices unless overridden.
  const freeTier = llmProvider === "gemini";
  const llmRate = env.LLM_RATE_LIMIT_PER_MINUTE?.trim() ? Number.parseInt(env.LLM_RATE_LIMIT_PER_MINUTE, 10) : llmProvider === "gemini" ? 8 : 0;

  // Model router: the main model, then fallbacks. Entries whose provider has no key are skipped.
  type LlmProviderId = "anthropic" | "openai" | "gemini";
  const keyFor: Record<LlmProviderId, string | undefined> = { anthropic: env.ANTHROPIC_API_KEY, openai: env.OPENAI_API_KEY, gemini: env.GEMINI_API_KEY };
  const primaryModel = env.LLM_MODEL || (llmProvider === "anthropic" ? "claude-sonnet-5-5" : llmProvider === "gemini" ? GEMINI_FREE_CHAIN[0] : "none");
  const fallbackSpec = env.LLM_FALLBACK_MODELS?.trim();
  const fallbackEntries =
    fallbackSpec === undefined || fallbackSpec === ""
      ? llmProvider === "gemini"
        ? GEMINI_FREE_CHAIN.map((m) => `gemini:${m}`)
        : []
      : fallbackSpec.toLowerCase() === "none"
        ? []
        : fallbackSpec.split(",").map((s) => s.trim()).filter(Boolean);
  const routes: Array<{ provider: LlmProviderId; model: string }> = [];
  if (llmProvider !== "none") routes.push({ provider: llmProvider as LlmProviderId, model: primaryModel });
  for (const entry of fallbackEntries) {
    const m = /^(anthropic|openai|gemini):(.+)$/.exec(entry);
    const provider = (m ? m[1] : llmProvider) as LlmProviderId | "none" | "auto";
    const model = (m ? m[2] : entry).trim();
    if (provider === "none" || provider === "auto" || !keyFor[provider] || !model) continue;
    if (!routes.some((r) => r.provider === provider && r.model === model)) routes.push({ provider, model });
  }

  if (llmProvider === "openai" && !env.LLM_MODEL) {
    throw new Error("LLM_PROVIDER=openai requires LLM_MODEL (the model id your OpenAI-compatible endpoint serves).");
  }

  // Live (real-money) marketplace payments are intentionally impossible to enable from configuration alone
  // in this MVP: licensing and a security review must happen first (see docs/SECURITY_AND_PAYMENTS.md).
  if (env.PAYMENT_MODE === "live") {
    throw new Error(
      "PAYMENT_MODE=live is disabled in this MVP. Use 'simulated' or 'testnet' until licensing and security review are complete.",
    );
  }
  if (env.PAYMENT_MODE === "testnet" && !env.MARKETPLACE_TESTNET_PAYER_PRIVATE_KEY) {
    throw new Error("PAYMENT_MODE=testnet requires MARKETPLACE_TESTNET_PAYER_PRIVATE_KEY (a Base Sepolia test wallet).");
  }
  if (env.PAYMENT_MODE === "testnet" && !env.PLATFORM_PAYOUT_ADDRESS) {
    throw new Error("PAYMENT_MODE=testnet requires PLATFORM_PAYOUT_ADDRESS (the platform settlement address that receives x402 payments).");
  }

  return {
    nodeEnv: env.NODE_ENV,
    isProd,
    appUrl: env.APP_URL,
    db: { url: env.DATABASE_URL, pgliteDir: env.PGLITE_DATA_DIR },
    sessionSecret,
    usingDevSessionSecret: sessionSecret === DEV_SESSION_SECRET,
    secretsKey: env.SECRETS_ENCRYPTION_KEY || sessionSecret,
    adminEmails: env.ADMIN_EMAILS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
    cmc: {
      mode: cmcMode as "pro" | "public" | "x402" | "fixtures",
      apiKey: cmcKey,
      baseUrl: env.CMC_API_BASE_URL.replace(/\/$/, ""),
      publicBaseUrl: env.CMC_PUBLIC_API_BASE_URL.replace(/\/$/, ""),
      timeoutMs: env.CMC_TIMEOUT_MS,
      maxRetries: env.CMC_MAX_RETRIES,
      rateLimitPerMinute: env.CMC_RATE_LIMIT_PER_MINUTE,
      creditCostAtomic: env.CMC_CREDIT_COST_ATOMIC,
      fixtureLatencyMs: Math.min(env.CMC_FIXTURE_LATENCY_MS, 5000),
      ttl: {
        quotes: env.CMC_CACHE_TTL_QUOTES_S,
        global: env.CMC_CACHE_TTL_GLOBAL_S,
        derivatives: env.CMC_CACHE_TTL_DERIVATIVES_S,
        dex: env.CMC_CACHE_TTL_DEX_S,
        map: env.CMC_CACHE_TTL_MAP_S,
      },
      mcp: {
        enabled: env.CMC_MCP_ENABLED,
        url: env.CMC_MCP_URL,
        apiKey: env.CMC_MCP_API_KEY || cmcKey,
      },
      x402: {
        enabled: env.CMC_X402_ENABLED,
        baseUrl: env.CMC_X402_BASE_URL.replace(/\/$/, ""),
        privateKey: env.CMC_X402_PRIVATE_KEY as `0x${string}` | undefined,
        maxPerRequestAtomic: env.CMC_X402_MAX_PER_REQUEST_ATOMIC,
        allowedPayTo: env.CMC_X402_ALLOWED_PAY_TO.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
        estimatedPriceAtomic: env.CMC_X402_ESTIMATED_PRICE_ATOMIC,
      },
    },
    llm: {
      provider: llmProvider as "none" | "anthropic" | "openai" | "gemini",
      anthropicKey: env.ANTHROPIC_API_KEY,
      openaiKey: env.OPENAI_API_KEY,
      openaiBaseUrl: env.OPENAI_BASE_URL.replace(/\/$/, ""),
      geminiKey: env.GEMINI_API_KEY,
      geminiBaseUrl: env.GEMINI_BASE_URL.replace(/\/$/, ""),
      model: primaryModel,
      /** Main model first, then fallbacks, in the order the router tries them. */
      routes,
      inputCostPerMTokAtomic: env.LLM_INPUT_COST_PER_MTOK_ATOMIC ?? (freeTier ? 0n : 3_000_000n),
      outputCostPerMTokAtomic: env.LLM_OUTPUT_COST_PER_MTOK_ATOMIC ?? (freeTier ? 0n : 15_000_000n),
      /** Explicit per-token prices (apply to every route); unset means the provider default (Gemini free tier 0). */
      costOverride: { input: env.LLM_INPUT_COST_PER_MTOK_ATOMIC, output: env.LLM_OUTPUT_COST_PER_MTOK_ATOMIC },
      timeoutMs: env.LLM_TIMEOUT_MS,
      narrationTimeoutMs: env.LLM_NARRATION_TIMEOUT_MS,
      rateLimitPerMinute: Number.isFinite(llmRate) && llmRate > 0 ? llmRate : 0,
    },
    demo: {
      guestEnabled: env.DEMO_GUEST_ACCESS === "on" || (env.DEMO_GUEST_ACCESS === "auto" && env.PAYMENT_MODE === "simulated"),
    },
    payments: {
      mode: env.PAYMENT_MODE as "simulated" | "testnet",
      commercialMonetizationEnabled: env.COMMERCIAL_MONETIZATION_ENABLED,
      platformFeeBps: env.PLATFORM_FEE_BPS,
      simulatedStartingCreditAtomic: env.SIMULATED_STARTING_CREDIT_ATOMIC,
      facilitatorUrl: env.X402_FACILITATOR_URL,
      network: env.MARKETPLACE_X402_NETWORK,
      testnetPayerKey: env.MARKETPLACE_TESTNET_PAYER_PRIVATE_KEY as `0x${string}` | undefined,
      platformPayoutAddress: env.PLATFORM_PAYOUT_ADDRESS as `0x${string}` | undefined,
      rpcUrl: env.BASE_SEPOLIA_RPC_URL,
    },
    external: {
      allowedDevOrigins: env.EXTERNAL_AGENT_ALLOWED_DEV_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean),
      timeoutMs: env.EXTERNAL_AGENT_TIMEOUT_MS,
      maxResponseBytes: env.EXTERNAL_AGENT_MAX_RESPONSE_BYTES,
    },
    workflow: {
      maxParallelSteps: env.WORKFLOW_MAX_PARALLEL_STEPS,
      maxSteps: env.WORKFLOW_MAX_STEPS,
      stepTimeoutMs: env.WORKFLOW_STEP_TIMEOUT_MS,
      maxRetriesPerStep: env.WORKFLOW_MAX_RETRIES_PER_STEP,
      maxToolCallsPerStep: env.WORKFLOW_MAX_TOOL_CALLS_PER_STEP,
    },
  };
}

let cached: AppConfig | null = null;

export function config(): AppConfig {
  if (!cached) cached = loadConfig();
  return cached;
}

/** For tests only: re-read process.env. */
export function resetConfigForTests() {
  cached = null;
}
