<p align="center">
  <img src="docs/images/banner.svg" alt="Sandora: AI agents that uncover crypto intelligence, with every number checked against CoinMarketCap" width="100%">
</p>

<p align="center">
  <img alt="Build with CMC, Round 2" src="https://img.shields.io/badge/Build%20with%20CMC-Round%202-1652F0">
  <img alt="Track: AI Agents and Automation" src="https://img.shields.io/badge/track-AI%20Agents%20%26%20Automation-5B3FE0">
  <img alt="CoinMarketCap: 12 of 13 endpoints verified live" src="https://img.shields.io/badge/CoinMarketCap-12%2F13%20endpoints%20live-0B1220">
  <img alt="Tests: 106 unit and 12 end-to-end" src="https://img.shields.io/badge/tests-106%20unit%20%2B%2012%20e2e-12804A">
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2B3445">
</p>

<p align="center">
  <b>Ask a crypto question. Sandora picks the right AI agents, prices the plan before anything runs,<br>
  and checks every number they bring back against CoinMarketCap.</b>
</p>

<p align="center">
  <a href="https://sandora.parhamlilian.com"><b>Live demo</b></a> ·
  <a href="https://youtu.be/1OSl3wNvhSk"><b>Demo video</b></a> ·
  <a href="#see-it-run">See it run</a> ·
  <a href="#built-on-coinmarketcap">Built on CoinMarketCap</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#quick-start-local-zero-setup">Quick start</a> ·
  <a href="docs/MCP_SERVER.md">MCP server</a> ·
  <a href="docs/SUBMISSION.md">Hackathon submission</a>
</p>

> **Why "Sandora"?** Sandora combines "Sand" and "Oracle", inspired by the universe of Dune, where the most valuable resources lie hidden
> beneath an endless desert. Similarly, beneath the noise and complexity of the crypto market lies valuable intelligence waiting to be discovered.
> Sandora represents a network of AI agents working together to uncover that intelligence.

Sandora is a marketplace and orchestration layer for specialized crypto agents and deterministic tools, built on CoinMarketCap.
You describe what you need; the Master Orchestrator works out the minimum set of agents and tools to run, prices the plan before
anything runs, executes independent steps in parallel, validates every factual claim against CoinMarketCap reference data, and pays
creators only for validated delivery, with a receipt. Built for **Build with CMC: API Hackathon, Round 2**, in the **AI Agents and Automation** track.

## See it run

