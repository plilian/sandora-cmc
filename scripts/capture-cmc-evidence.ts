/**
 * Calls every integrated CoinMarketCap endpoint once through the Sandora gateway and writes a sanitized
 * evidence file (status, latency, credit count, timestamps, record counts and a few normalized sample values —
 * never the API key and never full raw payloads).
 *
 *   npm run evidence        (reads CMC_PRO_API_KEY from .env.local)
 *
 * Output: docs/evidence/cmc-integration-<mode>-<date>.json
 */
import "./load-env";
import fs from "node:fs";
import path from "node:path";

async function main() {
  process.env.SANDORA_SKIP_BOOT_TASKS = "true";
  process.env.PGLITE_DATA_DIR = process.env.PGLITE_DATA_DIR ?? "memory://";
  const { CmcGateway } = await import("../src/lib/cmc/gateway");
  const gw = new CmcGateway();
  const PEPE = "0x6982508145454ce325ddbe47a25d4ec3d2311933";
  const calls: Array<[string, () => Promise<{ ok: boolean; meta: Record<string, unknown>; data?: unknown; error?: unknown }>]> = [
    ["cryptoMap", () => gw.map(["BTC", "ETH", "SOL"]) as never],
    ["quotesLatest", () => gw.quotes([1, 1027, 5426]) as never],
    ["listingsLatest", () => gw.listings(10) as never],
    ["globalMetrics", () => gw.global() as never],
    ["fearGreedLatest", () => gw.fearGreed() as never],
    ["derivativesPairs", () => gw.derivatives(1) as never],
    ["liquidationsTotal", () => gw.liquidationsTotal() as never],
    ["liquidationsByCrypto", () => gw.liquidationsByCrypto([1, 1027]) as never],
    ["dexSearch", () => gw.dexSearch("pepe") as never],
    ["dexTokenPools", () => gw.dexPools("ethereum", PEPE) as never],
    ["dexTokenLiquidity", () => gw.dexLiquidity("ethereum", PEPE) as never],
    ["dexSecurity", () => gw.dexSecurity("ethereum", PEPE) as never],
    ["keyInfo", () => gw.keyInfo() as never],
  ];
  const results = [];
  for (const [name, fn] of calls) {
    const r = await fn();
    const m = r.meta as Record<string, unknown>;
    const d = r.data;
    const sample = Array.isArray(d) ? { records: d.length, first: d[0] && typeof d[0] === "object" ? Object.fromEntries(Object.entries(d[0] as object).slice(0, 8)) : d[0] } : d && typeof d === "object" ? Object.fromEntries(Object.entries(d as object).slice(0, 8)) : d;
    results.push({ endpoint: m.endpoint, name, ok: r.ok, provider: m.provider, fixture: m.fixture, latencyMs: m.latencyMs, creditCount: m.creditCount, sourceTimestamp: m.sourceTimestamp, requestId: m.requestId, error: r.ok ? undefined : r.error, sample: r.ok ? sample : undefined });
    console.log(`${r.ok ? "OK  " : "FAIL"} ${String(m.endpoint).padEnd(58)} ${m.provider} ${m.latencyMs}ms credits=${m.creditCount}`);
  }
  if (gw.dexLiquidityForm !== null) console.log(`dexTokenLiquidity accepted parameter form #${gw.dexLiquidityForm + 1}`);
  const out = path.join(process.cwd(), "docs", "evidence", `cmc-integration-${gw.mode}-${new Date().toISOString().slice(0, 10)}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ capturedAt: new Date().toISOString(), mode: gw.mode, dexLiquidityParamForm: gw.dexLiquidityForm === null ? null : gw.dexLiquidityForm + 1, results, capabilityMatrix: gw.capabilityMatrix() }, null, 2));
  console.log(`\nWrote ${out}`);
  if (gw.mode === "fixtures") console.log("NOTE: fixtures mode — this is NOT evidence of live CoinMarketCap integration. Set CMC_PRO_API_KEY.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
