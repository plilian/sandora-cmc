# Known limitations and remaining deployment steps

## Not verified in this build environment

| Area | Status |
|---|---|
| **Live CoinMarketCap REST** | **Run live on 7 December 2026** with a free Basic key from a developer machine (`npm run live:check`): 12 of 13 endpoints answered and the app ran end to end on live data (`docs/evidence/cmc-integration-pro-2026-12-07.json`). `/v1/dex/token-liquidity/query` rejected every documented parameter form with HTTP 400 (no credits): the gateway tries each form once, then stops calling it for 6 hours, and TokenGuard reports the liquidity history as unavailable. TokenGuard and StableShield have not yet been run through the UI on live data. |
| **CMC MCP** | Client implemented with the official MCP SDK (Streamable HTTP, `X-CMC-MCP-API-KEY`, `tools/list` discovery, allowlist). Not connected live. MCP tools are available to LLM agents. First-party agents use REST. |
| **CMC x402** | Policy-checked client using `@x402/core` + `@x402/evm` (reads the 402, then checks scheme, network, ceiling, allowlist and budget, then signs). Not executed live. It spends **real USDC on Base mainnet**, so it is disabled by default. |
| **Marketplace x402 testnet** | EIP-3009 signing and local signature verification are unit-tested. Facilitator `/verify` and `/settle` and the on-chain receipt check are implemented but were **not run** against `x402.org/facilitator` or Base Sepolia (no network access, no funded test wallet). |
| **LLM paths** | The Anthropic, OpenAI-compatible and Google Gemini structured-output adapters are implemented and tested against mocked endpoints. **Gemini was run live** on 7 December 2026 with a free key: it planned and summarized a portfolio workflow on live CoinMarketCap data (see [TESTING.md](TESTING.md)). The Anthropic and OpenAI-compatible adapters were not called live. |
| **MCP from the Claude and ChatGPT apps** | The connector URL is tested over HTTP against a production build and the live demo has an HTTPS address, but it has not yet been added from the apps themselves. |
| **Creator model keys** | Studio AI agents run on the creator's own key (Gemini, Anthropic, OpenAI or OpenRouter). The requests are tested against mocked endpoints; no creator agent has been run against a real provider yet. |
| **PostgreSQL** | Migrations and the node-postgres code path were exercised against a Postgres wire-protocol server (PGlite socket, single connection). The Docker Compose stack with PostgreSQL 17 was not started in the sandbox (no image registry access). |

## Functional limitations (by design for the MVP)

* **The rule-based intent parser** handles the documented request types (direct quotes, portfolio, market conditions, derivatives, token checks, stablecoins, screening and claim checks).
  Free-form phrasing outside those patterns works much better with an LLM configured.
* **Market quote capability via routing:** direct price questions are answered by CMC tools (Mode A), so listings that only offer `market.quote` are reached through
  direct marketplace execution or as part of broader capability sets.
* **Equal-weight assumption:** portfolio analysis without quantities uses equal USD weights, labels the assumption, and makes no valuation claims.
* **Holding cost:** FundingPilot never assumes funding intervals or fees. Holding cost appears only if the user supplies the interval, position size and holding period.
* **Stablecoin DEX liquidity** is looked up only for Ethereum deployments listed on CMC.
* **Background execution** runs in process. Deploy as a long-running Node server (`next start`, Docker), not on short-lived serverless functions. Stale runs are
  resumed when their trace is next opened (heartbeat older than 45 s).
* **Rate limiting** is in memory (single node). Use Redis or an equivalent before scaling horizontally.
* **Creator payouts** in testnet mode settle to the platform address. Creator shares are tracked in the ledger, and batch payouts are post-MVP.
  The direct-to-creator `payTo` field is recorded but not yet used.
* **Guest (demo) sessions** live only in the browser that created them (no password). Their runs, keys and drafts stay on the guest account; signing up
  creates a separate account rather than converting the guest one. Old guest accounts are not cleaned up automatically.
* **MCP connector URLs carry the API key** because the Claude and ChatGPT apps accept only OAuth or no authentication for custom servers. Use a separate,
  revocable key per app. Proper OAuth sign-in for connectors is post-MVP.
* **Gemini free tier:** request limits are low and not published as numbers (Google AI Studio shows them per project), and Google may use free-tier prompts to
  improve its products. Which models a key can use also varies: Google's model page says the 2.5 models stay available only to projects that used them before.
  The model router handles both: it moves to the next free model when one is rate-limited or unavailable, and uses the rule-based path only when none answers.
  The run page then shows a popup with the reason and the alternatives (continue, Claude or ChatGPT over MCP, retry). The popup covers intent extraction; if only the
  summary or narration step falls back, the result is labelled "deterministic synthesis" without a popup.
  With a real free key on 7 December 2026, two of the five models answered (3.5 Flash-Lite and 2.5 Flash-Lite); 3.1 Flash-Lite and 3 Flash Preview were
  busy (HTTP 503) and 2.5 Flash was not available to the key (404). Availability changes from day to day; `npm run llm:check` shows it for your key.
* **Google does not serve the Gemini API everywhere.** A server that cannot reach it (or is in a country Google does not serve) runs the rule-based
  orchestrator, labelled on every run. `GEMINI_BASE_URL` can point to a relay instead.
* **The MCP server is stateless** (JSON responses, no server-initiated notifications or progress streaming). Long runs return a workflow ID after
  `wait_seconds`, and the client polls with `get_workflow`.
* **A2A interoperability, scheduled workflows, disputes, subscriptions:** not implemented (spec P2).
* **The semantic evaluator** is limited to LLM synthesis over validated facts. A separate advisory evaluator model is not wired in.

## Remaining deployment steps

1. Set `SESSION_SECRET` (32+ chars), `APP_URL` (https), `ADMIN_EMAILS` and `DATABASE_URL` (managed PostgreSQL).
2. Add `CMC_PRO_API_KEY`, set `CMC_RATE_LIMIT_PER_MINUTE` to your plan's limit, and optionally set `CMC_MCP_ENABLED=true`.
   Our account did not get the hackathon's Startup-plan upgrade, so this project runs on a free **Basic** key (50 requests per minute, 15,000 credits per month).
   Keep `CMC_RATE_LIMIT_PER_MINUTE` at 45 or lower for the deployed demo. Every endpoint Sandora uses is available on Basic; trending lists (Startup and up) are not used.
3. Run `npm run live:check` (or just `npm run evidence`) and review `docs/evidence/*.json` (endpoints your plan restricts will show `FAIL`; the router excludes dependent listings automatically).
4. Optional: a model key. `GEMINI_API_KEY` is free from Google AI Studio (or use `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY` + `LLM_MODEL`). Run `npm run llm:check`.
5. Optional testnet payments: fund a Base Sepolia wallet with test USDC, then set `PAYMENT_MODE=testnet`, `MARKETPLACE_TESTNET_PAYER_PRIVATE_KEY` and `PLATFORM_PAYOUT_ADDRESS`.
6. `docker compose up --build`, or deploy the Dockerfile to any container host and put it behind HTTPS.
7. Before any real-money use, complete the CMC commercial licensing review and a security review, then design a live-payments path. `PAYMENT_MODE=live` is intentionally refused today.
