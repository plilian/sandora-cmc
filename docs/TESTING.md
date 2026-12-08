# Testing

## Commands

```bash
npm test                      # Vitest unit + integration (embedded Postgres in memory, CMC fixtures)
npm run build && npm run test:e2e   # Playwright against `next start` with a fresh database
npm run typecheck && npm run lint
npm run live:check            # on a machine that can reach CoinMarketCap: evidence for every endpoint + the app on live data
```

`npm run live:check` reads `CMC_PRO_API_KEY` from `.env.local` (on the first run, `npm run live:check -- --key YOUR_KEY` writes it there; git ignores that file). It runs `npm run evidence` (written to `docs/evidence/`, never the key), starts the app on
port 3123 with its own database, runs the portfolio workflow and a claim check through the real UI, calls the MCP `check_numbers` tool, and saves
screenshots and the page facts to `live-check/` (git-ignored). It uses the installed Edge or Chrome, so no browser download is needed.

Playwright needs a browser: run `npx playwright install chromium` once, or set `PLAYWRIGHT_CHANNEL=chrome` to use an installed Google Chrome.

## Results recorded during development (6 December 2026)

* `vitest run`: **15 files, 106 tests passed** (later runs added the guest-access, MCP server, Fear & Greed, Gemini adapter, model router, DEX liquidity parameter-fallback, repeated-503 cooldown, echoed-conclusion, portfolio-without-DEX-check, hanging-model, start-up re-check, home-page sample question, creator model key, agent deletion, API-key spending cap and latency-budget tests).
* `playwright test`: **12 passed** (the 6 required scenarios, a slow-run regression (a third app instance whose fixtures answer with 400 ms of live-like latency, so the run is still executing when the page refreshes after approval), admin restriction, guest demo access from the home and sign-in pages, the MCP endpoints over HTTP,
  and the AI-fallback popup against a second app instance whose Gemini endpoint is a local mock that always answers 429), in about 31 s against a production build.
* The MCP endpoints were also exercised over real HTTP with the official MCP SDK client against `next start`: with an API-key header
  (initialize, `tools/list`, `ask_sandora`, `find_agents`) and through the connector URL with no header (initialize, `tools/list`, `check_numbers`).
* `npm run llm:check` was run without a key (clear message) and with a placeholder Gemini key (the router's model chain is listed and each model is tried;
  the requests could not leave the sandbox). It was later run against Google's API with a real key: see the Gemini live run below.
* `tsc --noEmit` and `eslint`: clean.
* The PostgreSQL driver path (`DATABASE_URL`, node-postgres) for the payments, workflows and studio suites (**18 tests passed**) ran against a Postgres wire-protocol server
  (`@electric-sql/pglite-socket`, single connection). It was not run against a PostgreSQL server binary.

The runs above used **development fixtures**: CMC hosts are unreachable from the build sandbox.

## Live run (7 December 2026, 15:54 UTC, free Basic key, `npm run live:check` on the developer's machine)

* `npm run evidence`: **12 of 13 endpoints OK** in `pro` mode (v1 map, v3 quotes and listings, global metrics, Fear & Greed, v5 derivatives market pairs,
  liquidations total and by crypto, DEX search, pools and security, key info), 10 credits. `/v1/dex/token-liquidity/query` answered HTTP 400 "Parameter error"
  to all five documented parameter forms. Output: `docs/evidence/cmc-integration-pro-2026-12-07.json` (no key inside).
* The app on live data: the portfolio workflow (FundingPilot, Portfolio Analyst, MarketDNA) completed with **3 validated results and 155 verified claims**; the claim
  check "BTC is trading at $20,000" was **contradicted** against CoinMarketCap's $47,759.84 (58.124% off); MCP `check_numbers` returned the same verdict over HTTP.
* The first live run found a bug the fixtures hid: after "Approve & run" the run page stopped refreshing while the run was still executing. It is fixed, and
  `tests/e2e/slow-run.spec.ts` now covers it with live-like latency (it fails on the old code).

## Live run with Gemini (7 December 2026, 19:22 UTC, free Basic CMC key, free Gemini key)

* `npm run llm:check`: **2 of 5 free models answered the key**: Gemini 3.5 Flash-Lite and 2.5 Flash-Lite. Gemini 3.1 Flash-Lite and 3 Flash Preview
  answered HTTP 503 (Google's "high demand"), and Gemini 2.5 Flash answered 404 for this key. Intent extraction through the router succeeded on the fallback model.
* The app on live CoinMarketCap data with Gemini as the orchestrator's model: Gemini 3.5 Flash-Lite planned the portfolio workflow (Portfolio Analyst,
  FundingPilot, MarketDNA), the run **completed with 155 verified claims**, and Gemini 3.1 Flash-Lite wrote the summary. The claim check "BTC is trading at
  $20,000" was **contradicted** against CoinMarketCap's $47,576.9 (57.963% off), and MCP `check_numbers` returned the same verdict over HTTP.
  `npm run evidence` again gave 12 of 13 endpoints OK.
