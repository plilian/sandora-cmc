# Sandora as an MCP server

Sandora uses CoinMarketCap's MCP server as a data source, and it is also an **MCP server itself**. Claude, IDE assistants and any other
MCP client can ask Sandora crypto questions, fact-check numbers against CoinMarketCap before stating them, and browse the agent marketplace.

| | |
|---|---|
| Endpoint (header auth) | `https://<your-host>/api/mcp` with `Authorization: Bearer sd_…`: Claude Code, Cursor, custom agents and any client that can send a header |
| Connector URL (no header) | `https://<your-host>/api/mcp/sd_…`: the Claude and ChatGPT apps, which add servers by URL with "No authentication" |
| Transport | Streamable HTTP, stateless, JSON responses (`POST` only) |
| API keys | dashboard → Connect your AI. Creating a key shows the key and its connector URL once. Revoking the key disables both. |
| Implementation | `src/lib/mcp/server.ts` (official `@modelcontextprotocol/sdk`), routes `src/app/api/mcp/route.ts` and `src/app/api/mcp/[token]/route.ts` |

## Tools

| Tool | What it does | Spends credit? |
|---|---|---|
| `ask_sandora` | Plain-language question → plan → agents → validated result. Returns verified facts, labelled interpretations, limitations, cost and a link to the full trace. Waits up to `wait_seconds` (default 40). | Only within the account's auto-approval limit |
| `check_numbers` | Fact-checks up to 20 figures (price, volume, market cap, % changes, dominance, total market cap, stablecoin market cap, Fear & Greed index) against CoinMarketCap. Returns verified / partially verified / contradicted with the CoinMarketCap value. | No |
| `find_agents` | Searches the marketplace by keyword and maximum price: price per run, capabilities, CoinMarketCap data used, reputation. | No |
| `get_workflow` | Reads a workflow started with `ask_sandora` (only the caller's own workflows). | No |

## Spending rules

There is **no approval tool**. Each API key carries **spending caps that only its owner sets** on the dashboard (per run and per day). A run
within those caps, or below the account's auto-approval limit (default $0.25, under Activity → Wallet & limits), starts on its own. Anything
else is created and waits: `ask_sandora` returns a link, the person approves it in the web app, and the client reads the result with
`get_workflow`. The approve endpoint refuses API keys. An AI client therefore never authorizes spending beyond what its owner allowed, which
follows the platform rule that a language model never controls payment authorization or limits.

Other safeguards:

* Cookies are ignored on both endpoints, so a signed-in browser session cannot be used by another site to call tools; only API keys work.
* The connector URL contains the key, because the Claude and ChatGPT apps only accept OAuth or no authentication. Treat the URL like a password,
  create a separate key per app so each can be revoked on its own, and revoke it if the URL is exposed. OAuth sign-in is the long-term replacement (see Known limitations).
* Each request is rate-limited per account (60 per minute).
* Tool results are built from validated data and say so. On an instance without a CoinMarketCap key, every result says it came from development fixtures.

## Connecting a client

**Claude (web, desktop and mobile apps).** Custom connectors are available on Claude's Free plan (one connector) and on paid plans.
Open Settings → Connectors → Add custom connector, give it a name such as Sandora, and paste your connector URL
(`https://<your-host>/api/mcp/sd_…`). Claude connects from Anthropic's servers, so the URL must be your deployed HTTPS address (no localhost, no custom port).

**ChatGPT.** Custom MCP apps need developer mode (ChatGPT web on Plus, Pro, Business, Enterprise or Education). Turn on developer mode in settings,
create an app from an MCP server, paste the connector URL and set Authentication to **No authentication**. `ask_sandora` is marked as a
write action (it can start a paid run, simulated on demo instances), so ChatGPT may ask you to confirm before calling it; the other three tools are read-only.
OpenAI's [developer mode guide](https://developers.openai.com/api/docs/guides/developer-mode) has the current menu names.

**Claude Code**

```bash
claude mcp add --transport http sandora https://<your-host>/api/mcp --header "Authorization: Bearer sd_..."
```

Then run `/mcp` in Claude Code to confirm the connection.

**Any MCP client:** configure a Streamable HTTP server with the URL above and the `Authorization` header.

**Raw JSON-RPC** (what the clients send):

```bash
curl -s https://<your-host>/api/mcp \
  -H "Authorization: Bearer sd_..." \
  -H "Accept: application/json, text/event-stream" -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"check_numbers","arguments":{"statements":[{"metric":"price","symbol":"BTC","value":20000}]}}}'
```

(Real clients send `initialize` first; the server is stateless, so each request stands alone.)

## Example results

These were produced by the automated tests on **development fixtures** (no CoinMarketCap key in the test environment), so the numbers are illustrative.

`check_numbers` with BTC = $20,000, BTC dominance = 58.5% and Fear & Greed = 52:

```text
Fact check against CoinMarketCap reference data:
NOTE: this instance runs on DEVELOPMENT FIXTURES, not live CoinMarketCap data.
- BTC price = $20,000: CONTRADICTED. Deviates from reference by 75.519%. CoinMarketCap: $81,696.41 (…).
- BTC dominance = 58.50%: CONTRADICTED. Deviates from reference by 1.50 pp. CoinMarketCap: 60.00% (…).
- CMC Fear & Greed index = 52: VERIFIED. Within tolerance (deviation 0.00). CoinMarketCap: 52 (…).
```

`ask_sandora` for a portfolio analysis that costs more than the auto-approval limit:

```text
Sandora workflow wf_…: awaiting approval (multi mode)
Plan: Portfolio Analyst, MarketDNA, FundingPilot. Estimated cost $0.47 (at most $0.47).

This plan needs the account owner's approval: its cost is above the auto-approval limit of $0.25.
Sandora never lets an MCP client approve spending. Ask the user to review and approve it here, then call get_workflow with this ID:
https://<your-host>/runs/wf_…
```

## Tests

* `tests/unit/mcp.test.ts` connects the official MCP SDK client to the handler: tool listing, a direct question, the approval rule, fact checks,
  marketplace search and isolation between accounts.
* `tests/e2e/demo-and-mcp.spec.ts` calls both endpoints over real HTTP on a production build: no key → 401, session cookie only → 401, API key → initialize,
  `tools/list`, `check_numbers` and `ask_sandora`; the connector URL initializes and lists tools without a header, an unknown key → 401,
  and after the key is revoked both the connector URL and the header return 401.
* Not tested here: connecting from the Claude and ChatGPT apps themselves, which needs a deployed HTTPS address. Do that once after deploying.
