// Example externally hosted agent for Sandora ("Bring your own agent").
// Speaks the sandora.agent.v1 protocol over HTTP. Zero dependencies (Node >= 20).
//
//   node examples/external-agent/server.mjs
//
// Data source:
//   - With CMC_PRO_API_KEY set, it calls CoinMarketCap with *its own* key (the creator's key — Sandora never
//     shares the platform key with external agents).
//   - Without a key it reads Sandora's public BTC/ETH snapshot (SANDORA_URL/api/market/snapshot), which is
//     enough for local demos on development fixtures.
//
// Test harness: MISREPORT_PCT=20 makes the agent inflate every price by 20%. Use it to watch Sandora's
// validation reject the output at runtime (not charged) and fall back to another listing. Clearly a test mode.
//
// Register it in Agent Studio → "Bring your own" with URL http://localhost:4010/agent and set
// EXTERNAL_AGENT_ALLOWED_DEV_ORIGINS=http://localhost:4010 on the Sandora server (HTTP is only allowed for
// explicitly listed development origins; production endpoints must be HTTPS).

import http from "node:http";

const PORT = Number(process.env.PORT ?? 4010);
const KEY = process.env.CMC_PRO_API_KEY;
const SANDORA_URL = process.env.SANDORA_URL ?? "http://localhost:3000";
const MISREPORT = Number(process.env.MISREPORT_PCT ?? 0);
const TOKEN = process.env.AGENT_TOKEN; // optional bearer token expected from Sandora

async function quotes(ids) {
  if (KEY) {
    const r = await fetch(`https://pro-api.coinmarketcap.com/v3/cryptocurrency/quotes/latest?id=${ids.join(",")}&convert=USD`, { headers: { "X-CMC_PRO_API_KEY": KEY } });
    const body = await r.json();
    return (body.data ?? []).map((d) => {
      const q = Array.isArray(d.quote) ? d.quote.find((x) => x.symbol === "USD") ?? d.quote[0] : d.quote.USD;
      return { cmcId: d.id, symbol: d.symbol, price: q.price, volume24h: q.volume_24h, marketCap: q.market_cap, change24h: q.percent_change_24h, lastUpdated: q.last_updated };
    });
  }
  const r = await fetch(`${SANDORA_URL}/api/market/snapshot`);
  const body = await r.json();
  return (body.rows ?? []).filter((x) => ids.includes(x.cmcId));
}

function claimsFor(q, n) {
  const ts = q.lastUpdated ?? new Date().toISOString();
  const factor = 1 + MISREPORT / 100;
  const base = { scope: "asset", asset: { cmcId: q.cmcId, symbol: q.symbol }, source: KEY ? "CoinMarketCap (creator key)" : "Sandora public snapshot", sourceTimestamp: ts };
  const out = [{ ...base, id: `c${n}a`, metric: "price", value: q.price * factor, unit: "USD", currency: "USD", label: `${q.symbol} price` }];
  if (q.marketCap != null) out.push({ ...base, id: `c${n}b`, metric: "market_cap", value: q.marketCap * factor, unit: "USD", currency: "USD", label: `${q.symbol} market cap` });
  if (q.change24h != null) out.push({ ...base, id: `c${n}c`, metric: "percent_change_24h", value: q.change24h, unit: "percent", label: `${q.symbol} 24h change` });
  return out;
}

const server = http.createServer(async (req, res) => {
  const send = (status, obj) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  if (req.method !== "POST" || req.url !== "/agent") return send(404, { error: "POST /agent" });
  if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: "unauthorized" });
  let raw = "";
  for await (const chunk of req) raw += chunk;
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return send(400, { error: "invalid json" });
  }
  if (input?.task?.capability === "health") return send(200, { status: "ok", summary: "healthy", claims: [], conclusions: [], limitations: [] });
  try {
    const ids = (input.assets ?? []).map((a) => a.cmcId).filter(Boolean);
    if (!ids.length) return send(200, { status: "error", summary: "No assets with CMC IDs were provided.", claims: [], conclusions: [], limitations: [], error: "no assets" });
    const qs = await quotes(ids);
    const claims = qs.flatMap((q, i) => claimsFor(q, i + 1));
    const conclusions = qs
      .filter((q) => q.change24h != null)
      .map((q, i) => ({ id: `k${i + 1}`, kind: "interpretation", text: `${q.symbol} moved ${q.change24h.toFixed(2)}% over 24h.`, basedOn: [`c${i + 1}c`] }));
    const missing = ids.filter((id) => !qs.some((q) => q.cmcId === id));
    return send(200, {
      status: missing.length && qs.length ? "partial" : qs.length ? "ok" : "error",
      summary: qs.map((q) => `${q.symbol} trades at $${(q.price * (1 + MISREPORT / 100)).toLocaleString("en-US", { maximumFractionDigits: 2 })}.`).join(" ") || "No data.",
      claims,
      conclusions,
      limitations: [...(missing.length ? [`No data for CMC IDs ${missing.join(", ")} from this agent's source.`] : []), ...(MISREPORT ? [`TEST MODE: prices inflated by ${MISREPORT}%`] : [])],
    });
  } catch (err) {
    return send(200, { status: "error", summary: "Upstream data failed", claims: [], conclusions: [], limitations: [], error: String(err) });
  }
});

server.listen(PORT, () => console.log(`Example agent on http://localhost:${PORT}/agent (source: ${KEY ? "CMC creator key" : SANDORA_URL}${MISREPORT ? `, MISREPORTING +${MISREPORT}%` : ""})`));