* The Gemini runs found four problems the mocks had not, all fixed with tests:
  * The model sometimes repeated an agent's own conclusions, so the results page listed them twice. Repeated points are now dropped and the model is
    told not to repeat them (`gemini.test.ts`, including a portfolio workflow end to end).
  * For a portfolio of native coins, the model asked for an on-chain DEX token check that cannot apply, so the run ended "partial". The rule the
    rule-based parser already had now applies to the model's plan too (`gemini.test.ts`).
  * With the first two models busy, planning took 24 s because each call tried them again. A model that keeps failing now sits out longer each time,
    and no single model may use more than 12 s while others are left to try (`gemini.test.ts`); later plans took 5 to 15 s.
  * `npm run live:check` waited for a fixed headline that the model rewrites. It now waits for the result block.
* On the hosted server, the start-up benchmarks paused both AI agents: a slow model made their optional AI summary run past the agents' own time
  limit. The summary now has its own short budget inside that limit (the agent answers with its deterministic summary when the model is slow),
  the final summary call is capped at 15 s, and a listing paused at start-up is benchmarked again at the next start and comes back when it passes
  (`gemini.test.ts` "lets an AI agent answer in time…", which fails on the old code, and `bootstrap.test.ts`).
* After the next deploy (7 December, 21:50 UTC) Portfolio Analyst came back, but MarketDNA was paused again: every answer was right (accuracy 1),
  yet two quote tasks took 8.7 s and 9.2 s against its 7.5 s latency limit. The summary's budget was bounded by the 20 s hard timeout, not by that
  limit. It now has to end inside the latency limit as well (`latency-budget.test.ts`: a model that never answers; it fails on the old code with
  8,023 ms against 7,500 ms).

## Live run on the deployed version (7 December 2026, 23:20 UTC, free Basic CMC key, free Gemini key)

* Same code as the hosted demo, after the dashboard, creator-key, key-cap and latency-budget changes. `npm run llm:check`: 3 of 5 free models
  answered (Gemini 3.1 Flash-Lite, 3 Flash Preview, 3.5 Flash-Lite). `npm run evidence`: 12 of 13 endpoints OK, as before.
* Gemini 3.1 Flash-Lite planned the portfolio workflow (MarketDNA, Portfolio Analyst, FundingPilot, $0.47 estimated); the run **completed with
  155 verified claims** and Gemini 3.5 Flash-Lite wrote the summary. The README's first three screens come from this run.
* The claim check again **contradicted** "BTC is trading at $20,000" (CoinMarketCap $47,964.85, 58.303% off), and MCP `check_numbers` agreed. By
  then the free Gemini key had hit its usage limits, so that run read the question with the built-in rules and said so in the model popup.
  The README's claim screen therefore stays the one from the 19:24 UTC run.
* On the hosted demo all five first-party agents passed their start-up benchmarks after the latency-budget fix (MarketDNA at 23:22 UTC).

## Coverage map (spec §18)

