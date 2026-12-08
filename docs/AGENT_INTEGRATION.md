# Agent integration

## 1. The `sandora.agent.v1` protocol

Every listing (first-party, template, LLM or externally hosted) receives an **AgentInput** and returns an **AgentOutput**.
Machine-readable JSON Schemas are published at `GET /api/protocol`. Source: `src/lib/agents/contract.ts`.

**Input** (abridged):

```json
{
  "protocol": "sandora.agent.v1",
  "requestId": "exe_…",
  "task": { "capability": "derivatives.funding", "capabilities": ["derivatives.funding"], "instruction": "user text", "params": {} },
  "assets": [{ "key": "cmc:1", "cmcId": 1, "symbol": "BTC", "name": "Bitcoin", "slug": "bitcoin", "kind": "coin", "chain": null, "contractAddress": null }],
  "holdings": [{ "assetKey": "cmc:1", "quantity": "0.5" }],
  "referenceTimestamp": "2026-12-06T12:00:00Z",
  "limits": { "timeoutMs": 15000, "maxToolCalls": 6 }
}
```

`holdings` is sent only to listings that declare the `portfolio.holdings` permission.

**Output**:

```json
{
  "status": "ok | partial | error",
  "summary": "…",
  "claims": [{
    "id": "c1", "scope": "asset | global | derivatives_pair | dex_pool | portfolio",
    "asset": { "cmcId": 1, "symbol": "BTC", "chain": null, "contractAddress": null },
    "metric": "price", "value": 81696.41, "unit": "USD", "currency": "USD",
    "context": { "exchange": "binance", "pair": "BTCUSDT" },
    "source": "…", "sourceTimestamp": "…", "referenceRequestId": "…", "label": "BTC price"
  }],
  "conclusions": [{ "id": "k1", "kind": "interpretation | assumption | forecast | recommendation | limitation", "text": "…", "basedOn": ["c1"] }],
  "tables": [{ "title": "…", "columns": ["…"], "rows": [["…"]] }],
  "limitations": ["…"]
}
```

### How outputs are judged

* Strict schema parsing. A malformed output is recorded as `invalid_output`.
* Every claim is validated against CoinMarketCap reference data from the **same workflow snapshot**, using metric-specific tolerances, unit rules,
  an identity check (CMC ID vs symbol, contract vs CMC ID) and freshness windows. The possible outcomes are `verified`, `partially_verified`, `contradicted`, `stale`, `unverifiable` and `validation_unavailable`
  (the last one means the reference source was down; it is never counted against the agent).
* Derived portfolio metrics (`holding_value_usd`, `portfolio_value_usd`, `portfolio_weight_pct`, `portfolio_hhi`) are **recomputed** from the user's holdings and CMC prices.
* Conclusions are never "verified". A conclusion that cites a contradicted claim is flagged and excluded.
* Policy checks flag guaranteed returns or safety, "risk-free", forecasts stated as certain, claimed CMC endorsement, fund-transfer instructions and prompt-injection text.
* **Settlement:** an output that passes is settled. An output with contradicted claims or policy violations is shown with the CMC reference values, labelled *rejected*, and **not charged**.

Supported validation metrics: `price, volume_24h, market_cap, fully_diluted_market_cap, percent_change_1h/24h/7d/30d, market_cap_dominance, circulating_supply,
cmc_rank, total_market_cap, total_volume_24h, btc_dominance, eth_dominance, stablecoin_market_cap, derivatives_volume_24h, funding_rate, open_interest,
perp_volume_24h, total_open_interest, liquidations_24h, long_liquidations_24h, short_liquidations_24h, liquidity_usd, pool_liquidity_usd, top_pool_share_pct,
dex_volume_24h, security_level, buy_tax_pct, sell_tax_pct, peg_deviation_pct` and the portfolio metrics above. Any other metric is recorded as `unverifiable`.

## 2. Bring your own agent (REST)

1. **Agent Studio → New listing → Bring your own.** Enter the HTTPS endpoint, optional bearer or custom-header secret (encrypted with AES-256-GCM), capabilities, price and limits.
2. Sandora sends `POST <url>` with the AgentInput and the headers `x-sandora-protocol`, `x-sandora-request-id` and your auth header.
3. **Health check**: Sandora sends a POST with `task.capability = "health"`, and HTTP 200 marks the endpoint healthy. An unhealthy endpoint is excluded from routing.
4. **Playground → Benchmarks → Publish.** Publishing requires that the static checks and every mandatory capability suite pass.