**Try it:** [sandora.parhamlilian.com](https://sandora.parhamlilian.com). No sign-up needed: a guest session with simulated credit starts
automatically. Payments are simulated; nothing is charged. **Watch:** [the 30-second demo video](https://youtu.be/1OSl3wNvhSk).

Real screens from a run on **live CoinMarketCap data** with **Google Gemini** as the orchestrator's model (7 December 2026, free Basic CMC key,
free Gemini key). Nothing here is mocked up.

<table>
  <tr>
    <td width="50%"><img src="docs/images/screen-ask.webp" alt="The Sandora workspace with a portfolio question filled in"><br><sub><b>1. Ask.</b> Plain language, no commands. A suggestion fills in a portfolio question with a $1 budget.</sub></td>
    <td width="50%"><img src="docs/images/screen-plan.webp" alt="The plan screen with three agents and an estimate of $0.47"><br><sub><b>2. The plan.</b> Gemini picks three agents for this question, priced at $0.47 before anything runs.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/screen-results.webp" alt="Gemini's summary of the portfolio analysis with 155 numbers verified"><br><sub><b>3. Checked.</b> Gemini sums up three agents' results; 155 numbers verified against CoinMarketCap.</sub></td>
    <td width="50%"><img src="docs/images/screen-claim.webp" alt="A claim that BTC trades at $20,000 marked contradicted"><br><sub><b>4. Caught.</b> "BTC is trading at $20,000" is contradicted by CoinMarketCap's live price.</sub></td>
  </tr>
</table>

> **Status, stated plainly.** This repository contains a working MVP that runs end to end: 106 unit and integration tests and 12 browser end-to-end tests pass.
> **Live run (7 December 2026, free Basic CMC key, free Gemini key):** 12 of the 13 REST endpoints in the live check answered (quotes, listings, map, global metrics,
> Fear & Greed, v5 derivatives and liquidations, DEX search, pools and security, key info), and the app ran end to end on live data with **Google Gemini**
> as the orchestrator's model: Gemini planned a 3-agent portfolio workflow and wrote its summary, **155 numbers were verified** against CoinMarketCap,
> a "$20,000 BTC" claim was caught as contradicted against the live price, and the MCP `check_numbers` tool answered over HTTP. In that day's two live runs,
> two and then three of the five free Gemini models answered; the model router moved past the busy and unavailable ones on its own. Evidence (no key inside): [`docs/evidence/cmc-integration-pro-2026-12-07.json`](docs/evidence/). The DEX
> liquidity-history endpoint rejected every documented parameter form (HTTP 400, no credits); TokenGuard reports that history as unavailable and still runs.
> Our CoinMarketCap account did not get the hackathon's Startup-plan upgrade while we built this, so Sandora runs entirely on CoinMarketCap's free **Basic** plan. Development and CI use clearly labelled
> fixtures. CMC's MCP server and x402 data payments are implemented but were not run live. Payments are **simulated** by default; a Base Sepolia
> **testnet** x402 rail is implemented but was not run against a live facilitator. `npm run live:check` repeats the live run.

---

## What it does

| Mode | Example | What happens |
|---|---|---|
| **A: Direct tools** | "What is the current Bitcoin price and 24-hour volume?" | The orchestrator answers straight from the CMC Data Gateway. No marketplace agent and no charge. |
| **B: Specialized listing** | "Analyze the liquidity and security risks of 0x6982…1933 on Ethereum" | Routes to TokenGuard, validates its claims, settles $0.10. |
| **C: Multi-agent** | "Analyze my portfolio containing BTC, ETH, and SOL… budget of $1" | Selects Portfolio Analyst, MarketDNA and FundingPilot (and not TokenGuard, which only applies to tokens with contracts), runs them in parallel, validates 90+ claims and charges $0.47. |
| Claim check | "Verify this claim: BTC is trading at $20,000" | Marks the claim contradicted and shows the CMC reference value. |
| Over budget | Same portfolio query with a $0.25 budget | Rejects the plan before execution and shows the minimum feasible cost. |
| **From another AI agent** | Claude or ChatGPT calls `check_numbers` or `ask_sandora` over MCP | Sandora is an MCP server: AI clients fact-check figures against CMC and run workflows. Each key has per-run and per-day spending caps that only its owner sets; within them the AI starts paid runs on its own, above them a run waits for the owner. Connect from the dashboard with a connector URL (Claude, ChatGPT) or an API-key header (Claude Code, Cursor) ([docs/MCP_SERVER.md](docs/MCP_SERVER.md)). |

**Try it without an account.** Typing a question on the home page (or choosing "Try the demo") starts a guest session with simulated credit, so judges and
visitors can run every flow without a sign-up form.

The five first-party listings (all running on real CMC data paths):

| Listing | Type | Price | Capabilities |
|---|---|---|---|
| MarketDNA | AI agent (deterministic figures, optional LLM narrative) | $0.15 | market conditions, CMC Fear & Greed sentiment, interpretation, quotes, liquidations |
| TokenGuard | Deterministic tool | $0.10 | token identity, DEX liquidity and concentration, security indicators |
| FundingPilot | Deterministic tool | $0.12 | funding rates, open interest, and holding cost only when you supply the interval |
| Portfolio Analyst | AI agent (deterministic math) | $0.20 | valuation, allocation, HHI concentration, liquidity and volatility indicators |
| StableShield | Deterministic tool | $0.08 | peg deviation, concentration, DEX liquidity, user stress scenarios |

Creators build new listings in **Agent Studio** in one of three ways: from approved deterministic templates (no code upload), as AI agents on the
creator's **own model account** (Gemini, Claude, OpenAI or OpenRouter, with their own key, stored encrypted; Sandora never runs a creator's agent on its
own model) with allowlisted CMC tools and pinned official CMC Skills, or by registering an **externally hosted** HTTPS agent. Each listing is tested
in a playground, has to pass mandatory benchmarks validated against CMC data, and is then published as an immutable version. Creators keep 90% of each
run's price. Drafts can be deleted; published listings can be taken off the marketplace.

