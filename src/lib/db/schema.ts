import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const id = () => text("id").primaryKey();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();
const atomic = (name: string) => bigint(name, { mode: "bigint" });

/* ───────────────────────────── Identity ───────────────────────────── */

export const users = pgTable(
  "users",
  {
    id: id(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash"),
    role: text("role", { enum: ["user", "admin", "system"] }).notNull().default("user"),
    status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)],
);

export const creatorProfiles = pgTable("creator_profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  bio: text("bio"),
  payoutAddress: text("payout_address"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const apiKeys = pgTable(
  "api_keys",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** Set by the owner, never by the client: runs created with this key up to these amounts start without manual approval. */
    maxPerRunAtomic: bigint("max_per_run_atomic", { mode: "bigint" }),
    dailyCapAtomic: bigint("daily_cap_atomic", { mode: "bigint" }),
  },
  (t) => [uniqueIndex("api_keys_hash_uq").on(t.keyHash), index("api_keys_user_idx").on(t.userId)],
);

/* ───────────────────────────── Wallets & policy ───────────────────────────── */

export const wallets = pgTable(
  "wallets",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    rail: text("rail", { enum: ["simulated", "x402-testnet"] }).notNull(),
    network: text("network").notNull(),
    connectedAddress: text("connected_address"),
    balanceAtomic: atomic("balance_atomic").notNull().default(sql`0`),
    reservedAtomic: atomic("reserved_atomic").notNull().default(sql`0`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("wallets_user_uq").on(t.userId),
    check("wallets_reserved_nonneg", sql`${t.reservedAtomic} >= 0`),
    check("wallets_balance_nonneg", sql`${t.balanceAtomic} >= 0`),
    check("wallets_reserved_le_balance", sql`${t.reservedAtomic} <= ${t.balanceAtomic}`),
  ],
);

export const spendingPolicies = pgTable("spending_policies", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  maxPerTaskAtomic: atomic("max_per_task_atomic").notNull(),
  maxPerWorkflowAtomic: atomic("max_per_workflow_atomic").notNull(),
  dailyLimitAtomic: atomic("daily_limit_atomic").notNull(),
  autoApproveBelowAtomic: atomic("auto_approve_below_atomic").notNull(),
  requireApprovalAlways: boolean("require_approval_always").notNull().default(false),
  updatedAt: updatedAt(),
});

/* ───────────────────────────── Registry ───────────────────────────── */

export const capabilities = pgTable("capabilities", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  factual: boolean("factual").notNull().default(true),
});

