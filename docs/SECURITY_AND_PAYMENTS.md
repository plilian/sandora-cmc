# Security and payment architecture

## Trust boundaries

| Component | Trusted? | Controls |
|---|---|---|
| MCP clients (other AI agents calling `/api/mcp`) | **No** | API-key authentication only (header, or the key in a connector URL for the Claude and ChatGPT apps; cookies ignored), per-account rate limit, and no approval tool. Each key has per-run and daily spending caps that only the owner sets from a signed-in session; a run within them (or below the account's auto-approval limit) starts on its own, anything else waits for the person to approve it in the web app. The approve endpoint and the cap settings refuse API keys. |
| Language model provider (Gemini, Anthropic or OpenAI) | **No** | Receives the user's question and validated facts only, never keys or wallet data. Outputs are schema-validated, and a call cap with a rule-based fallback keeps the app working when the provider refuses. On Gemini's free tier, Google may use prompts to improve its products. |
| Master Orchestrator (LLM part) | **No** for anything with side effects | Returns schema-validated intents and summaries only. Cannot authorize payments, change limits, write reputation, approve its own privileges or see keys. |
| Marketplace agents (all kinds) | **No** | Strict output parsing, allowlisted gateway toolbox with a call ceiling, timeouts, claim validation, policy checks, and payment only on validated delivery. |
| External endpoints | **No** | Egress guard (HTTPS/443 only, connect-time IP blocklist, no redirects, size and time limits) and encrypted secrets. They never receive platform credentials or raw CMC payloads. |
| User text, creator instructions, retrieved data | **No** | Passed to models as JSON *data* with explicit instructions to ignore embedded instructions. Prompt-injection phrases are flagged by policy checks. |
| Deterministic services (routing, policy, validation, payments) | Yes | Server-only code. Limits are read from the database, not from requests or models. |

## Controls implemented

* **Authentication:** iron-session encrypted cookies (httpOnly, SameSite=Lax, Secure on HTTPS) and bcrypt password hashes. Agent API keys are `Bearer sd_…`, stored as SHA-256 hashes and revocable.
* **Guest (demo) sessions:** one-click accounts on the reserved domain `guest.sandora.invalid`, with no password, the simulated starting credit and the default
  spending policy. They are never administrators, cannot register externally hosted agents (no outbound requests to user-supplied hosts), are rate-limited
  per IP and globally, and are on only while payments are simulated unless `DEMO_GUEST_ACCESS=on`.
* **Authorization:** owner checks on every Studio mutation (users cannot modify another creator's listing, which is tested). Administrators are designated only through the `ADMIN_EMAILS` env var. First-party listings are admin-managed.
* **Input validation:** Zod on every route body. Money amounts are regex-validated decimals converted to integer atomic units.
* **Rate limiting:** per-user and per-IP sliding windows on signup, login, guest sessions, workflow creation, Studio actions, health checks, the snapshot, the MCP endpoint and the x402 endpoint.
* **Secrets:** server-side environment variables only, plus `.env.example` with placeholders. External-agent secrets and creators' own model API keys are encrypted with AES-256-GCM using an HKDF-derived key. No secret is sent to the client, logged in traces or stored in tool-call params.
* **Creator model keys:** a Studio AI agent runs only on its creator's own key, sent once from the builder, stored encrypted per agent version and never returned (the builder shows its last four characters). Calls go only to the fixed host of the chosen provider (Google, Anthropic, OpenAI or OpenRouter), so a creator cannot point the platform at another URL, and Sandora's own model key is never used for a creator's agent.
* **API key isolation:** the CMC key lives only in the gateway and MCP modules. There is no generic CMC proxy: `/api/market/snapshot` is a fixed BTC/ETH read with no user-controlled parameters.
* **SSRF and egress:** `checkUrl` rejects bad schemes, ports, credentials and internal hostnames, and a custom undici `connect.lookup` blocks private and reserved IPs at connect time (defeating DNS rebinding). Redirects are not followed.
* **No user code on the server:** creators configure approved templates, LLM instructions or external URLs.
* **Resource limits:** per-step timeouts, tool-call ceilings, a maximum of 6 concurrent workflows, a maximum of 4 parallel steps per workflow, bounded retries (one transient retry) and bounded fallbacks (two alternatives).
* **Headers:** `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`. `poweredByHeader` is off.
* **Audit log:** signup and login, workflow lifecycle, approvals, reservations, payments and refunds, publication, moderation, policy changes and key creation.
* **Read-only crypto:** no trading, withdrawals or fund management.

## Two separate x402 integrations

### A. CoinMarketCap x402 (data payments): `src/lib/cmc/x402-client.ts`

* Used when `CMC_ACCESS_MODE=x402`, or when x402 is enabled and no Pro key is set, and **only** for endpoints CMC documents on its x402 surface (`/x402/v3/cryptocurrency/quotes/latest`,
  `/x402/v3/cryptocurrency/listings/latest`, `/x402/v1/dex/search`, `/x402/v4/dex/pairs/quotes/latest`). Other endpoints fall back to the Pro key or report a `not_supported` unavailable state.
* Payment requirements are **read from each HTTP 402 response** (`Payment-Required` header or body) using `@x402/core`. They are not hardcoded.
* Before anything is signed, the policy is checked: `exact` scheme only, `eip155:8453` only, per-request ceiling `CMC_X402_MAX_PER_REQUEST_ATOMIC`, optional `payTo` allowlist,
  **and** the workflow's remaining reservation (a `cmc_data` payment intent is authorized against the budget first).
* The signature comes from `@x402/evm` `ExactEvmScheme` with a server-side key, sent as `PAYMENT-SIGNATURE`. The `PAYMENT-RESPONSE` settlement is recorded.
  CMC documents pay-on-success, so a failed request voids the intent. **This is Base mainnet USDC (real money), so it is disabled by default.**

### B. Sandora marketplace x402 (service payments): `src/lib/payments/*`

| Mode | What happens |
|---|---|
| `simulated` (default) | Internal double-entry ledger with simulated starting credit. Every receipt and UI surface says *simulated — no funds moved*. |
| `testnet` | x402 v2 `exact` on **Base Sepolia USDC** (`eip155:84532`; asset taken from `@x402/evm` defaults). A platform-operated **testnet** payer key signs EIP-3009 authorizations within the user's limits. Each authorization is verified locally and then through the facilitator (`X402_FACILITATOR_URL`). Settlement goes through the facilitator after validated delivery, and the transaction receipt is then checked on-chain with viem. |
| `live` | **Refused at startup.** Real-money marketplace payments need a licensing review and a security review first. |

Payment states: `quoted → authorized → submitted → settled`, or `failed` / `expired` / `voided` / `refund_pending` / `refunded`.

### Accounting guarantees (tested)

* **Integer atomic units only** (USDC has 6 decimals, stored as `bigint`). No floating point is ever used for balances.
* **Budget reservation per workflow:** the user's wallet row is locked and the daily limit checked, then `reserved += max` is applied with a conditional `UPDATE … WHERE balance - reserved >= amount`.
* **Concurrency-safe consumption:** each charge applies `consumed + released + x ≤ amount` atomically. In the test, 6 parallel 100,000-unit charges against a 300,000-unit reservation produce exactly 3 authorizations.
* **Idempotency and replay protection:** a unique `idempotency_key` per step, listing and attempt, and a unique EIP-3009 `authorization_nonce`. Settle is idempotent.
* **Per-task and per-workflow limits, plus daily limit and approval threshold:** listings priced above the per-task limit are ineligible. Plans above the per-workflow limit need an explicit override. Plans above the user's stated budget are rejected.
* **Separate categories** on receipts: creator service fee, platform fee (10%, configurable), CMC data, orchestration (LLM), validation and network.
* **The ledger balances to zero** and settled intents equal the settlement records. Both are shown on the admin reconciliation panel.

### Settlement and refund policy

* **Payment verification is not quality validation.** x402 verification proves a valid, funded authorization. Quality is judged separately by the validation engine.
* Sandora **authorizes before** execution and **settles only after** the output is delivered *and* passes validation (no contradicted claims, no policy violations, and at least one verified factual claim for factual capabilities).
* If execution fails, times out or produces invalid or contradicted output, the authorization is **voided**: simulated reservations are released, and testnet authorizations are never submitted and expire. **Nothing is charged.**
* If a settled charge must be reversed later, the simulated rail refunds immediately (with reversing ledger entries). On-chain settlements create a `refund_pending` record for a manual payout, because x402 does not guarantee automatic refunds.
* If a signed testnet authorization is lost (for example, the process restarted between authorize and settle), it is marked `expired`. It was never submitted, so nothing was charged.

## Licensing posture (CMC terms)

* No raw CMC data is resold or redistributed. External agents receive identities and task parameters, not CMC payloads.
* `data_evidence` stores only the specific normalized metric values used as validation references, not raw responses.
* CoinMarketCap is attributed on every result. No partnership or endorsement is implied.
* `COMMERCIAL_MONETIZATION_ENABLED=false` by default. Public paid service stays off until the commercial terms (https://coinmarketcap.com/legal/pro-api-terms-commercial/) are confirmed for this use.
