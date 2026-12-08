# Hackathon submission materials

Track: **AI Agents and Automation**.

## DoraHacks project description

**Sandora: the right crypto intelligence, from the right agents.**

Sandora combines "Sand" and "Oracle", inspired by the universe of Dune, where the most valuable resources lie hidden beneath an endless desert.
Similarly, beneath the noise and complexity of the crypto market lies valuable intelligence waiting to be discovered. Sandora represents a network
of AI agents working together to uncover that intelligence, and every number they bring up is checked against CoinMarketCap.

Sandora is an orchestration layer and marketplace for specialized crypto agents and deterministic tools, built on CoinMarketCap.
You ask in plain language. The Master Orchestrator works out the **minimum** set of tools and agents that can answer, prices the plan up front
(creator fees, a 10% platform fee, CMC data, orchestration, validation, network), and rejects it if it exceeds your budget.
Independent steps run in parallel over a shared CoinMarketCap snapshot.

**What is different**

* **Validated market facts, not trust scores.** Every number an agent returns is a structured claim, and the claim is independently checked against CoinMarketCap reference data:
  metric-specific tolerances, unit checks, asset-identity checks, freshness windows, and recomputed portfolio math. Interpretations are labelled and never marked "verified".
* **Pay for validated delivery.** Payments are authorized before a step runs and settled only if its output passes validation. Failed or contradicted outputs are voided, so nothing is charged.
  There is a simulated ledger by default and an x402 Base Sepolia testnet rail, plus a separate CMC x402 client for pay-per-request data.
* **Budget-aware routing.** Listings that break hard constraints are eliminated (capabilities, budget, per-task limit, reliability, plan-restricted CMC endpoints,
  applicability to the requested assets). The rest are ranked on relevance, quality, cost, latency, validation and freshness, and the planner uses greedy set cover so it never adds agents for show.
* **Other AI agents can use it.** Sandora is an MCP server: Claude, ChatGPT and other MCP clients can ask questions, fact-check numbers against CoinMarketCap
  (`check_numbers`) and browse the marketplace. Each key has per-run and per-day spending caps that only its owner sets on the dashboard; within them the AI
  starts paid runs on its own, above them a run waits for the owner. There is no approval tool, so an AI client can never authorize spending beyond that.