export const listings = pgTable(
  "listings",
  {
    id: text("id").primaryKey(),
    creatorId: text("creator_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    description: text("description").notNull(),
    type: text("type", { enum: ["agent", "tool"] }).notNull(),
    category: text("category").notNull(),
    status: text("status", { enum: ["draft", "pending", "approved", "rejected", "paused", "suspended", "removed"] })
      .notNull()
      .default("draft"),
    firstParty: boolean("first_party").notNull().default(false),
    currentVersionId: text("current_version_id"),
    statusReason: text("status_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("listings_status_idx").on(t.status),
    index("listings_category_idx").on(t.category),
    index("listings_creator_idx").on(t.creatorId),
  ],
);

export const listingVersions = pgTable(
  "listing_versions",
  {
    id: id(),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    status: text("status", { enum: ["draft", "pending", "approved", "rejected", "superseded"] })
      .notNull()
      .default("draft"),
    executionKind: text("execution_kind", { enum: ["builtin", "template", "llm", "external"] }).notNull(),
    priceAtomic: atomic("price_atomic").notNull(),
    expectedLatencyMs: integer("expected_latency_ms").notNull(),
    payoutAddress: text("payout_address"),
    changelog: text("changelog"),
    createdAt: createdAt(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
  },
  (t) => [
    uniqueIndex("listing_versions_listing_version_uq").on(t.listingId, t.version),
    index("listing_versions_status_idx").on(t.status),
    check("listing_versions_price_nonneg", sql`${t.priceAtomic} >= 0`),
  ],
);

/** The full, content-hashed manifest of a version. Immutable once the version leaves draft. */
export const agentManifests = pgTable("agent_manifests", {
  versionId: text("version_id")
    .primaryKey()
    .references(() => listingVersions.id, { onDelete: "cascade" }),
  manifest: jsonb("manifest").notNull(),
  inputSchema: jsonb("input_schema").notNull(),
  outputSchema: jsonb("output_schema").notNull(),
  contentHash: text("content_hash").notNull(),
  createdAt: createdAt(),
});

export const listingVersionCapabilities = pgTable(
  "listing_version_capabilities",
  {
    versionId: text("version_id")
      .notNull()
      .references(() => listingVersions.id, { onDelete: "cascade" }),
    capabilityId: text("capability_id")
      .notNull()
      .references(() => capabilities.id),
  },
  (t) => [primaryKey({ columns: [t.versionId, t.capabilityId] }), index("lvc_capability_idx").on(t.capabilityId)],
);

export const cmcToolConfigs = pgTable(
  "cmc_tool_configs",
  {
    id: id(),
    versionId: text("version_id")
      .notNull()
      .references(() => listingVersions.id, { onDelete: "cascade" }),
    toolId: text("tool_id").notNull(),
    kind: text("kind", { enum: ["rest", "mcp", "skill"] }).notNull(),
    pinnedRef: text("pinned_ref"),
  },
  (t) => [uniqueIndex("cmc_tool_configs_uq").on(t.versionId, t.toolId)],
);

/** Encrypted secrets and health state for externally hosted (Bring Your Own) agents. */
export const externalEndpoints = pgTable("external_endpoints", {
  versionId: text("version_id")
    .primaryKey()
    .references(() => listingVersions.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  authType: text("auth_type", { enum: ["none", "bearer", "header"] }).notNull(),
  authHeaderName: text("auth_header_name"),
  authSecretEnc: text("auth_secret_enc"),
  healthStatus: text("health_status", { enum: ["unknown", "healthy", "unhealthy"] }).notNull().default("unknown"),
  lastHealthAt: timestamp("last_health_at", { withTimezone: true }),
  lastHealthDetail: text("last_health_detail"),
});

/** A creator's own model key for an AI agent version (encrypted). Sandora never runs creator agents on its own model. */
export const modelCredentials = pgTable("model_credentials", {
  versionId: text("version_id")
    .primaryKey()
    .references(() => listingVersions.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  apiKeyEnc: text("api_key_enc").notNull(),
  keyHint: text("key_hint").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ───────────────────────────── Benchmarks, validation, reputation ───────────────────────────── */

export const benchmarkSuites = pgTable("benchmark_suites", {
  id: text("id").primaryKey(),
  capabilityId: text("capability_id")
    .notNull()
    .references(() => capabilities.id),
  name: text("name").notNull(),
  description: text("description").notNull(),
  version: text("version").notNull(),
  tasks: jsonb("tasks").notNull(),
  mandatory: boolean("mandatory").notNull().default(true),
  passThreshold: real("pass_threshold").notNull(),
});

export const benchmarkRuns = pgTable(
  "benchmark_runs",
  {
    id: id(),
    versionId: text("version_id")
      .notNull()
      .references(() => listingVersions.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["running", "passed", "failed", "error"] }).notNull(),
    triggeredBy: text("triggered_by").references(() => users.id),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    suites: jsonb("suites").notNull(),
    checks: jsonb("checks").notNull(),
    accuracy: real("accuracy"),
    completeness: real("completeness"),
    avgLatencyMs: integer("avg_latency_ms"),
    totalCostAtomic: atomic("total_cost_atomic").notNull().default(sql`0`),
    dataSource: text("data_source").notNull(),
    mandatoryPassed: boolean("mandatory_passed").notNull().default(false),
  },
  (t) => [index("benchmark_runs_version_idx").on(t.versionId)],
);

export const validationResults = pgTable(
  "validation_results",
  {
    id: id(),
    executionId: text("execution_id"),
    benchmarkRunId: text("benchmark_run_id"),
    workflowId: text("workflow_id"),
    versionId: text("version_id"),
    claimId: text("claim_id"),
    assetKey: text("asset_key"),
    metric: text("metric"),
    claimedValue: text("claimed_value"),
    unit: text("unit"),
    status: text("status", {
      enum: ["verified", "partially_verified", "contradicted", "stale", "unverifiable", "validation_unavailable"],
    }).notNull(),
    reason: text("reason").notNull(),
    referenceValue: text("reference_value"),
    referenceTimestamp: timestamp("reference_timestamp", { withTimezone: true }),
    referenceRequestId: text("reference_request_id"),
    deviation: real("deviation"),
    tolerance: real("tolerance"),
    createdAt: createdAt(),
  },
  (t) => [
    index("validation_results_execution_idx").on(t.executionId),
    index("validation_results_version_idx").on(t.versionId),
    index("validation_results_status_idx").on(t.status),
    index("validation_results_workflow_idx").on(t.workflowId),
  ],
);

export const reputationSnapshots = pgTable(
  "reputation_snapshots",
  {
    id: id(),
    versionId: text("version_id")
      .notNull()
      .references(() => listingVersions.id, { onDelete: "cascade" }),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
    sampleSize: integer("sample_size").notNull(),
    successRate: real("success_rate"),
    validationPassRate: real("validation_pass_rate"),
    benchmarkAccuracy: real("benchmark_accuracy"),
    completeness: real("completeness"),
    p50LatencyMs: integer("p50_latency_ms"),
    costConsistency: real("cost_consistency"),
    policyViolations: integer("policy_violations").notNull().default(0),
    score: real("score").notNull(),
    confidence: real("confidence").notNull(),
    inputs: jsonb("inputs").notNull(),
  },
  (t) => [index("reputation_snapshots_version_idx").on(t.versionId, t.computedAt)],
);

/* ───────────────────────────── Workflows & executions ───────────────────────────── */

export const workflows = pgTable(
  "workflows",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    query: text("query").notNull(),
    preference: text("preference", { enum: ["balanced", "lowest_cost", "highest_quality", "fastest"] }).notNull(),
    budgetAtomic: atomic("budget_atomic").notNull(),
    origin: text("origin", { enum: ["workspace", "marketplace", "api", "rerun"] }).notNull().default("workspace"),
    pinnedListingId: text("pinned_listing_id"),
    /** The API key (MCP or REST) that created the run, if any: its owner-set caps decide auto-approval. */
    apiKeyId: text("api_key_id"),
    mode: text("mode", { enum: ["direct", "single", "multi"] }),
    status: text("status", {
      enum: [
        "planning",
        "needs_input",
        "awaiting_approval",
        "rejected",
        "approved",
        "running",
        "completed",
        "partial",
        "failed",
        "cancelled",
      ],
    }).notNull(),
    planner: text("planner"),
    intent: jsonb("intent"),
    plan: jsonb("plan"),
    estimate: jsonb("estimate"),
    actual: jsonb("actual"),
    result: jsonb("result"),
    statusReason: text("status_reason"),
    dataSource: text("data_source"),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    createdAt: createdAt(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("workflows_user_idx").on(t.userId, t.createdAt), index("workflows_status_idx").on(t.status)],
);

export const workflowSteps = pgTable(
  "workflow_steps",
  {
    id: id(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    position: integer("position").notNull(),
    kind: text("kind", { enum: ["cmc", "listing", "validation", "synthesis"] }).notNull(),
    title: text("title").notNull(),
    listingId: text("listing_id"),
    versionId: text("version_id"),
    capabilityIds: jsonb("capability_ids").notNull(),
    dependsOn: jsonb("depends_on").notNull(),
    params: jsonb("params").notNull(),
    selection: jsonb("selection"),
    status: text("status", { enum: ["pending", "running", "succeeded", "failed", "skipped"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    estimatedCostAtomic: atomic("estimated_cost_atomic").notNull().default(sql`0`),
    actualCostAtomic: atomic("actual_cost_atomic").notNull().default(sql`0`),
    output: jsonb("output"),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("workflow_steps_key_uq").on(t.workflowId, t.key)],
);

export const executions = pgTable(
  "executions",
  {
    id: id(),
    workflowId: text("workflow_id").references(() => workflows.id, { onDelete: "cascade" }),
    stepId: text("step_id").references(() => workflowSteps.id, { onDelete: "cascade" }),
    benchmarkRunId: text("benchmark_run_id"),
    listingId: text("listing_id")
      .notNull()
      .references(() => listings.id),
    versionId: text("version_id")
      .notNull()
      .references(() => listingVersions.id),
    userId: text("user_id").references(() => users.id),
    context: text("context", { enum: ["workflow", "benchmark", "playground", "health"] }).notNull(),
    attempt: integer("attempt").notNull().default(1),
    status: text("status", {
      enum: ["running", "succeeded", "failed", "timeout", "invalid_output", "policy_violation"],
    }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    latencyMs: integer("latency_ms"),
    input: jsonb("input"),
    output: jsonb("output"),
    error: text("error"),
    validationSummary: jsonb("validation_summary"),
    completeness: real("completeness"),
    costAtomic: atomic("cost_atomic").notNull().default(sql`0`),
    toolCallCount: integer("tool_call_count").notNull().default(0),
  },
  (t) => [
    index("executions_version_idx").on(t.versionId, t.startedAt),
    index("executions_workflow_idx").on(t.workflowId),
    index("executions_status_idx").on(t.status),
  ],
);

export const toolCalls = pgTable(
  "tool_calls",
  {
    id: id(),
    workflowId: text("workflow_id"),
    executionId: text("execution_id"),
    userId: text("user_id"),
    provider: text("provider", {
      enum: ["cmc-pro", "cmc-public", "cmc-mcp", "cmc-x402", "fixture", "llm", "external"],
    }).notNull(),
    endpoint: text("endpoint").notNull(),
    params: jsonb("params").notNull(),
    ok: boolean("ok").notNull(),
    statusCode: integer("status_code"),
    errorCode: text("error_code"),
    error: text("error"),
    cacheHit: boolean("cache_hit").notNull().default(false),
    deduped: boolean("deduped").notNull().default(false),
    latencyMs: integer("latency_ms").notNull().default(0),
    creditCount: integer("credit_count").notNull().default(0),
    costAtomic: atomic("cost_atomic").notNull().default(sql`0`),
    sourceTimestamp: timestamp("source_timestamp", { withTimezone: true }),
    paymentIntentId: text("payment_intent_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("tool_calls_workflow_idx").on(t.workflowId),
    index("tool_calls_created_idx").on(t.createdAt),
    index("tool_calls_endpoint_idx").on(t.endpoint),
  ],
);

/** Normalized metric values used as validation references (not raw CMC payloads). */
export const dataEvidence = pgTable(
  "data_evidence",
  {
    id: id(),
    workflowId: text("workflow_id"),
    toolCallId: text("tool_call_id"),
    requestId: text("request_id").notNull(),
    assetKey: text("asset_key").notNull(),
    metric: text("metric").notNull(),
    value: text("value").notNull(),
    unit: text("unit").notNull(),
    sourceTimestamp: timestamp("source_timestamp", { withTimezone: true }),
    source: text("source").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("data_evidence_workflow_idx").on(t.workflowId)],
);

/* ───────────────────────────── Payments ───────────────────────────── */

export const budgetReservations = pgTable(
  "budget_reservations",
  {
    id: id(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    walletId: text("wallet_id")
      .notNull()
      .references(() => wallets.id),
    amountAtomic: atomic("amount_atomic").notNull(),
    consumedAtomic: atomic("consumed_atomic").notNull().default(sql`0`),
    releasedAtomic: atomic("released_atomic").notNull().default(sql`0`),
    status: text("status", { enum: ["active", "released"] }).notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("budget_reservations_workflow_uq").on(t.workflowId),
    check("budget_reservations_bounds", sql`${t.consumedAtomic} >= 0 AND ${t.consumedAtomic} + ${t.releasedAtomic} <= ${t.amountAtomic}`),
  ],
);

export const paymentIntents = pgTable(
  "payment_intents",
  {
    id: id(),
    idempotencyKey: text("idempotency_key").notNull(),
    userId: text("user_id").references(() => users.id),
    workflowId: text("workflow_id"),
    stepId: text("step_id"),
    executionId: text("execution_id"),
    listingId: text("listing_id"),
    category: text("category", { enum: ["marketplace_service", "cmc_data", "orchestration", "network"] }).notNull(),
    rail: text("rail", { enum: ["simulated", "x402-testnet", "cmc-x402", "internal"] }).notNull(),
    payee: text("payee").notNull(),
    payToAddress: text("pay_to_address"),
    amountAtomic: atomic("amount_atomic").notNull(),
    creatorShareAtomic: atomic("creator_share_atomic").notNull().default(sql`0`),
    platformFeeAtomic: atomic("platform_fee_atomic").notNull().default(sql`0`),
    status: text("status", {
      enum: ["quoted", "authorized", "submitted", "settled", "failed", "expired", "voided", "refund_pending", "refunded"],
    }).notNull(),
    requirements: jsonb("requirements"),
    authorizationNonce: text("authorization_nonce"),
    validBefore: timestamp("valid_before", { withTimezone: true }),
    failureReason: text("failure_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("payment_intents_idem_uq").on(t.idempotencyKey),
    uniqueIndex("payment_intents_nonce_uq").on(t.authorizationNonce),
    index("payment_intents_workflow_idx").on(t.workflowId),
    index("payment_intents_listing_idx").on(t.listingId),
    check("payment_intents_amount_nonneg", sql`${t.amountAtomic} >= 0`),
    check("payment_intents_split", sql`${t.creatorShareAtomic} + ${t.platformFeeAtomic} <= ${t.amountAtomic}`),
  ],
);

export const settlements = pgTable(
  "settlements",
  {
    id: id(),
    paymentIntentId: text("payment_intent_id")
      .notNull()
      .references(() => paymentIntents.id),
    rail: text("rail").notNull(),
    network: text("network").notNull(),
    txHash: text("tx_hash"),
    amountAtomic: atomic("amount_atomic").notNull(),
    status: text("status", { enum: ["settled", "failed"] }).notNull(),
    onChainVerified: boolean("on_chain_verified").notNull().default(false),
    verification: jsonb("verification"),
    settledAt: createdAt(),
  },
  (t) => [uniqueIndex("settlements_intent_uq").on(t.paymentIntentId)],
);

export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    paymentIntentId: text("payment_intent_id")
      .notNull()
      .references(() => paymentIntents.id),
    amountAtomic: atomic("amount_atomic").notNull(),
    reason: text("reason").notNull(),
    status: text("status", { enum: ["pending", "completed"] }).notNull(),
    createdAt: createdAt(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("refunds_intent_uq").on(t.paymentIntentId)],
);

/** Double-entry ledger for simulated balances and creator/platform revenue accounting. */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: id(),
    account: text("account").notNull(),
    deltaAtomic: atomic("delta_atomic").notNull(),
    paymentIntentId: text("payment_intent_id"),
    kind: text("kind").notNull(),
    memo: text("memo"),
    createdAt: createdAt(),
  },
  (t) => [index("ledger_entries_account_idx").on(t.account, t.createdAt)],
);

export const paymentReceipts = pgTable(
  "payment_receipts",
  {
    id: id(),
    workflowId: text("workflow_id")
      .notNull()
      .references(() => workflows.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    rail: text("rail").notNull(),
    simulated: boolean("simulated").notNull(),
    lines: jsonb("lines").notNull(),
    estimatedTotalAtomic: atomic("estimated_total_atomic").notNull(),
    chargedTotalAtomic: atomic("charged_total_atomic").notNull(),
    refundedTotalAtomic: atomic("refunded_total_atomic").notNull().default(sql`0`),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("payment_receipts_workflow_uq").on(t.workflowId)],
);

/* ───────────────────────────── Misc ───────────────────────────── */

export const savedWorkflows = pgTable(
  "saved_workflows",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    query: text("query").notNull(),
    preference: text("preference").notNull(),
    budgetAtomic: atomic("budget_atomic").notNull(),
    sourceWorkflowId: text("source_workflow_id"),
    createdAt: createdAt(),
  },
  (t) => [index("saved_workflows_user_idx").on(t.userId)],
);

export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: updatedAt(),
  updatedBy: text("updated_by"),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    actorType: text("actor_type", { enum: ["user", "admin", "system", "orchestrator", "agent"] }).notNull(),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    details: jsonb("details"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_created_idx").on(t.createdAt), index("audit_logs_target_idx").on(t.targetType, t.targetId)],
);