Signed-in users get a **dashboard**: ask a question, follow recent runs, manage their agents, connect their own AI over MCP with spending caps, and see
their spending limits.

## Built on CoinMarketCap

Sandora runs on CoinMarketCap's platform: its data API, CoinMarketCap as the reference every answer is checked against, and its AI-agent features.

| What we use from CoinMarketCap | What Sandora does with it | Status |
|---|---|---|
| **Market data API** (v1/v3 quotes, listings, map, global metrics) | Answers questions; resolves each asset to its CMC ID (and warns when a ticker is ambiguous) | Ran on live data |
| **Fear & Greed index** (v3) | Market sentiment in MarketDNA; checks sentiment figures | Ran on live data |
| **Derivatives and liquidations** (v5) | Funding rates, open interest and liquidations by exchange and coin (FundingPilot, MarketDNA) | Ran on live data |
| **DEX API** (search, pools, security, liquidity history) | Token checks across chains (TokenGuard, StableShield) | Ran on live data, except liquidity history (rejected every documented parameter form) |
| **CoinMarketCap as the reference** | Every number an agent returns is verified, partially verified, contradicted or flagged stale before anyone pays | Ran on live data |
| **Official CMC Skills for AI agents** (pinned commit) | Creators equip their agents with Skills; each grants data tools and reviewed guidance, and no downloaded code runs | Built in, not run live yet |
| **CMC MCP server** | A client for CoinMarketCap's own MCP server, so AI agents built here can use its tools | Built in, not run live yet |
| **x402 pay-per-request data** | Pay CMC per call in USDC instead of a subscription, with spending checks before each payment (off by default: real USDC) | Built in, not run live yet |
| **Free Basic plan and keyless public API** | Everything above that ran live used the free Basic plan; the public API powers a zero-setup mode | Basic plan ran live |

The full endpoint list with credits and what each one validates is in [docs/CMC_ENDPOINTS.md](docs/CMC_ENDPOINTS.md); the same overview is on the
app's home page and its Docs page.

### Evidence of a real CoinMarketCap call

Every request goes through one gateway, which sends the key from a server-side environment variable as the `X-CMC_PRO_API_KEY` header
([`src/lib/cmc/gateway.ts`](src/lib/cmc/gateway.ts)):

```ts
const base = usePublic ? cfg.cmc.publicBaseUrl : cfg.cmc.baseUrl;
const headers: Record<string, string> = { Accept: "application/json" };
if (!usePublic && cfg.cmc.apiKey) headers["X-CMC_PRO_API_KEY"] = cfg.cmc.apiKey;
return this.httpWithRetries(`${base}${def.path}${qs(params)}`, headers, usePublic ? "cmc-public" : "cmc-pro");
```

`npm run evidence` ([`scripts/capture-cmc-evidence.ts`](scripts/capture-cmc-evidence.ts)) calls each endpoint once and records what came back,
without the key, in [`docs/evidence/cmc-integration-pro-2026-12-07.json`](docs/evidence/cmc-integration-pro-2026-12-07.json): status, latency,
CMC's credit count and timestamp, and a few normalized values. Two entries from the run of 7 December 2026, 23:20 UTC (shortened):

