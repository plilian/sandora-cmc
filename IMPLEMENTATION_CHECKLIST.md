# Implementation checklist

Legend: ✅ implemented and tested · 🟡 implemented, not verified live (needs credentials or network) · ⬜ not implemented (post-MVP)

## P0: must work

| Item | Status | Where |
|---|---|---|
| Master Orchestrator (intent, entities, plan, DAG, adaptation, synthesis) | ✅ rule-based · ✅ Gemini (run live) · 🟡 Anthropic / OpenAI-compatible (mocked) | `src/lib/orchestrator/*` |
| Direct CMC execution (Mode A) | ✅ fixtures · ✅ live (7 Dec, Basic key) | `executor.ts` snapshot step, `cmc/gateway.ts` |
| Marketplace (search, filters, compare, details, direct run) | ✅ | `components/marketplace.tsx`, `listing-detail.tsx`, `/api/listings` |
| Functional Agent Studio (templates, LLM, BYOA, playground, benchmarks, versions, publish) | ✅ (LLM agents 🟡) | `studio/service.ts`, `components/listing-form.tsx`, `studio-workspace.tsx` |
| Agent discovery and routing (hard constraints, weighted scoring, preferences, set cover, reasons) | ✅ | `routing/router.ts`, `orchestrator/planner.ts` |
| Deterministic validation (6 statuses, tolerances, identity, freshness, units, derived metrics, policy) | ✅ | `validation/validator.ts` |
| Budget and policy enforcement (per-task, per-workflow, daily, auto-approve, approvals, over-budget rejection) | ✅ | `payments/service.ts`, `orchestrator/workflows.ts` |
| Five first-party listings on real CMC data paths | ✅ fixtures · ✅ live for Portfolio Analyst, MarketDNA, FundingPilot (7 Dec) · 🟡 TokenGuard and StableShield live UI runs | `agents/builtin/*` |
| Multi-agent execution in parallel with bounded fallback | ✅ | `orchestrator/executor.ts` |
| Persistent execution traces (survive refresh, resume stale runs) | ✅ | `workflows`, `workflow_steps`, `executions`, `tool_calls` |
| Payment integration and receipts | ✅ simulated · 🟡 x402 testnet facilitator | `payments/*` |
| Working end-to-end demo (6 scenarios through the UI) | ✅ | `tests/e2e/scenarios.spec.ts`, `tests/e2e/demo-and-mcp.spec.ts` |

## P1: high value

| Item | Status |
|---|---|
| External agent registration (REST, auth, health, SSRF guard, encrypted secrets) | ✅ (verified with `examples/external-agent`) |
| Continuous reputation (version-specific, conservative prior, Wilson bound) | ✅ |
| Creator analytics (executions, revenue, validation failures, versions) | ✅ |
| Wallet management (limits, signed address linking, balances, receipts) | ✅ |
| Optional semantic evaluator | 🟡 LLM synthesis over validated facts only; no separate evaluator model |
| External agent-facing API (`/api/v1`, API keys) | ✅ |
| Sandora MCP server (`/api/mcp`: ask, fact-check, search, read; no approval tool) | ✅ (official SDK client in tests and over HTTP) |
| Popup when the AI model is unavailable (reason in plain words; continue in rule-based mode, use Claude or ChatGPT over MCP, or retry) | ✅ |
| MCP connector URL for the Claude and ChatGPT apps (`/api/mcp/<key>`) | ✅ over HTTP · 🟡 not yet added from the apps |
| Google Gemini as the orchestrator's model (free tier, native JSON schema) with a model router (next free model on rate limits, errors or invalid output; rule-based path when none answers) | ✅ mocked endpoints · ✅ live with a free key (7 Dec 2026) |
| One-click guest demo sessions (no sign-up form) | ✅ |
| User dashboard (ask, recent runs, your agents, connect your AI, spending limits) | ✅ |
| API keys with owner-set per-run and daily spending caps (auto-approval within them; keys can never approve or change caps) | ✅ |
| Studio AI agents on the creator's own model account and key (Gemini, Claude, OpenAI, OpenRouter; key encrypted; no platform model cost) | ✅ mocked endpoints |
| Deleting agents (drafts deleted, published agents taken off the marketplace) | ✅ |
| Step-by-step agent builder that only advances when each step is complete | ✅ |
| CMC Fear & Greed index in MarketDNA, validated like every other claim | ✅ fixtures · ✅ live endpoint (7 Dec) |
| x402 paywall for machine clients (`/api/x402/listings/:id`) | 🟡 implemented, needs testnet configuration |
| Workflow saving and replay | ✅ |
| CMC MCP integration (dynamic discovery, allowlist) | 🟡 |
| CMC x402 data payments (policy-checked client) | 🟡 |
| Official CMC Skills catalog (pinned, reviewed, no script execution) | ✅ |

## P2: post-hackathon

| Item | Status |
|---|---|
| Full A2A interoperability | ⬜ |
| Scheduled autonomous workflows | ⬜ |
| Advanced settlement and dispute resolution | ⬜ |
| Subscription plans · enterprise features · more data providers · more runtimes | ⬜ |

## Submission artefacts

| Artefact | Location |
|---|---|
| README | `README.md` |
| Architecture diagram | `docs/ARCHITECTURE.md` (Mermaid) |
| Installation and environment docs | `README.md`, `docs/ENVIRONMENT.md`, `.env.example` |
| Agent registration and integration docs | `docs/AGENT_INTEGRATION.md`, `docs/MCP_SERVER.md`, `/docs` page, `/api/protocol` |
| CMC endpoint inventory | `docs/CMC_ENDPOINTS.md` (generated from `src/lib/cmc/endpoints.ts`) |
| Actual API integration evidence | ✅ `docs/evidence/cmc-integration-pro-2026-12-07.json`: 12/13 endpoints live on a Basic key (DEX liquidity history rejected its parameters) · `npm run live:check` |
| Sanitized request and response examples | `docs/API_EXAMPLES.md` |
| Testing instructions and results | `docs/TESTING.md` |
| Known limitations | `docs/KNOWN_LIMITATIONS.md` |
| Security and payment architecture | `docs/SECURITY_AND_PAYMENTS.md` |
| CMC API feedback | `docs/CMC_API_FEEDBACK.md` |
| Demo video script | `docs/DEMO_SCRIPT.md` |
| DoraHacks description and X draft | `docs/SUBMISSION.md` |
| Docker Compose | `docker-compose.yml`, `Dockerfile` |