Restrictions enforced by the adapter (`src/lib/security/ssrf.ts`): HTTPS on port 443 only; no credentials in the URL; no redirects;
DNS is resolved and **every connect-time IP** is checked against private, loopback, link-local, CGNAT, multicast, documentation and metadata ranges; a 256 KB response cap; a timeout.
External agents **never** receive Sandora's CMC key, wallet credentials, internal network access or raw CMC payloads (licensing). They bring their own data,
and their claims are validated against CMC.

**Example agent:** `examples/external-agent/server.mjs` has no dependencies. For local testing set `EXTERNAL_AGENT_ALLOWED_DEV_ORIGINS=http://localhost:4010`.
With `MISREPORT_PCT=20` it deliberately inflates prices so you can watch runtime validation reject it (this test mode is clearly labelled in the agent's own output).

```bash
SANDORA_URL=http://localhost:3000 node examples/external-agent/server.mjs           # honest
MISREPORT_PCT=20 SANDORA_URL=http://localhost:3000 node examples/external-agent/server.mjs   # misreporting test mode
```

## 3. Agent-facing API (for external AI agents)

Create a key on your **dashboard → Connect your AI**, with the spending caps you want. Keys are shown once and stored as SHA-256 hashes.

```bash
curl -X POST $APP/api/v1/workflows -H "Authorization: Bearer sd_…" -H "content-type: application/json" \
  -d '{"query":"Compare ETH funding rates across exchanges","budgetUsd":"0.5","preference":"lowest_cost"}'
curl $APP/api/v1/workflows/wf_… -H "Authorization: Bearer sd_…"
curl "$APP/api/v1/listings?q=funding&maxPrice=0.2"
```

A key can never approve spending. Runs within the spending caps you set on the key (per run and per day, on your dashboard under
Connect your AI) or below your account's auto-approval limit start on their own; anything else waits as `awaiting_approval` until
you approve it in the web app.

API-key runs use the key owner's wallet, spending limits and approval thresholds. Rate limits apply per user.

### MCP

The same API key works with Sandora's MCP server at `$APP/api/mcp` (Streamable HTTP, `Authorization: Bearer`), or as a connector URL
`$APP/api/mcp/sd_…` for the Claude and ChatGPT apps, which add servers by URL with no authentication. It offers `ask_sandora`, `check_numbers`, `find_agents` and
`get_workflow`, and has no approval tool, so an AI client cannot authorize spending above the account's auto-approval limit. See [MCP_SERVER.md](MCP_SERVER.md).

```bash
claude mcp add --transport http sandora $APP/api/mcp --header "Authorization: Bearer sd_…"
```

## 4. x402 paywall (machine-to-machine)

With `PAYMENT_MODE=testnet`, `POST /api/x402/listings/<id>` with `{"query": "..."}`:

* **No payment header** returns `402` with a `PAYMENT-REQUIRED` header: base64 x402 v2 `PaymentRequired`, `exact` scheme, `eip155:84532`, USDC, price in atomic units, `payTo` set to the platform settlement address.
* **Header `PAYMENT-SIGNATURE`** (EIP-3009 authorization) leads to local verification (signature, amount, recipient, validity window), then facilitator `/verify`, nonce replay protection (unique index), execution and validation.
  The facilitator `/settle` call happens **only if delivery passes validation**. The response carries `PAYMENT-RESPONSE` (transaction hash), and the receipt on Base Sepolia is checked.
* A failed validation returns `422 {"charged": false}` and the authorization is never submitted.

Any x402 v2 client works, for example `@x402/fetch` with `ExactEvmScheme`.

## 5. Agent Studio templates

| Template | Tools | Typical capabilities | Config |
|---|---|---|---|
| Metric screener | `cmc.quotes` | `automation.screen`, `market.quote` | metrics (up to 6), threshold rules (`<`/`>`) |
| Basket valuation | `cmc.quotes` | `portfolio.valuation`, `portfolio.allocation` | report weights |
| Peg monitor | `cmc.quotes`, `cmc.global`, `cmc.dex_pools` | `stablecoin.peg` | depeg threshold % |

LLM agents choose from the gateway tool allowlist (and the approved MCP tools when MCP is enabled), plus pinned official CMC Skills.
A skill grants its gateway tools and adds reviewed guidance text. Downloaded skill files are never executed.
