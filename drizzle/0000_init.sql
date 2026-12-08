CREATE TABLE "agent_manifests" (
	"version_id" text PRIMARY KEY NOT NULL,
	"manifest" jsonb NOT NULL,
	"input_schema" jsonb NOT NULL,
	"output_schema" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "benchmark_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"version_id" text NOT NULL,
	"status" text NOT NULL,
	"triggered_by" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"suites" jsonb NOT NULL,
	"checks" jsonb NOT NULL,
	"accuracy" real,
	"completeness" real,
	"avg_latency_ms" integer,
	"total_cost_atomic" bigint DEFAULT 0 NOT NULL,
	"data_source" text NOT NULL,
	"mandatory_passed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "benchmark_suites" (
	"id" text PRIMARY KEY NOT NULL,
	"capability_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"version" text NOT NULL,
	"tasks" jsonb NOT NULL,
	"mandatory" boolean DEFAULT true NOT NULL,
	"pass_threshold" real NOT NULL
);
--> statement-breakpoint
CREATE TABLE "budget_reservations" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text NOT NULL,
	"user_id" text NOT NULL,
	"wallet_id" text NOT NULL,
	"amount_atomic" bigint NOT NULL,
	"consumed_atomic" bigint DEFAULT 0 NOT NULL,
	"released_atomic" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_reservations_bounds" CHECK ("budget_reservations"."consumed_atomic" >= 0 AND "budget_reservations"."consumed_atomic" + "budget_reservations"."released_atomic" <= "budget_reservations"."amount_atomic")
);
--> statement-breakpoint
CREATE TABLE "capabilities" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"factual" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cmc_tool_configs" (
	"id" text PRIMARY KEY NOT NULL,
	"version_id" text NOT NULL,
	"tool_id" text NOT NULL,
	"kind" text NOT NULL,
	"pinned_ref" text
);
--> statement-breakpoint
CREATE TABLE "creator_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"bio" text,
	"payout_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "data_evidence" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text,
	"tool_call_id" text,
	"request_id" text NOT NULL,
	"asset_key" text NOT NULL,
	"metric" text NOT NULL,
	"value" text NOT NULL,
	"unit" text NOT NULL,
	"source_timestamp" timestamp with time zone,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "executions" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text,
	"step_id" text,
	"benchmark_run_id" text,
	"listing_id" text NOT NULL,
	"version_id" text NOT NULL,
	"user_id" text,
	"context" text NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"latency_ms" integer,
	"input" jsonb,
	"output" jsonb,
	"error" text,
	"validation_summary" jsonb,
	"completeness" real,
	"cost_atomic" bigint DEFAULT 0 NOT NULL,
	"tool_call_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "external_endpoints" (
	"version_id" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"auth_type" text NOT NULL,
	"auth_header_name" text,
	"auth_secret_enc" text,
	"health_status" text DEFAULT 'unknown' NOT NULL,
	"last_health_at" timestamp with time zone,
	"last_health_detail" text
);
--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"account" text NOT NULL,
	"delta_atomic" bigint NOT NULL,
	"payment_intent_id" text,
	"kind" text NOT NULL,
	"memo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "listing_version_capabilities" (
	"version_id" text NOT NULL,
	"capability_id" text NOT NULL,
	CONSTRAINT "listing_version_capabilities_version_id_capability_id_pk" PRIMARY KEY("version_id","capability_id")
);
--> statement-breakpoint
CREATE TABLE "listing_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"listing_id" text NOT NULL,
	"version" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"execution_kind" text NOT NULL,
	"price_atomic" bigint NOT NULL,
	"expected_latency_ms" integer NOT NULL,
	"payout_address" text,
	"changelog" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"rejection_reason" text,
	CONSTRAINT "listing_versions_price_nonneg" CHECK ("listing_versions"."price_atomic" >= 0)
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"id" text PRIMARY KEY NOT NULL,
	"creator_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"type" text NOT NULL,
	"category" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"first_party" boolean DEFAULT false NOT NULL,
	"current_version_id" text,
	"status_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_intents" (
	"id" text PRIMARY KEY NOT NULL,
	"idempotency_key" text NOT NULL,
	"user_id" text,
	"workflow_id" text,
	"step_id" text,
	"execution_id" text,
	"listing_id" text,
	"category" text NOT NULL,
	"rail" text NOT NULL,
	"payee" text NOT NULL,
	"pay_to_address" text,
	"amount_atomic" bigint NOT NULL,
	"creator_share_atomic" bigint DEFAULT 0 NOT NULL,
	"platform_fee_atomic" bigint DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"requirements" jsonb,
	"authorization_nonce" text,
	"valid_before" timestamp with time zone,
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_intents_amount_nonneg" CHECK ("payment_intents"."amount_atomic" >= 0),
	CONSTRAINT "payment_intents_split" CHECK ("payment_intents"."creator_share_atomic" + "payment_intents"."platform_fee_atomic" <= "payment_intents"."amount_atomic")
);
--> statement-breakpoint
CREATE TABLE "payment_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text NOT NULL,
	"user_id" text NOT NULL,
	"rail" text NOT NULL,
	"simulated" boolean NOT NULL,
	"lines" jsonb NOT NULL,
	"estimated_total_atomic" bigint NOT NULL,
	"charged_total_atomic" bigint NOT NULL,
	"refunded_total_atomic" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" text PRIMARY KEY NOT NULL,
	"payment_intent_id" text NOT NULL,
	"amount_atomic" bigint NOT NULL,
	"reason" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "reputation_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"version_id" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sample_size" integer NOT NULL,
	"success_rate" real,
	"validation_pass_rate" real,
	"benchmark_accuracy" real,
	"completeness" real,
	"p50_latency_ms" integer,
	"cost_consistency" real,
	"policy_violations" integer DEFAULT 0 NOT NULL,
	"score" real NOT NULL,
	"confidence" real NOT NULL,
	"inputs" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "saved_workflows" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"query" text NOT NULL,
	"preference" text NOT NULL,
	"budget_atomic" bigint NOT NULL,
	"source_workflow_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" text PRIMARY KEY NOT NULL,
	"payment_intent_id" text NOT NULL,
	"rail" text NOT NULL,
	"network" text NOT NULL,
	"tx_hash" text,
	"amount_atomic" bigint NOT NULL,
	"status" text NOT NULL,
	"on_chain_verified" boolean DEFAULT false NOT NULL,
	"verification" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "spending_policies" (
	"user_id" text PRIMARY KEY NOT NULL,
	"max_per_task_atomic" bigint NOT NULL,
	"max_per_workflow_atomic" bigint NOT NULL,
	"daily_limit_atomic" bigint NOT NULL,
	"auto_approve_below_atomic" bigint NOT NULL,
	"require_approval_always" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tool_calls" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text,
	"execution_id" text,
	"user_id" text,
	"provider" text NOT NULL,
	"endpoint" text NOT NULL,
	"params" jsonb NOT NULL,
	"ok" boolean NOT NULL,
	"status_code" integer,
	"error_code" text,
	"error" text,
	"cache_hit" boolean DEFAULT false NOT NULL,
	"deduped" boolean DEFAULT false NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"credit_count" integer DEFAULT 0 NOT NULL,
	"cost_atomic" bigint DEFAULT 0 NOT NULL,
	"source_timestamp" timestamp with time zone,
	"payment_intent_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text,
	"role" text DEFAULT 'user' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "validation_results" (
	"id" text PRIMARY KEY NOT NULL,
	"execution_id" text,
	"benchmark_run_id" text,
	"workflow_id" text,
	"version_id" text,
	"claim_id" text,
	"asset_key" text,
	"metric" text,
	"claimed_value" text,
	"unit" text,
	"status" text NOT NULL,
	"reason" text NOT NULL,
	"reference_value" text,
	"reference_timestamp" timestamp with time zone,
	"reference_request_id" text,
	"deviation" real,
	"tolerance" real,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"rail" text NOT NULL,
	"network" text NOT NULL,
	"connected_address" text,
	"balance_atomic" bigint DEFAULT 0 NOT NULL,
	"reserved_atomic" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallets_reserved_nonneg" CHECK ("wallets"."reserved_atomic" >= 0),
	CONSTRAINT "wallets_balance_nonneg" CHECK ("wallets"."balance_atomic" >= 0),
	CONSTRAINT "wallets_reserved_le_balance" CHECK ("wallets"."reserved_atomic" <= "wallets"."balance_atomic")
);
--> statement-breakpoint
CREATE TABLE "workflow_steps" (
	"id" text PRIMARY KEY NOT NULL,
	"workflow_id" text NOT NULL,
	"key" text NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"listing_id" text,
	"version_id" text,
	"capability_ids" jsonb NOT NULL,
	"depends_on" jsonb NOT NULL,
	"params" jsonb NOT NULL,
	"selection" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"estimated_cost_atomic" bigint DEFAULT 0 NOT NULL,
	"actual_cost_atomic" bigint DEFAULT 0 NOT NULL,
	"output" jsonb,
	"error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "workflows" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"query" text NOT NULL,
	"preference" text NOT NULL,
	"budget_atomic" bigint NOT NULL,
	"origin" text DEFAULT 'workspace' NOT NULL,
	"pinned_listing_id" text,
	"mode" text,
	"status" text NOT NULL,
	"planner" text,
	"intent" jsonb,
	"plan" jsonb,
	"estimate" jsonb,
	"actual" jsonb,
	"result" jsonb,
	"status_reason" text,
	"data_source" text,
	"heartbeat_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "agent_manifests" ADD CONSTRAINT "agent_manifests_version_id_listing_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."listing_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmark_runs" ADD CONSTRAINT "benchmark_runs_version_id_listing_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."listing_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmark_runs" ADD CONSTRAINT "benchmark_runs_triggered_by_users_id_fk" FOREIGN KEY ("triggered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benchmark_suites" ADD CONSTRAINT "benchmark_suites_capability_id_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."capabilities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_reservations" ADD CONSTRAINT "budget_reservations_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_reservations" ADD CONSTRAINT "budget_reservations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_reservations" ADD CONSTRAINT "budget_reservations_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cmc_tool_configs" ADD CONSTRAINT "cmc_tool_configs_version_id_listing_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."listing_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_profiles" ADD CONSTRAINT "creator_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_step_id_workflow_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."workflow_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_version_id_listing_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."listing_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_endpoints" ADD CONSTRAINT "external_endpoints_version_id_listing_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."listing_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_version_capabilities" ADD CONSTRAINT "listing_version_capabilities_version_id_listing_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."listing_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_version_capabilities" ADD CONSTRAINT "listing_version_capabilities_capability_id_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."capabilities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_versions" ADD CONSTRAINT "listing_versions_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_intents" ADD CONSTRAINT "payment_intents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_intent_id_payment_intents_id_fk" FOREIGN KEY ("payment_intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reputation_snapshots" ADD CONSTRAINT "reputation_snapshots_version_id_listing_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."listing_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_workflows" ADD CONSTRAINT "saved_workflows_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_payment_intent_id_payment_intents_id_fk" FOREIGN KEY ("payment_intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spending_policies" ADD CONSTRAINT "spending_policies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_steps" ADD CONSTRAINT "workflow_steps_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_hash_uq" ON "api_keys" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX "api_keys_user_idx" ON "api_keys" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_target_idx" ON "audit_logs" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "benchmark_runs_version_idx" ON "benchmark_runs" USING btree ("version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "budget_reservations_workflow_uq" ON "budget_reservations" USING btree ("workflow_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cmc_tool_configs_uq" ON "cmc_tool_configs" USING btree ("version_id","tool_id");--> statement-breakpoint
CREATE INDEX "data_evidence_workflow_idx" ON "data_evidence" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "executions_version_idx" ON "executions" USING btree ("version_id","started_at");--> statement-breakpoint
CREATE INDEX "executions_workflow_idx" ON "executions" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "executions_status_idx" ON "executions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ledger_entries_account_idx" ON "ledger_entries" USING btree ("account","created_at");--> statement-breakpoint
CREATE INDEX "lvc_capability_idx" ON "listing_version_capabilities" USING btree ("capability_id");--> statement-breakpoint
CREATE UNIQUE INDEX "listing_versions_listing_version_uq" ON "listing_versions" USING btree ("listing_id","version");--> statement-breakpoint
CREATE INDEX "listing_versions_status_idx" ON "listing_versions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "listings_status_idx" ON "listings" USING btree ("status");--> statement-breakpoint
CREATE INDEX "listings_category_idx" ON "listings" USING btree ("category");--> statement-breakpoint
CREATE INDEX "listings_creator_idx" ON "listings" USING btree ("creator_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_intents_idem_uq" ON "payment_intents" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_intents_nonce_uq" ON "payment_intents" USING btree ("authorization_nonce");--> statement-breakpoint
CREATE INDEX "payment_intents_workflow_idx" ON "payment_intents" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "payment_intents_listing_idx" ON "payment_intents" USING btree ("listing_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_receipts_workflow_uq" ON "payment_receipts" USING btree ("workflow_id");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_intent_uq" ON "refunds" USING btree ("payment_intent_id");--> statement-breakpoint
CREATE INDEX "reputation_snapshots_version_idx" ON "reputation_snapshots" USING btree ("version_id","computed_at");--> statement-breakpoint
CREATE INDEX "saved_workflows_user_idx" ON "saved_workflows" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "settlements_intent_uq" ON "settlements" USING btree ("payment_intent_id");--> statement-breakpoint
CREATE INDEX "tool_calls_workflow_idx" ON "tool_calls" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "tool_calls_created_idx" ON "tool_calls" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "tool_calls_endpoint_idx" ON "tool_calls" USING btree ("endpoint");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_uq" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "validation_results_execution_idx" ON "validation_results" USING btree ("execution_id");--> statement-breakpoint
CREATE INDEX "validation_results_version_idx" ON "validation_results" USING btree ("version_id");--> statement-breakpoint
CREATE INDEX "validation_results_status_idx" ON "validation_results" USING btree ("status");--> statement-breakpoint
CREATE INDEX "validation_results_workflow_idx" ON "validation_results" USING btree ("workflow_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_user_uq" ON "wallets" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_steps_key_uq" ON "workflow_steps" USING btree ("workflow_id","key");--> statement-breakpoint
CREATE INDEX "workflows_user_idx" ON "workflows" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "workflows_status_idx" ON "workflows" USING btree ("status");