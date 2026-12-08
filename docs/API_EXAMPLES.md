# Request and response examples (sanitized)

> **Provenance.** The Sandora examples below were captured from this codebase running with **development fixtures** (no CMC key was available in the
> build environment). The figures are illustrative fixture values, not market data. Response *shapes* are exactly what the API returns.
> To capture **real** CoinMarketCap integration evidence, see the last section.

## Claim check through the agent-facing API

```http
POST /api/v1/workflows
Authorization: Bearer sd_BI4du8…            (redacted)
Content-Type: application/json

{"query":"Verify this claim: BTC is trading at $20,000","budgetUsd":"0.10"}
```

```json
{ "id": "wf_6fc21e5eab984e0084bc" }
```

`GET /api/v1/workflows/wf_6fc21e5eab984e0084bc` (excerpt):

```json
{
  "workflow": {
    "status": "completed",
    "mode": "direct",
    "planner": "rule-based (no LLM configured)",
    "result": {
      "headline": "1 of 1 claim(s) contradicted by CoinMarketCap data",
      "summary": "BTC price claimed 20,000 USD: contradicted — Deviates from reference by 75.519% (CoinMarketCap: 81,696.41).",
      "dataSource": "fixture",
      "claimChecks": [{
        "symbol": "BTC", "metric": "price", "claimed": 20000, "unit": "USD",
        "validation": {
          "status": "contradicted",
          "reason": "Deviates from reference by 75.519%",
          "referenceValue": "81696.41",
          "referenceTimestamp": "2026-12-06T12:45:18.074Z",
          "referenceRequestId": "cmcreq_c102e4e90696472a8cd1",
          "deviation": 0.7551912011800763,
          "tolerance": 0.005,
          "fixtureReference": true
        }
      }]
    }
  }
}
```

## Fact check from an MCP client

```http
POST /api/mcp
Authorization: Bearer sd_BI4du8…            (redacted)
Accept: application/json, text/event-stream
Content-Type: application/json

{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"check_numbers","arguments":{"statements":[
  {"metric":"price","symbol":"BTC","value":20000},
  {"metric":"fear_greed_index","value":52}]}}}
```

```json
{"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"Fact check against CoinMarketCap reference data:\nNOTE: this instance runs on DEVELOPMENT FIXTURES, not live CoinMarketCap data.\n- BTC price = $20,000: CONTRADICTED. Deviates from reference by 75.519%. CoinMarketCap: $81,696.41 (…).\n- CMC Fear & Greed index = 52: VERIFIED. Within tolerance (deviation 0.00). CoinMarketCap: 52 (…).\n…"}]}}
```

See [MCP_SERVER.md](MCP_SERVER.md) for the other tools and for connecting Claude Code.

## Specialized tool (FundingPilot), auto-approved below the user's threshold

```json
{"query":"Compare ETH funding rates across exchanges","budgetUsd":"0.5"}
```

Plan estimate: `totalAtomic: "120000"` ($0.12). Steps: `s1` CMC snapshot → `s2` FundingPilot → `s3` validation → `s4` synthesis.
One validated claim from the result (excerpt):

```json
{
  "id": "c1", "scope": "derivatives_pair", "metric": "funding_rate", "value": 0.000092, "unit": "ratio",
  "asset": { "cmcId": 1027, "symbol": "ETH" }, "context": { "exchange": "binance", "pair": "ETHUSDT" },
  "source": "CoinMarketCap /v5/cryptocurrency/derivatives/market-pairs/list/latest",
  "sourceTimestamp": "2026-12-06T12:44:50.205Z", "referenceRequestId": "cmcreq_46875c44051e485e9f8f",
  "validation": { "status": "verified", "reason": "Within tolerance (deviation 0.00)", "referenceValue": "0.000092" }
}
```

## Runtime rejection of a misreporting external agent

The example agent was registered, health-checked, benchmarked (passed) and published, then restarted with `MISREPORT_PCT=20`:

```text
workflow status: failed — "No validated result could be produced"
Quote Relay: rejected · charged=false · "Rejected by validation — contradicted claims are shown with CoinMarketCap reference values. Not charged."
  BTC price        contradicted  Deviates from reference by 20.000%
  BTC market cap   contradicted  Deviates from reference by 20.000%
  BTC 24h change   verified      Within tolerance (deviation 0.00 pp)
payment intents: [("quote-relay", "voided")]
```

## CoinMarketCap request shapes used by the gateway

All of these are built in `src/lib/cmc/gateway.ts`. Keys are sent only as headers and never logged.

```http
GET https://pro-api.coinmarketcap.com/v1/cryptocurrency/map?symbol=BTC,ETH,SOL&listing_status=active
GET https://pro-api.coinmarketcap.com/v3/cryptocurrency/quotes/latest?id=1,1027,5426&convert=USD&skip_invalid=true
GET https://pro-api.coinmarketcap.com/v1/global-metrics/quotes/latest?convert=USD
GET https://pro-api.coinmarketcap.com/v5/cryptocurrency/derivatives/market-pairs/list/latest?crypto_id=1&category=perpetual&limit=100&convert=USD
GET https://pro-api.coinmarketcap.com/v5/derivatives/liquidations/cryptocurrency/list/latest?crypto_id=1,1027&convert=USD&skip_invalid=true
GET https://pro-api.coinmarketcap.com/v5/derivatives/liquidations/quotes/latest?convert=USD
GET https://pro-api.coinmarketcap.com/v1/dex/search?q=0x6982…1933&limit=10
GET https://pro-api.coinmarketcap.com/v1/dex/token/pools?platform=ethereum&address=0x6982…1933&size=20
GET https://pro-api.coinmarketcap.com/v1/dex/token-liquidity/query?platform=ethereum&address=0x6982…1933&interval=1d&limit=7
GET https://pro-api.coinmarketcap.com/v1/dex/security/detail?platformName=ethereum&address=0x6982…1933
X-CMC_PRO_API_KEY: <redacted>

# x402 surface (no key; the 402 response tells the client what to pay)
GET https://pro-api.coinmarketcap.com/x402/v3/cryptocurrency/quotes/latest?id=1,1027&convert=USD
PAYMENT-SIGNATURE: <base64 x402 v2 payload, EIP-3009 exact, eip155:8453>

# MCP (Streamable HTTP)
POST https://mcp.coinmarketcap.com/mcp      tools/list, tools/call   X-CMC-MCP-API-KEY: <redacted>
```

## Capturing real integration evidence

```bash
# put CMC_PRO_API_KEY=<your key> in .env.local first (works the same on Windows, macOS and Linux)
npm run evidence
# writes docs/evidence/cmc-integration-pro-<date>.json — status, latency, credits, timestamps,
# record counts and a few normalized sample values per endpoint (no key, no full raw payloads)
```

Commit that file (after reviewing it against the CMC terms) as the "actual API integration evidence" for the submission. The script reports `FAIL` lines for endpoints
your plan does not include (for example derivatives or DEX on lower tiers). The app handles those the same way: the capability matrix marks them `restricted` and the router stops
selecting listings that depend on them.