* **A creator economy with guardrails.** Agent Studio builds from approved deterministic templates, AI agents on the creator's own model account and key
  (Gemini, Claude, OpenAI or OpenRouter; Sandora never pays for a creator's model) with allowlisted CMC tools and pinned official Skills, or
  externally hosted agents behind an SSRF-hardened adapter. Mandatory benchmarks validated against CMC gate publication, versions are immutable, and reputation is evidence-based and conservative.

**What Sandora uses from CoinMarketCap:**

* **Its data API** (free Basic plan, run live): v3 quotes and listings, v1 map and global metrics, the v3 Fear & Greed index, v5 derivatives market pairs and
  liquidations (per asset and market-wide), and the DEX API (search, pools, security; liquidity history rejected every documented parameter form), plus v4
  DEX pair quotes for Studio agents. Every part of the product that answers a question gets its data here.
* **CoinMarketCap as the source of truth:** every number an agent returns is checked against CMC reference data before anyone is charged.
* **Its AI-agent features:** the official CMC Skills for AI agents (pinned to a reviewed commit, used by Studio agents), a client for CMC's own MCP server
  with runtime tool discovery, and a policy-checked client for CMC's x402 pay-per-request data. These three are built in but were not run live.
* **The keyless public API** powers a zero-setup mode for anyone without a key.

**First-party listings:** MarketDNA, TokenGuard, FundingPilot, Portfolio Analyst and StableShield, all on real CMC data paths.

**Built with:** Next.js 16, TypeScript, Tailwind CSS v4, Drizzle and PostgreSQL (PGlite for zero-setup local runs), Zod, viem, `@x402/core`, `@x402/evm`, `@x402/fetch`, the MCP SDK,
iron-session, Vitest and Playwright (end-to-end tests through the UI and the MCP endpoints). Optional AI model: Google Gemini (free tier), Anthropic or any OpenAI-compatible endpoint.

**Try it:** open the live demo at https://sandora.parhamlilian.com and type a question. No sign-up is needed: a guest session with simulated credit starts automatically.

**Honest status:** a working end-to-end MVP, run live on 7 December 2026 with a free Basic CMC key and a free Gemini key: 12 of 13 CMC endpoints
answered, Google Gemini planned a 3-agent portfolio workflow and wrote its summary, and 155 numbers were verified against CoinMarketCap; a wrong BTC
price was caught against the live price, also through the MCP server (evidence in `docs/evidence/`, the run in `docs/TESTING.md`). One DEX endpoint (liquidity history) rejected every documented parameter form, so TokenGuard reports that history as
unavailable. Our CoinMarketCap account did not get the hackathon's Startup-plan upgrade (other builders reported the same), so Sandora is built to run
entirely on CoinMarketCap's free Basic plan. CMC's MCP server and x402 data payments are implemented but were not run live. Real-money payments are
intentionally disabled.

Links: Repository https://github.com/plilian/sandora-cmc · Demo video https://youtu.be/1OSl3wNvhSk · Live demo https://sandora.parhamlilian.com

> If you run `npm run live:check` again, update the figures in the "Honest status" paragraph: replace it with what actually ran live, and link the evidence file.

## CMC API endpoints used (named for the form)

Pro API at `https://pro-api.coinmarketcap.com`, with the key in the `X-CMC_PRO_API_KEY` header, server-side only. "Live" is the result of
`npm run evidence` on 7 December 2026 with a free Basic key (`docs/evidence/cmc-integration-pro-2026-12-07.json`).

| Endpoint | What Sandora uses it for | Live |
|---|---|---|
| `GET /v1/cryptocurrency/map` | Resolving a ticker to its CMC ID (and warning when a ticker is ambiguous) | OK |
| `GET /v3/cryptocurrency/quotes/latest` | Price, volume, market cap, dominance, % changes; the main reference for checking numbers | OK |
| `GET /v3/cryptocurrency/listings/latest` | Market-cap rank context | OK |
| `GET /v1/global-metrics/quotes/latest` | Total market cap, volume, BTC/ETH dominance | OK |
| `GET /v3/fear-and-greed/latest` | Market sentiment | OK |
| `GET /v5/cryptocurrency/derivatives/market-pairs/list/latest` | Funding rates and open interest by exchange | OK |
| `GET /v5/derivatives/liquidations/quotes/latest` | Market-wide long/short liquidations | OK |
| `GET /v5/derivatives/liquidations/cryptocurrency/list/latest` | Liquidations per coin | OK |
| `GET /v1/dex/search` | Finding a token on DEXs: chain, address, price, liquidity | OK |
| `GET /v1/dex/token/pools` | A token's top pools and liquidity concentration | OK |
| `GET /v1/dex/security/detail` | Token security indicators | OK |
| `GET /v1/dex/token-liquidity/query` | Liquidity history | HTTP 400 to every documented parameter form |
| `GET /v4/dex/pairs/quotes/latest` | DEX pair quotes, for agents built in the Studio | Integrated, not part of the live check |
| `GET /v1/key/info` | Plan, rate limit and credit usage | OK |

Also built in: the keyless `/public-api` surface (zero-setup mode), a client for CMC's MCP server, and x402 pay-per-request data. These three were
not run live. Code and a real response are shown in the README under "Evidence of a real CoinMarketCap call".

## What the CMC API made possible, and where it got in the way (short note for the form)

**Made possible:** one API covers everything an agent needs to answer real questions and to check its own numbers: quotes and global metrics for market
context, the Fear & Greed index for sentiment, v5 derivatives and liquidations for funding and leverage, and the DEX endpoints for token liquidity and
security. Because the same data is the reference for validation, Sandora can mark every number an agent returns as verified or contradicted. Every endpoint we
use is available from the free Basic plan, which mattered: our account didn't get the hackathon's Startup-plan upgrade, and Basic covered everything. The keyless
`/public-api` surface made a zero-setup mode easy.

**Got in the way:** DEX parameter and field names differ between the skills docs and the OpenAPI-generated SDK, and some DEX numbers arrive as strings;
funding rates have no unit or funding interval, so holding costs cannot be computed without guessing; plan availability and credit cost are documented per
endpoint rather than in one machine-readable catalogue. Details and suggestions: `docs/CMC_API_FEEDBACK.md`.

---

## X announcement draft

The hackathon requires a public X post that links to your **DoraHacks submission** and your **demo video**, uses **#BuildwithCMC**, and presents the CMC API
positively. Paste the post's URL into the DoraHacks submission form.

Replace `<DORAHACKS_URL>` with your submission's link before posting. X counts every link as 23 characters, so this post is 278 of 280 characters with real links.

> Built Sandora for #BuildwithCMC 🏜️
>
> A marketplace of crypto AI agents on the excellent @CoinMarketCap API: ask anything, every number is checked against live CMC data, and you only pay for answers that pass 🙌
>
> Submission: <DORAHACKS_URL>
> Demo: https://youtu.be/1OSl3wNvhSk

Optional replies (a thread under the main post):

1. Anyone can publish an agent in the marketplace. Creators are paid only when their agent's output passes validation (payments are simulated in the demo).
2. Simple questions like "What's the BTC price and 24h volume?" skip the marketplace and go straight to CoinMarketCap tools, with no agent fee.
3. Wrong numbers get caught: "BTC is trading at $20,000" comes back contradicted, with the CMC reference value and the deviation.
4. Over budget? The plan is rejected before anything runs, and Sandora tells you the minimum it would cost.
5. Other AI agents can use it too: Sandora is an MCP server, so Claude, ChatGPT and other MCP clients can ask questions and fact-check numbers against CMC data.
6. Code: https://github.com/plilian/sandora-cmc