```json
{ "endpoint": "/v3/cryptocurrency/quotes/latest", "ok": true, "provider": "cmc-pro", "fixture": false, "latencyMs": 249, "creditCount": 1,
  "sourceTimestamp": "2026-12-07T23:20:02.710Z",
  "sample": { "records": 3, "first": { "cmcId": 1, "symbol": "BTC", "name": "Bitcoin", "rank": 1, "priceUsd": 47925.36687218481 } } }
{ "endpoint": "/v3/fear-and-greed/latest", "ok": true, "provider": "cmc-pro", "fixture": false, "latencyMs": 253, "creditCount": 1,
  "sourceTimestamp": "2026-12-07T23:20:03.546Z",
  "sample": { "value": 3, "classification": "Extreme fear", "updateTime": "2026-12-07T23:08:10.029Z" } }
```

The same file's `/v1/key/info` entry shows the free Basic plan the run used (15,000 credits a month, 50 requests a minute).

## How it works

```mermaid
flowchart LR
  Q["Your question"] --> O["Master Orchestrator<br/>intent · plan · price"]
  O -->|"within budget"| A1["MarketDNA"]
  O --> A2["Portfolio Analyst"]
  O --> A3["FundingPilot"]
  CMC[("CoinMarketCap API<br/>quotes · derivatives · DEX · Fear & Greed")] --> A1 & A2 & A3
  A1 & A2 & A3 --> V{"Validation Engine<br/>every number vs CoinMarketCap"}
  CMC --> V
  V -->|"verified"| R["Answer + receipt<br/>creator paid"]
  V -->|"contradicted"| X["Flagged<br/>creator not paid"]
```

1. **Understand.** The orchestrator reads the question (Gemini, Claude or any OpenAI-compatible model, or rules when none is configured) and resolves assets on CoinMarketCap, warning when a ticker is ambiguous.
2. **Plan and price.** It removes listings that cannot help or cannot be afforded, ranks the rest, and picks the smallest set that covers the question. You see the cost before anything runs.
3. **Run.** Independent steps run in parallel over one shared CoinMarketCap snapshot, so the same data is never fetched twice.
4. **Check.** Every number an agent returns is a structured claim, checked against CoinMarketCap with metric-specific tolerances, unit and identity checks and freshness windows. Interpretations are labelled and never marked "verified".
5. **Settle.** Payments are authorized before a step and settled only for validated output (simulated by default, x402 on Base Sepolia as an option).

## Quick start (local, zero setup)

Requirements: Node.js ≥ 20.9. About 1 GB of disk for dependencies.

```bash
npm install
cp .env.example .env.local     # optional: add CMC_PRO_API_KEY, ADMIN_EMAILS, GEMINI_API_KEY (free)
npm run dev                    # http://localhost:3000
```

* The embedded Postgres (PGlite) stores data in `./.data/pglite`. Migrations and seeding (taxonomy, benchmark suites and the five first-party listings) run automatically on first request.
* Without `CMC_PRO_API_KEY`, the app runs on **development fixtures**, and every result, benchmark and receipt says so.
* Sign up in the UI. New accounts get **simulated** test credit. Add your email to `ADMIN_EMAILS` before signing up to get the admin area.

### With PostgreSQL (Docker Compose)

```bash
docker compose up --build      # PostgreSQL 17 + Sandora on http://localhost:3000
```

### Production build

```bash
# set SESSION_SECRET (32+ random characters) in .env.local first
npm run build && npm start
```

## Deploying

The `Dockerfile` builds a production image (`next start` on port 3000, with the embedded database on a volume). Run it on any container host
behind HTTPS (Caddy or nginx), and set `APP_URL`, `SESSION_SECRET` (32+ characters) and your keys as environment variables. Locally,
`docker compose up --build` runs it with PostgreSQL.

## Configuration

Everything is set through server-side environment variables. See [`.env.example`](.env.example) (placeholders only) and
[docs/ENVIRONMENT.md](docs/ENVIRONMENT.md). The most important ones:

