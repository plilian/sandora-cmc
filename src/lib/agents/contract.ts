import { z } from "zod";
import { MODEL_PROVIDER_IDS } from "../llm/providers";

/**
 * The Sandora agent protocol (sandora.agent.v1). Every listing — first-party, template, LLM or externally
 * hosted — receives an AgentInput and must return an AgentOutput. Outputs are untrusted: they are parsed with
 * these schemas, and every factual claim is independently validated against CoinMarketCap reference data.
 */

export const PROTOCOL_VERSION = "sandora.agent.v1";

export const ResolvedAssetSchema = z.object({
  key: z.string().max(140), // "cmc:1" or "dex:ethereum:0x…"
  cmcId: z.number().int().positive().nullable(),
  symbol: z.string().max(32),
  name: z.string().max(120).nullable(),
  slug: z.string().max(120).nullable(),
  kind: z.enum(["coin", "token", "stablecoin"]),
  chain: z.string().max(64).nullable(),
  contractAddress: z.string().max(128).nullable(),
  pegTarget: z.number().positive().nullable().optional(),
});
export type ResolvedAsset = z.infer<typeof ResolvedAssetSchema>;

export const HoldingSchema = z.object({
  assetKey: z.string().max(140),
  quantity: z.string().regex(/^\d+(\.\d+)?$/, "quantity must be a non-negative decimal string"),
});
export type Holding = z.infer<typeof HoldingSchema>;

export const AgentInputSchema = z.object({
  protocol: z.literal(PROTOCOL_VERSION),
  requestId: z.string().max(80),
  task: z.object({
    capability: z.string().max(64),
    capabilities: z.array(z.string().max(64)).max(12),
    instruction: z.string().max(2000),
    params: z.record(z.string(), z.unknown()),
  }),
  assets: z.array(ResolvedAssetSchema).max(25),
  holdings: z.array(HoldingSchema).max(25).optional(),
  referenceTimestamp: z.string(),
  limits: z.object({ timeoutMs: z.number().int().positive(), maxToolCalls: z.number().int().nonnegative() }),
});
export type AgentInput = z.infer<typeof AgentInputSchema>;

export const METRICS = [
  // asset scope (CMC quotes)
  "price",
  "volume_24h",
  "market_cap",
  "fully_diluted_market_cap",
  "percent_change_1h",
  "percent_change_24h",
  "percent_change_7d",
  "percent_change_30d",
  "market_cap_dominance",
  "circulating_supply",
  "cmc_rank",
  // global scope
  "total_market_cap",
  "total_volume_24h",
  "btc_dominance",
  "eth_dominance",
  "stablecoin_market_cap",
  "derivatives_volume_24h",
  "fear_greed_index",
  // derivatives
  "funding_rate",
  "open_interest",
  "perp_volume_24h",
  "total_open_interest",
  "liquidations_24h",
  "long_liquidations_24h",
  "short_liquidations_24h",
  // dex
  "liquidity_usd",
  "pool_liquidity_usd",
  "top_pool_share_pct",
  "dex_volume_24h",
  "security_level",
  "buy_tax_pct",
  "sell_tax_pct",
  // stablecoin
  "peg_deviation_pct",
  // portfolio (derived from holdings + reference prices)
  "holding_value_usd",
  "portfolio_value_usd",
  "portfolio_weight_pct",
  "portfolio_hhi",
] as const;
export type Metric = (typeof METRICS)[number];

