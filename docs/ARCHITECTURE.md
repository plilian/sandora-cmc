# Architecture

Sandora is a **modular monolith**: one Next.js 16 application with the backend organised as internal modules under `src/lib`.
There are no microservices, no message broker and no orchestration cluster. Workflow state is persisted, so long-running work
survives browser refreshes, and stale runs are resumed after a restart.

## System diagram

```mermaid
flowchart LR
  subgraph Clients
    U[Human user<br/>Workspace UI]
    A[External AI agent<br/>API key · /api/v1]
    C[MCP client e.g. Claude<br/>API key · /api/mcp]
    M[Machine client<br/>x402 paywall]
  end

  subgraph Sandora["Sandora (Next.js modular monolith)"]
    O[Master Orchestrator<br/>intent · entities · plan · synthesis]
    MS[Sandora MCP server<br/>ask · check_numbers · find_agents · get_workflow]
    subgraph Det[Deterministic core services]
      R[Registry & discovery]
      RT[Routing & optimization<br/>hard constraints · weighted scores · set cover]
      P[Risk & policy<br/>limits · approvals · allowlists]
      V[Validation & reputation<br/>claims vs CMC · benchmarks]
      PAY[Payment & settlement<br/>reservations · intents · ledger · receipts]
      GW[CMC Data Gateway<br/>cache · dedup · rate limit · backoff · usage]
    end
    X[DAG executor<br/>parallel steps · fallbacks · heartbeats]
    RUN[Agent runtime<br/>builtin · templates · LLM · external adapter]
    DB[(PostgreSQL / PGlite)]
  end

  subgraph CMC[CoinMarketCap]
    REST[Pro REST API]
    MCP[Official MCP server]
    X402C[x402 endpoints]
  end

  EXT[Creator-hosted agents<br/>HTTPS · sandora.agent.v1]
  FAC[x402 facilitator<br/>Base Sepolia]
  LLM[(LLM provider<br/>optional)]

  U --> O
  A --> O
  C --> MS --> O
  MS -->|check_numbers| V
  M --> RUN
  O --> RT --> R
  O --> P
  O --> X --> RUN
  RUN --> GW
  RUN -->|restricted egress| EXT
  X --> V --> GW
  X --> PAY --> FAC
  GW --> REST
  GW --> MCP
  GW -->|pay per request| X402C
  O -.structured outputs.-> LLM
  O & X & V & PAY & GW --> DB
```

Request flow (spec §4): **User / external agent → Master Orchestrator → deterministic execution layer → CMC tools and/or marketplace agents → validation → final response and payment receipt.**

## Modules

| Path | Responsibility |
|---|---|
| `src/lib/orchestrator/intent.ts` | Intent extraction. With an LLM, the output is schema-validated against `TaskIntentSchema`. Without one, or if the model fails, a deterministic parser fills the same schema, and the trace records which was used. |
| `src/lib/orchestrator/entities.ts` | Entity resolution: symbol → CMC ID via `/v1/cryptocurrency/map` (best-ranked active asset, with ambiguities recorded) and contract → token via `/v1/dex/search`. |
| `src/lib/orchestrator/planner.ts` | Picks the execution mode (direct, single or multi), builds the step DAG, makes the cost estimate (service, platform fee, CMC data, orchestration, validation, network), adds fallback headroom and rejects plans over budget. |
| `src/lib/routing/router.ts` | Hard-constraint elimination with recorded reasons, normalized preference-weighted scoring (30/25/20/10/10/5 by default) and greedy weighted set cover for the **minimum** number of listings. |
| `src/lib/orchestrator/executor.ts` | Durable DAG executor: shared CMC snapshot step, parallel listing steps (bounded concurrency), bounded retries and fallbacks, settle-or-void per step, synthesis and receipts. |
| `src/lib/agents/*` | `sandora.agent.v1` contract (Zod), runtime dispatcher, allowlisted toolbox, the five first-party listings, approved templates, LLM agents, and the external REST adapter. |
| `src/lib/cmc/*` | CMC Data Gateway (REST, keyless public, x402, fixtures), MCP client with tool discovery and an allowlist, x402 client, normalizers, endpoint inventory, Skills catalog. |
| `src/lib/validation/*` | Deterministic claim validation, reference snapshots, policy checks, completeness, benchmark suites and runner, evidence-based reputation. |
| `src/lib/payments/*` | Reservations, idempotent intents, settlement, void, refund, double-entry ledger, receipts, marketplace x402 (EIP-3009 signing, local and facilitator verification, on-chain receipt check). |
| `src/lib/studio/service.ts` | Agent Studio: drafts, immutable versions, playground, benchmarks, publish gate, external endpoint health. |
| `src/lib/llm/adapter.ts` | Structured-output adapter (Gemini, Anthropic, OpenAI-compatible) and **model router**: per-model call caps and cooldowns, fallback to the next model on rate limits, errors or invalid output, one overall time budget, and the rule-based path when no model answers. Traces record which model answered. |
| `src/lib/mcp/server.ts` | Sandora's own MCP server (Streamable HTTP, stateless): `ask_sandora`, `check_numbers`, `find_agents`, `get_workflow`. API-key auth, no approval tool. See [MCP_SERVER.md](MCP_SERVER.md). |
| `src/lib/security/*` | SSRF/egress guard (connect-time IP checks), AES-256-GCM secret encryption, rate limiting. |
| `src/app/api/**` | JSON route handlers: workspace, marketplace, studio, wallet, admin, guest sessions, `/api/v1` agent API, `/api/mcp` MCP server, x402 paywall. |
| `src/app/**/page.tsx` | Workspace, Marketplace, Listing detail, Studio, My agents, Activity and Wallet, Administration, Docs, Terms. |

