# Demo video script (≈ 4 minutes)

**Setup before recording**

```bash
# .env.local
CMC_PRO_API_KEY=<key>                     # live data, so the "Development fixtures" badge disappears
GEMINI_API_KEY=<key>                      # optional, free from Google AI Studio: AI intent extraction and summaries
SESSION_SECRET=<32+ random characters>
ADMIN_EMAILS=you@example.com
EXTERNAL_AGENT_ALLOWED_DEV_ORIGINS=http://localhost:4010
```

```bash
npm run llm:check                         # optional: shows which free Gemini models your key can use (one small call each)
npm run build && npm start
```

Sign up as `you@example.com`, or skip sign-up: typing a question on the home page starts a guest session with simulated credit (this is what judges will see).
Before recording, open the Marketplace once so the first-party benchmarks have run. For the MCP segment, create an API key under dashboard → Connect your AI and add it to
Claude Code with `claude mcp add --transport http sandora <APP_URL>/api/mcp --header "Authorization: Bearer sd_…"`.
If you record without a key, leave the fixture banner visible and say so: the product never presents fixtures as live data.

---

### 0:00 Hook (Workspace)
*"One query. The right agents. Verified market data."*
Show the home page: the query box, example chips, and the example workflow card with reference prices from CoinMarketCap.

### 0:20 Mode A: direct tools
Click **BTC price & volume**, then **Get analysis**.
- The badge reads **Direct CMC tools**. No marketplace agent was selected and nothing is charged.
- Open **Execution trace**: one `/v1/cryptocurrency/map` and one `/v3/cryptocurrency/quotes/latest` call, with credits, latency and the data timestamp.

Then ask **"How is the crypto market today? Include the fear and greed index."** MarketDNA reports the CMC Fear & Greed index next to total market cap
and dominance, and the index value is checked against `/v3/fear-and-greed/latest` like every other number.

### 0:45 Mode C: the hackathon query
Click **Portfolio check** (the BTC/ETH/SOL query with the $1 budget), then **Get analysis**.
- **Plan review**: three listings are selected (Portfolio Analyst, MarketDNA, FundingPilot), each with a selection reason and score bars.
  TokenGuard is *not* selected because no token-contract capability was requested. Point out the minimum-agents principle.
- **Cost breakdown**: creator fees, a 10% platform fee, CMC data, orchestration, validation and network, estimated at $0.47 against the $1 budget. The steps run after `s1` (a shared snapshot), in parallel.
- Click **Approve & run**. The results arrive: an executive summary, agent sections, tables, interpretations labelled as such, and the assumption *"no quantities → equal weights"*.
- Expand **Factual claims validated against CoinMarketCap**: dozens of claims marked verified, each with its reference value and timestamp.
- **Receipt**: three settled lines, creator/platform split, and the label *Simulated payments — no funds moved* (or the testnet transaction hashes in testnet mode).

### 1:50 Mode B and the safety net
Click **Check a token** (PEPE contract). TokenGuard shows its pools, a concentration figure and security indicators, together with the limitation that indicators never prove safety.
Then click **Verify a claim** ("BTC is trading at $20,000"). The claim is **contradicted**, and the CMC reference value and deviation are shown.

### 2:15 Over-budget rejection
Open Options, set the budget to `0.25` and rerun the portfolio query. The plan is **rejected before execution**, with the minimum feasible cost and a one-click re-plan.

### 2:35 Creator flow
Open **Create**, then **Start from this template** (Metric screener).
- Fill in the name and description, keep the *Screening & thresholds* capability, set $0.03 and **Create draft**.
- **Playground**: run "Screen BTC, ETH and SOL for drawdowns". The validation report shows *would be accepted*, alongside the tool trace and estimated vs actual cost.
- **Benchmarks**: **Run benchmarks**. The static checks and capability tasks pass, validated against CMC.
- **Publish v0.1.0**. Go back to the Workspace, ask "Screen ETH and SOL against a threshold on 7d change" with *Lowest cost*, and the plan selects the new tool.

### 3:20 Bring your own agent and runtime rejection (optional)
`node examples/external-agent/server.mjs`, then register `http://localhost:4010/agent` with **Bring your own**, run the health check, benchmark it and publish it.
Restart the agent with `MISREPORT_PCT=20` and run it from its marketplace page. Its prices are **contradicted**, the section is labelled *rejected, not charged*, and the payment intent is **voided**.

If the free Gemini quota runs out while you record, the run page shows a popup explaining it, and the run still completes in rule-based mode.
That is fine to show: it is the honest fallback, and it leads straight into the MCP segment below.

### 3:30 Another AI agent uses Sandora (MCP)
Use the Claude or ChatGPT app with your connector URL (dashboard → Connect your AI → create a key, then add the URL as a custom connector with no authentication;
this needs the deployed HTTPS address), or Claude Code with the header command above if you record locally. Ask: *"Check these numbers before I post them: BTC is $20,000 and BTC dominance is 58%."*
Claude calls `check_numbers`; Sandora returns **contradicted** with the CoinMarketCap values. Then ask Claude to analyze a BTC/ETH/SOL portfolio:
`ask_sandora` returns *awaiting approval* with a link, because an AI client can never approve spending above your limit. Approve it in the browser and
let Claude read the result with `get_workflow`.

### 3:40 Close
Show **Activity** (receipts, CMC data usage, spending limits), **My agents** (revenue and validation failures) and **Administration** (the capability matrix,
reconciliation that shows *ledger balanced*, and validation incidents).
*"Every factual claim is independently checked against CoinMarketCap, and creators are paid only for validated delivery."*
