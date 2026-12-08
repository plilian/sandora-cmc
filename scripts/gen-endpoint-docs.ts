/** Regenerates docs/CMC_ENDPOINTS.md from the endpoint inventory (src/lib/cmc/endpoints.ts). */
import fs from "node:fs";
import { CMC_ENDPOINTS, GATEWAY_TOOLS } from "../src/lib/cmc/endpoints";

const rows = Object.values(CMC_ENDPOINTS).map((e) => {
  const auth = e.group === "account" ? "Pro API key (`X-CMC_PRO_API_KEY`)" : `Pro API key (\`X-CMC_PRO_API_KEY\`)${"x402Path" in e && e.x402Path ? `; x402 pay-per-request at \`${e.x402Path}\` (no key)` : ""}${"keyless" in e && e.keyless ? "; also keyless at `/public-api` when `CMC_ACCESS_MODE=public`" : ""}`;
  const tool = GATEWAY_TOOLS.find((t) => t.endpoint === e.id)?.id ?? "internal";
  return `### \`GET ${e.path}\`

| | |
|---|---|
| Purpose | ${e.purpose} |
| Used by | ${e.usedBy.join(", ")} |
| Gateway tool | \`${tool}\` |
| Authentication | ${auth} |
| Parameters | ${e.params.length ? e.params.map((p) => `\`${p}\``).join(", ") : "—"} |
| Validation usage | ${e.validationUse} |
| Cache group / TTL | \`${e.group}\` (configurable via \`CMC_CACHE_TTL_*\`) |
| Known limitations | ${e.limitations} |
`;
});

const md = `# CoinMarketCap endpoint inventory

Generated from \`src/lib/cmc/endpoints.ts\` (\`npx tsx scripts/gen-endpoint-docs.ts\`).
Paths and parameter names were verified against CoinMarketCap's official TypeScript SDK (\`@coinmarketcap/sdk\` 6.0.0, generated from CMC's OpenAPI spec)
and the official skills repository (\`coinmarketcap-official/skills-for-ai-agents-by-CoinMarketCap\` @ \`a1eb84fc\`).

All calls go through the CoinMarketCap Data Gateway (\`src/lib/cmc/gateway.ts\`), which adds TTL caching, in-flight de-duplication, client-side rate limiting,
retries with exponential backoff (honouring \`Retry-After\`), timeouts, normalization, usage/credit tracking, explicit unavailable states and source attribution.
Assets are always requested by CMC ID (resolved once through \`/v1/cryptocurrency/map\`), never by ambiguous symbol.

**Plan availability.** CoinMarketCap's API reference (checked 6 December 2026) lists every endpoint below (v3 quotes and listings, the ID map, global metrics,
the Fear & Greed index, the v5 derivatives and liquidations endpoints, the five DEX endpoints and key info) on every plan from **Basic** upward, so Sandora
does not depend on endpoints that need a paid tier.
Credits on Basic are limited, so set \`CMC_RATE_LIMIT_PER_MINUTE\` and the cache TTLs to match the key's plan.

The official MCP server (\`https://mcp.coinmarketcap.com/mcp\`, header \`X-CMC-MCP-API-KEY\`) is integrated in \`src/lib/cmc/mcp.ts\`: tools are discovered with
\`tools/list\` at runtime and only the reviewed allowlist (global derivatives metrics, global metrics, technical analysis, narratives, macro events, quotes, search) is exposed.

${rows.join("\n")}
`;
fs.writeFileSync("docs/CMC_ENDPOINTS.md", md);
console.log("wrote docs/CMC_ENDPOINTS.md");