export const ClaimSchema = z.object({
  id: z.string().max(64),
  scope: z.enum(["asset", "global", "derivatives_pair", "dex_pool", "portfolio"]),
  asset: z
    .object({
      cmcId: z.number().int().positive().nullable().optional(),
      symbol: z.string().max(32).nullable().optional(),
      chain: z.string().max(64).nullable().optional(),
      contractAddress: z.string().max(128).nullable().optional(),
    })
    .nullable(),
  metric: z.string().max(48),
  value: z.union([z.number(), z.string().max(64)]),
  unit: z.string().max(16),
  currency: z.string().max(8).nullable().optional(),
  context: z.record(z.string(), z.string().max(120)).optional(),
  source: z.string().max(120),
  sourceTimestamp: z.string().nullable().optional(),
  referenceRequestId: z.string().max(80).nullable().optional(),
  label: z.string().max(160).optional(),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const ConclusionSchema = z.object({
  id: z.string().max(64),
  kind: z.enum(["interpretation", "assumption", "forecast", "recommendation", "limitation"]),
  text: z.string().max(1200),
  basedOn: z.array(z.string().max(64)).max(40),
});
export type Conclusion = z.infer<typeof ConclusionSchema>;

export const TableSchema = z.object({
  title: z.string().max(160),
  columns: z.array(z.string().max(60)).max(12),
  rows: z.array(z.array(z.union([z.string().max(200), z.number(), z.null()])).max(12)).max(60),
  note: z.string().max(400).optional(),
});
export type Table = z.infer<typeof TableSchema>;

export const AgentOutputSchema = z.object({
  protocol: z.literal(PROTOCOL_VERSION).optional(),
  status: z.enum(["ok", "partial", "error"]),
  summary: z.string().max(3000),
  claims: z.array(ClaimSchema).max(250),
  conclusions: z.array(ConclusionSchema).max(60),
  tables: z.array(TableSchema).max(10).optional(),
  limitations: z.array(z.string().max(500)).max(30),
  error: z.string().max(1000).optional(),
});
export type AgentOutput = z.infer<typeof AgentOutputSchema>;

/* ─────────────── manifest ─────────────── */

export const ExecutionSpecSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("builtin"), handler: z.enum(["marketdna", "tokenguard", "fundingpilot", "portfolio_analyst", "stableshield"]) }),
  z.object({
    kind: z.literal("template"),
    template: z.enum(["metric_screener", "basket_valuation", "peg_monitor"]),
    config: z.record(z.string(), z.unknown()),
  }),
  z.object({
    kind: z.literal("llm"),
    /** The creator's own model account (their key is stored encrypted, outside the manifest). */
    provider: z.enum(MODEL_PROVIDER_IDS).default("gemini"),
    model: z.string().max(80),
    instructions: z.string().min(20).max(6000),
    maxToolCalls: z.number().int().min(0).max(12),
  }),
  z.object({
    kind: z.literal("external"),
    url: z.string().url().max(500),
    authType: z.enum(["none", "bearer", "header"]),
    authHeaderName: z.string().max(60).optional(),
    timeoutMs: z.number().int().min(1000).max(30000),
  }),
]);
export type ExecutionSpec = z.infer<typeof ExecutionSpecSchema>;

export const PERMISSIONS = [
  { id: "cmc.read", label: "Read CoinMarketCap data through the Sandora gateway" },
  { id: "portfolio.holdings", label: "Receive user-provided portfolio holdings" },
  { id: "llm.inference", label: "Explain its results with Sandora's language model (first-party agents only)" },
  { id: "llm.creator_key", label: "Run on the creator's own language-model account and key (the creator pays the model provider)" },
  { id: "network.egress", label: "Platform calls the creator's registered HTTPS endpoint" },
] as const;

export const ManifestSchema = z.object({
  schemaVersion: z.literal(1),
  name: z.string().min(3).max(60),
  description: z.string().min(20).max(600),
  type: z.enum(["agent", "tool"]),
  category: z.string().max(40),
  capabilities: z.array(z.string().max(64)).min(1).max(8),
  supportedChains: z.array(z.string().max(40)).max(20),
  supportedAssets: z.union([z.literal("any"), z.array(z.string().max(40)).max(50)]),
  inputSchema: z.record(z.string(), z.unknown()),
  outputSchema: z.record(z.string(), z.unknown()),
  cmcTools: z.array(z.string().max(80)).max(20),
  skills: z.array(z.string().max(60)).max(10),
  permissions: z.array(z.string().max(40)).max(10),
  execution: ExecutionSpecSchema,
  priceAtomic: z.string().regex(/^\d+$/),
  expectedLatencyMs: z.number().int().min(50).max(60000),
  payoutAddress: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .nullable(),
  limits: z.object({ timeoutMs: z.number().int().min(1000).max(60000), maxToolCalls: z.number().int().min(0).max(20) }),
});
export type Manifest = z.infer<typeof ManifestSchema>;

/** JSON Schemas published to external agent developers. */
/** How long one run of an agent may take before its benchmark fails it: three times its declared speed, at least 5 s.
 *  The optional AI summary has to fit inside this too (see the runtime's narrator). */
export const latencyBudgetMs = (expectedLatencyMs: number) => Math.max(expectedLatencyMs * 3, 5_000);

export function protocolJsonSchemas() {
  return {
    input: z.toJSONSchema(AgentInputSchema),
    output: z.toJSONSchema(AgentOutputSchema),
  };
}

export const DEFAULT_INPUT_SCHEMA = {
  type: "object",
  description: "sandora.agent.v1 input envelope",
  properties: { task: { type: "object" }, assets: { type: "array" }, holdings: { type: "array" } },
  required: ["task", "assets"],
};

export const DEFAULT_OUTPUT_SCHEMA = {
  type: "object",
  description: "sandora.agent.v1 output (summary, claims, conclusions, tables, limitations)",
  required: ["status", "summary", "claims", "conclusions", "limitations"],
};