| Requirement | Test |
|---|---|
| Direct queries use CMC tools without unnecessary agents | `workflows.test.ts` "answers a direct BTC query…" · E2E 1 |
| Specialized queries select compatible listings | `workflows.test.ts` "runs a specialized paid tool (TokenGuard)…" · E2E 2 |
| Complex queries generate valid multi-step workflows | `workflows.test.ts` "plans and executes the multi-agent portfolio workflow…" · `intent.test.ts` · E2E 3 |
| Budget limits eliminate unaffordable candidates | `routing.test.ts` "eliminates candidates the budget cannot afford" · `workflows.test.ts` over-budget · E2E 6 |
| Agent failure triggers a bounded fallback | `workflows.test.ts` "falls back to another listing… without charging" |
| Duplicate data requests are deduplicated | `gateway.test.ts` "caches responses and de-duplicates…" · `workflows.test.ts` cache-hit assertion |
| Correct claims pass validation | `validator.test.ts` "verifies a correct price claim" |
| Incorrect prices are detected | `validator.test.ts` "detects an incorrect price" · E2E 5 |
| Wrong asset identities are detected | `validator.test.ts` "detects a wrong asset identity" |
| Stale data is flagged | `validator.test.ts` "flags stale data" |
| Invalid schemas are rejected | `validator.test.ts` unit inconsistency · runtime `AgentOutputSchema` (`invalid_output`) · `studio.test.ts` static checks |
| Unsupported analytical claims are not marked verified | `validator.test.ts` "never marks unsupported analytical metrics as verified" |
| Temporary API failure ≠ agent inaccuracy | `validator.test.ts` "distinguishes temporary API failure…" (`validation_unavailable`) |
| Creator can create, test, benchmark, publish | `studio.test.ts` first test · E2E 4 |
| Failed mandatory benchmarks prevent publication | `studio.test.ts` "blocks publication when mandatory benchmarks fail" |
| Published agents are discoverable | `studio.test.ts` (orchestrator plan includes the new listing) · E2E 4 |
| New versions preserve historical records | `studio.test.ts` "keeps historical versions immutable…" |
| Unauthorized users cannot modify another creator's listing | `studio.test.ts` "prevents users from modifying another creator's listing" |
| Unauthorized payments are rejected | `payments.test.ts` "rejects charges without an authorized budget reservation" |
| Budget limits cannot be bypassed | `payments.test.ts` balance reservation · planner over-budget rejection |
| Concurrent tasks cannot overspend | `payments.test.ts` "prevents concurrent tasks from overspending the reservation" |
| Duplicate payment attempts are prevented | `payments.test.ts` "prevents duplicate payments with idempotency keys" |
| Receipts match actual settlements | `payments.test.ts` "settles, voids and refunds with receipts that match the ledger" |
| Failed executions follow the refund policy | `payments.test.ts` (void → not charged; refund reverses the ledger) · fallback test |
| Simulated payments never presented as real | `payments.test.ts` (`simulated: true` on every line) · E2E 3 asserts the "Simulated payments — no funds moved" label |
| x402 signing and tamper detection | `payments.test.ts` "signs x402 EIP-3009 authorizations server-side and rejects tampering" |
| SSRF protection | `routing.test.ts` egress guard tests · `studio.test.ts` private-endpoint rejection |
| Fear & Greed index is normalized and validated | `gateway.test.ts` "normalizes the CMC Fear & Greed index" · `validator.test.ts` Fear & Greed claims · `workflows.test.ts` MarketDNA sentiment claim verified |
| Visitors can try the product without signing up | `guest.test.ts` (credit, no password login, reserved domain, no external endpoints) · E2E "a visitor can ask a question without signing up" |
| Gemini adapter: request shape, schema conversion, schema-rejection retry, thinking off for 2.5 Flash | `gemini.test.ts` (mocked `generateContent`) |
| Model router: next model on 429 (and cooldown), 404, invalid output and call cap; a model that keeps answering 503 sits out longer each time; cross-provider fallback priced per provider; rules only when every model fails; workflows complete either way and record which model planned them | `gemini.test.ts` "model router" |
| Every home-page sample question is answered by agents or CMC tools with nothing reported unavailable, rule-based and with a model that adds capabilities no agent serves | `samples.test.ts` |
| Studio AI agents run on the creator's own model key: the key is required, stored encrypted, never sent back, used for every model call instead of the platform's, and adds no platform model cost; free-text models and malformed keys are refused | `creator-and-keys.test.ts` |
| Drafts can be deleted for good; published agents are taken off the marketplace instead; only the owner can delete | `creator-and-keys.test.ts` |
| An API key's owner-set caps decide auto-approval: within the per-run and daily caps a run starts on its own, past the daily cap it waits; a key can neither approve a run nor change its own caps | `creator-and-keys.test.ts` · E2E MCP test (approve and cap change with a key → 403) |
| A hanging model never makes an AI agent miss its time limit: the agent answers with its deterministic summary | `gemini.test.ts` "lets an AI agent answer in time…" (portfolio workflow end to end) |
| A first-party listing paused by a failed start-up benchmark is checked again at the next start; one paused by an admin stays paused | `bootstrap.test.ts` |
| AI agent summaries never repeat a conclusion: points the model echoes from the deterministic analysis are dropped (same tickers and numbers, nearly the same words), new ones are kept | `gemini.test.ts` "drops AI conclusions…" and "shows each conclusion once…" (portfolio workflow end to end) |
| When every AI model fails, the run completes in rule-based mode and a popup explains why and offers continue / Claude / ChatGPT / retry | `gemini.test.ts` (`modelStatus`, failure classification) · E2E `model-fallback.spec.ts` (popup, links, shown once per run, reopen from the notice, Esc) |
| Connector URL for the Claude and ChatGPT apps | E2E MCP test (works without a header, unknown key → 401, revoked key → 401) |
| MCP clients can use Sandora and cannot approve spending | `mcp.test.ts` (official SDK client: tools, direct answer, approval rule, fact checks, search, account isolation) · E2E MCP over HTTP (401 without key or with cookie only) |