## Lifecycle of a workflow

1. **Create** (`POST /api/workflows`): extract the intent, resolve entities against CMC, load active listings and the runtime capability matrix, build the plan.
2. **Decide** using policy: reject (infeasible or over budget), `needs_input`, auto-approve (below the user's threshold), or `awaiting_approval`. Exceeding the per-workflow limit needs an explicit override.
3. **Run** in the background: reserve the maximum budget (estimate plus bounded fallback headroom) atomically, then run step `s1` (shared CMC quote snapshot, which agents reuse through the cache), then the listing steps in parallel.
4. **Per listing step**: authorize an idempotent payment intent, then execute with timeout, tool allowlist and call ceiling. Parse the output strictly, then validate every claim.
   If delivery passes validation, settle. Otherwise void (nothing is charged), retry on transient errors, and fall back to the next candidate.
5. **Finalize**: deterministic or LLM synthesis from validated claims only. Release unused budget, then write the receipt, actual costs and audit log.

`GET /api/workflows/:id` returns the full trace: interpreted intent, plan with scores and rejected candidates, steps, executions (attempts and fallbacks),
CMC tool calls (endpoint, provider, cache hit or dedup, credits, latency, data timestamp), validation results, payment intents and settlements, and the receipt.
Model reasoning, secrets and auth headers are never stored.

## Data model

All entities required by spec §16 are implemented in `src/lib/db/schema.ts` (Drizzle; migration in `drizzle/0000_init.sql`):

users · creator_profiles · api_keys · wallets · spending_policies · capabilities · listings · listing_versions · agent_manifests (content-hashed) ·
listing_version_capabilities · cmc_tool_configs (pinned skill refs) · external_endpoints (encrypted secrets) · benchmark_suites · benchmark_runs ·
validation_results · reputation_snapshots · workflows · workflow_steps · executions · tool_calls · data_evidence · budget_reservations ·
payment_intents · settlements · refunds · ledger_entries · payment_receipts · saved_workflows · platform_settings · audit_logs

Integrity: foreign keys; unique constraints on idempotency keys, authorization nonces, `(listing, version)`, one reservation per workflow and one settlement per intent;
CHECK constraints keep `reserved ≤ balance`, keep reservation bounds and require `creator share + platform fee ≤ amount`. Money is stored as `bigint` atomic USDC units.
Versions are immutable once they leave draft, and executions reference the exact version ID, so editing an agent never rewrites history.

## Why these choices

* **Embedded Postgres (PGlite) by default** gives one-command local demos with real Postgres semantics. `DATABASE_URL` switches to node-postgres for deployments.
  The node-postgres path was exercised against a Postgres-protocol server during development (see TESTING.md).
* **Request-time rendering, not Cache Components**: every page depends on the session or on live workflow state.
* **The orchestrator is the only system-level AI agent.** Routing, policy, validation, payments and reputation are deterministic code. The model never authorizes payments,
  sets limits, changes reputation or sees keys.
