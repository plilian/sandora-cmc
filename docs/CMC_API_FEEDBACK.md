# CoinMarketCap API feedback

Notes from building Sandora against CoinMarketCap's REST API, MCP server, x402 endpoints, official SDK and Skills.
Most observations come from the **documentation, the official TypeScript SDK (`@coinmarketcap/sdk` 6.0.0) and the skills repository**, written while the build
environment could not reach CoinMarketCap. A live run on 7 December 2026 with a free Basic key then confirmed 12 of the 13 endpoints in its live check
(`docs/evidence/cmc-integration-pro-2026-12-07.json`); the one exception is described under friction point 1. The 14th, v4 DEX pair quotes, is only used
by agents built in the Studio and was not part of that check.

## What worked well

* **The official TypeScript SDK's generated types are the best source of truth.** `types.gen.d.ts` gave exact response models for the v3 quotes, v5 derivatives,
  liquidations and DEX endpoints, including field-level comments (for example, "`exclusions`: reasons this market pair is excluded from aggregate calculations").
  The gateway's normalizers were written from them.
* **The v5 derivatives family** (market pairs by crypto, liquidations by crypto, market-wide liquidations) is what makes FundingPilot and derivatives exposure possible.
  Per-pair `exchange_reported_quotes` alongside normalized `quotes` is a thoughtful split.
* **v3 quotes as an array with an explicit `quote[].symbol`/`id`** removes the ambiguity of map-keyed quotes, and the docs say clearly that results are sorted by ID.
* **x402 documentation is concrete.** It gives the network, asset address, `payTo`, amount in atomic units, EIP-712 domain and the pay-on-success semantics, which made a policy-checked
  client (read the 402, check scheme, network, ceiling and allowlist, then sign) straightforward with `@x402/core` and `@x402/evm`.
* **The Fear & Greed endpoint is easy to use.** `/v3/fear-and-greed/latest` takes no parameters, costs 1 credit, is available on every plan and keyless,
  and returns a number plus a plain-language classification. MarketDNA uses it as a validated sentiment reading next to the market-wide metrics.
* **The Skills repository** documents the MCP tool names (`get_global_crypto_derivatives_metrics`, …) that the MCP docs page leaves out.

## Friction points and suggestions

1. **Parameter names differ between sources for DEX endpoints.** The skills reference documents `/v1/dex/security/detail` with `network_slug` + `contract_address`,
   while the SDK (generated from the OpenAPI spec) uses `platformName` + `address`. `/v1/dex/token/pools` is `network_slug/contract_address/start/limit` in the
   skill docs but `platform/address/size` in the SDK. *Suggestion:* generate the skill references from the same OpenAPI spec.
   **Live result:** `/v1/dex/token-liquidity/query` answered HTTP 400 "Parameter error" (no credits charged, which is good) to every documented form:
   the SDK's `platform`/`address` with `interval` 1d or 1h and `limit`, both without `interval`, and the skills' `network_slug`/`contract_address`/`time_period`,
   for PEPE on Ethereum, while `/v1/dex/token/pools` accepted the same `platform`/`address`. Neither source lists the allowed `interval` values.
2. **Response field names for DEX differ too.** The skill docs describe `pools[].liquidity`, `dex_name` and `base_token`, but the SDK models are abbreviated (`liqUsd`, `exn`,
   `t0`/`t1`, `v24`), several numeric values are strings (`liqUsd: string`), and search results use `n`, `s`, `plt`, `addr`, `pu`. Abbreviations are fine, but they should be documented
   with units, and numbers should come back as JSON numbers.
3. **Funding rate semantics.** `funding_rate` is described as "Current funding rate (perpetuals only)" with no unit (fraction or percent) and **no funding interval or next funding time**.
   Agents cannot compute holding costs without guessing, so Sandora refuses to guess and asks the user for the interval. *Suggestion:* add `funding_interval_hours`,
   `next_funding_time` and an explicit unit.
4. **Security indicator scale.** `securityLevel` and `categoryLevel` are free strings, and taxes are strings. A documented enum and numeric types would let agents present
   them consistently without inventing a mapping.
5. **Plan availability and credit cost are per endpoint, not in one place.** Each endpoint section lists its plans and credit rule, and `llms-full.txt` gives a
   single-file dump, but there is no table or machine-readable catalogue of *minimum plan × credit cost* across endpoints. Plan names also differ between pages:
   some endpoint sections still list legacy names (Hobbyist, Standard) while the pricing page uses Basic, Builder, Startup, Growth and Professional.
   *Suggestion:* publish one structured endpoint catalogue with current plan names and credit costs, which agents could use for budget-aware planning.
6. **Plan restrictions at runtime.** It would help to expose per-endpoint availability for the current key, for example extending `/v1/key/info` with an `endpoints`
   map, so platforms can build a capability matrix without probing (Sandora currently learns it from 403 `1006` responses).
7. **x402 docs consistency.** The base URL is documented as `https://pro-api.coinmarketcap.com`, but one curl example in the skill's payment details uses
   `https://pro.coinmarketcap.com/x402/...`. The x402 surface also covers only 4 endpoints, so an x402-only agent cannot reach global metrics, derivatives or DEX
   security. Sandora reports those as explicitly unavailable rather than silently falling back.
8. **MCP documentation.** The MCP page gives display names but not tool identifiers, input schemas or transport. Discovery via `tools/list` works,
   but documenting the identifiers and schemas would let developers pin and review tools before connecting.
9. **Symbol ambiguity.** The docs correctly warn that `symbol=` returns every coin with that ticker. A `best_match=true` option (active asset with the best rank) would save
   one map round-trip for the common case.
10. **Keyless mode is documented, but its name and limits are not consistent.** The keyless reference lists 18 Standard API endpoints under the `/public-api`
   prefix (including quotes, listings, global metrics and the Fear & Greed index), which made a zero-setup mode easy to support. Two small gaps: the page is titled
   "Trial Pro API" (and at least one localized landing page still says `/trial-pro-api`), and it describes a shared IP-based rate pool without a number.
   *Suggestion:* use one name for the keyless surface and state its rate limit, so clients can pace requests instead of reacting to 429s.

## Feature requests that would help agent platforms

* A **batch endpoint** that mixes quotes, global metrics and derivatives in one credit-accounted request, for workflow snapshots.
* **Snapshot or "as-of" parameters** on latest endpoints (or a stable `snapshot_id`) so validators can compare an agent's claim against the exact data version it used.
* **Webhooks or streams** for peg deviation and liquidation spikes to support scheduled or autonomous workflows.

## Plan access during the hackathon

Our account did not get the hackathon's Startup-plan upgrade, and other builders reported the same. The good news is that the free **Basic** plan
covers everything Sandora needs: v3 quotes and listings, the ID map, global metrics, the Fear & Greed index, v5 derivatives and liquidations, the DEX
endpoints and key info. That is a strong point for the API: a real multi-agent product can run on the free tier. *Suggestion:* a short self-serve path
(or a clear status page) for hackathon plan upgrades would help participants who are waiting on a key.
