# Environment variables

All configuration is read and validated server-side in `src/lib/config.ts` (Zod). Invalid combinations fail fast at startup with a clear message.
A placeholder template is in [`.env.example`](../.env.example).

| Variable | Default | Notes |
|---|---|---|
| `APP_URL` | `http://localhost:3000` | Used for x402 resource URLs. An `https://` URL turns on Secure cookies. |
| `SESSION_SECRET` | dev default | **Required in production** (≥ 32 chars). |
| `SECRETS_ENCRYPTION_KEY` | `SESSION_SECRET` | HKDF input for AES-256-GCM encryption of external-agent secrets. |
| `ADMIN_EMAILS` | — | Comma-separated. Accounts created with these emails become administrators. |
| `DATABASE_URL` | — | PostgreSQL connection string. When unset, the embedded PGlite in `PGLITE_DATA_DIR` is used. |
| `DATABASE_POOL_MAX` | `10` | node-postgres pool size. |
| `PGLITE_DATA_DIR` | `./.data/pglite` | `memory://` for an ephemeral database. |
| `CMC_ACCESS_MODE` | `auto` | `auto` → `pro` with a key, else `x402` if enabled, else `fixtures`. Explicit: `pro`, `public`, `x402`, `fixtures`. |
| `CMC_PRO_API_KEY` | — | Pro API key (`X-CMC_PRO_API_KEY`). |
| `CMC_API_BASE_URL` / `CMC_PUBLIC_API_BASE_URL` | CMC defaults | |
| `CMC_TIMEOUT_MS` / `CMC_MAX_RETRIES` | `10000` / `2` | Retries apply to 429, 5xx, timeouts and network errors, with backoff. Daily and monthly quota errors are not retried. |
| `CMC_RATE_LIMIT_PER_MINUTE` | `30` | Client-side throttle. `0` disables it. |
| `CMC_CREDIT_COST_ATOMIC` | `0` | Accounting cost per CMC credit (USDC atomic units). |
| `CMC_FIXTURE_LATENCY_MS` | `0` | Fixtures mode only: delay added to every CMC call, to rehearse live latency in tests. |
| `CMC_CACHE_TTL_*_S` | 30 / 60 / 60 / 60 / 86400 | TTLs for the quotes, global, derivatives, DEX and map groups. |
| `CMC_MCP_ENABLED`, `CMC_MCP_URL`, `CMC_MCP_API_KEY` | off | MCP key defaults to the Pro key. |
| `CMC_X402_ENABLED`, `CMC_X402_PRIVATE_KEY` | off | **Base mainnet, real USDC.** |
| `CMC_X402_MAX_PER_REQUEST_ATOMIC` | `20000` | Requirements above this are refused before signing. |
| `CMC_X402_ALLOWED_PAY_TO` | — | Optional allowlist (lowercase addresses). |
| `CMC_X402_ESTIMATED_PRICE_ATOMIC` | `10000` | Estimate only. The real price comes from each 402 response. |
| `LLM_PROVIDER` | `auto` | `anthropic`, `openai`, `gemini` or `none`. `auto` picks the first key that is set: Anthropic, then OpenAI, then Gemini. |
| `GEMINI_API_KEY` / `GEMINI_BASE_URL` | — | Google Gemini (free API key from Google AI Studio). Uses `generateContent` with a native JSON schema. On Google's free tier, prompts may be used to improve Google's products. |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `LLM_MODEL` | — | The main model. `LLM_MODEL` is required for `openai`; defaults to `gemini-3.1-flash-lite` for `gemini` and `claude-sonnet-5-5` for `anthropic`. |
| `LLM_FALLBACK_MODELS` | free Gemini chain with `gemini`, otherwise none | Model router. Comma-separated models tried in order when the main model is rate-limited, cooling down, unavailable to the key, failing or returning invalid output; `model` uses the main provider, `provider:model` another provider (needs its key). `none` disables fallbacks. With Gemini and nothing set: `gemini-3.1-flash-lite`, `gemini-3-flash-preview`, `gemini-3.5-flash-lite`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`. `npm run llm:check` shows which ones your key can use. |
| `LLM_INPUT_COST_PER_MTOK_ATOMIC` / `LLM_OUTPUT_COST_PER_MTOK_ATOMIC` | 0 / 0 for Gemini, otherwise 3,000,000 / 15,000,000 | Used for orchestration cost estimates and charges. |
| `LLM_RATE_LIMIT_PER_MINUTE` | 8 for Gemini, otherwise no cap | Calls per minute to each model. Above the cap, or during a cooldown after a 429, a 5xx, a timeout or "model not found", the router moves to the next model; when every model is unavailable, Sandora uses its rule-based path instead of waiting. Set it to your free-tier limit (shown in Google AI Studio). |
| `LLM_TIMEOUT_MS` | 45000 | Total time budget for one structured call across all models the router tries. |
| `LLM_NARRATION_TIMEOUT_MS` | 8000 | Longest an AI agent's optional summary may take (always inside the agent's own time limit). When the model is slower, the agent answers with its deterministic summary. |
| `PAYMENT_MODE` | `simulated` | `testnet` requires `MARKETPLACE_TESTNET_PAYER_PRIVATE_KEY` and `PLATFORM_PAYOUT_ADDRESS`. `live` is refused. |
| `DEMO_GUEST_ACCESS` | `auto` | One-click guest sessions ("Try the demo"). `auto` turns them on only with simulated payments; `on` or `off` overrides. Guests get the simulated starting credit and the default spending policy, and cannot register externally hosted agents. |
| `COMMERCIAL_MONETIZATION_ENABLED` | `false` | Informational gate shown in the wallet and admin areas. Keep it off until licensing is confirmed. |
| `PLATFORM_FEE_BPS` | `1000` | 10% of the service price. |
| `SIMULATED_STARTING_CREDIT_ATOMIC` | `5000000` | $5 of simulated credit per new account. |
| `X402_FACILITATOR_URL` | `https://x402.org/facilitator` | |
| `MARKETPLACE_X402_NETWORK` | `eip155:84532` | Base Sepolia. |
| `BASE_SEPOLIA_RPC_URL` | `https://sepolia.base.org` | Used for the on-chain receipt check. |
| `EXTERNAL_AGENT_ALLOWED_DEV_ORIGINS` | — | e.g. `http://localhost:4010`. These origins are the only ones allowed over HTTP or private addresses. |
| `EXTERNAL_AGENT_TIMEOUT_MS` / `EXTERNAL_AGENT_MAX_RESPONSE_BYTES` | `15000` / `256000` | |
| `WORKFLOW_*` | see `.env.example` | Parallelism, step timeout, retries and the tool-call ceiling. |
| `SANDORA_SKIP_BOOT_TASKS` | — | `true` skips MCP discovery and first-party benchmarks at startup (tests). |