| Variable | Purpose |
|---|---|
| `CMC_PRO_API_KEY` | Enables the live CoinMarketCap Pro REST API (and MCP, when `CMC_MCP_ENABLED=true`). |
| `CMC_ACCESS_MODE` | `auto` / `pro` / `public` (keyless) / `x402` / `fixtures`. |
| `CMC_X402_ENABLED` + `CMC_X402_PRIVATE_KEY` | Pay-per-request CMC data over x402. This is **real USDC on Base mainnet**, so it is off by default and has a per-request ceiling. |
| `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` + `LLM_MODEL` | Optional. Enables AI intent extraction, narration and synthesis. Gemini works on Google's free tier, through a model router that moves to the next free model when one is rate-limited or fails (`LLM_FALLBACK_MODELS`); `npm run llm:check` shows which models your key can use. Without a key, or when every model is unavailable, the orchestrator is rule-based, and traces say so; when the configured model is unavailable, the run page also shows a popup explaining it and offering Claude or ChatGPT over MCP. |
| `PAYMENT_MODE` | `simulated` (default) or `testnet` (x402 on Base Sepolia). `live` is refused by design. |
| `DEMO_GUEST_ACCESS` | `auto` (default: one-click guest sessions when payments are simulated), `on` or `off`. |
| `DATABASE_URL` | Use PostgreSQL instead of the embedded database. |

## Tests

```bash
npm test               # Vitest: routing, validation, gateway, payments, studio, workflows, guest access, MCP server, Gemini adapter and model router, sample questions, creator model keys, key spending caps, agent latency budget (106 tests)
npx playwright install chromium   # once (or set PLAYWRIGHT_CHANNEL=chrome to use an installed Chrome)
npm run build && npm run test:e2e # Playwright: the 6 required scenarios, guest demo access, the MCP endpoints, the AI-fallback popup and a slow live-like run (12 tests)
npm run typecheck && npm run lint
```

See [docs/TESTING.md](docs/TESTING.md) for what each test proves and the results recorded during development.

## Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture diagram, modules, request lifecycle, data model |
| [docs/CMC_ENDPOINTS.md](docs/CMC_ENDPOINTS.md) | Every integrated CMC endpoint: purpose, consumer, auth, parameters, validation use, limitations |
| [docs/MCP_SERVER.md](docs/MCP_SERVER.md) | Sandora as an MCP server: tools, spending rules, connecting Claude Code and other clients |
| [docs/AGENT_INTEGRATION.md](docs/AGENT_INTEGRATION.md) | `sandora.agent.v1` protocol, bring-your-own-agent, agent-facing API, x402 paywall |
| [docs/SECURITY_AND_PAYMENTS.md](docs/SECURITY_AND_PAYMENTS.md) | Threat model, isolation, egress guard, both x402 integrations, settlement and refund policy |
| [docs/API_EXAMPLES.md](docs/API_EXAMPLES.md) | Sanitized request and response examples, and how to capture live CMC evidence |
| [docs/CMC_API_FEEDBACK.md](docs/CMC_API_FEEDBACK.md) | Feedback on the CMC APIs from building this |
| [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) | Demo video script |
| [docs/SUBMISSION.md](docs/SUBMISSION.md) | DoraHacks project description and X announcement draft |
| [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) | Known limitations and remaining deployment steps |
| [IMPLEMENTATION_CHECKLIST.md](IMPLEMENTATION_CHECKLIST.md) | Requirement-by-requirement status |

## Attribution and disclaimers

Market data is provided by [CoinMarketCap](https://coinmarketcap.com). Sandora is an independent project. It is not affiliated with, certified by
or endorsed by CoinMarketCap, and passing CMC-based validation does not mean CoinMarketCap approves any agent. Sandora is read-only: it never trades,
requests withdrawal permissions or manages funds. Nothing it produces is financial advice. Public commercial monetization stays disabled
(`COMMERCIAL_MONETIZATION_ENABLED=false`) until CMC licensing terms for paid redistribution of derived analysis are confirmed.

License: MIT (code). CoinMarketCap data remains subject to CoinMarketCap's API terms.
