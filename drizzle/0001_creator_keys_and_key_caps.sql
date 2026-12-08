CREATE TABLE "model_credentials" (
	"version_id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"api_key_enc" text NOT NULL,
	"key_hint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "max_per_run_atomic" bigint;--> statement-breakpoint
ALTER TABLE "api_keys" ADD COLUMN "daily_cap_atomic" bigint;--> statement-breakpoint
ALTER TABLE "workflows" ADD COLUMN "api_key_id" text;--> statement-breakpoint
ALTER TABLE "model_credentials" ADD CONSTRAINT "model_credentials_version_id_listing_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."listing_versions"("id") ON DELETE cascade ON UPDATE no action;