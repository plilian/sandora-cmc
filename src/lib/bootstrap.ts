import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "./db/client";
import { benchmarkRuns, listings } from "./db/schema";
import { FIRST_PARTY } from "./registry/first-party";
import { runBenchmarks } from "./validation/benchmarks";
import { getMcp } from "./cmc";

/** Why a first-party listing was paused by the start-up benchmark (matched to check it again at the next start). */
const PAUSED_AT_STARTUP = "Mandatory benchmark failed at start-up — paused until fixed.";

/**
 * Start-up tasks: migrate + seed (via getDb), discover CMC MCP tools when enabled, and run the mandatory
 * benchmarks for first-party listings that have never been benchmarked. A first-party listing whose benchmark
 * *fails* is paused; inconclusive runs (data unavailable) leave it active but flagged. A listing paused at an
 * earlier start is benchmarked again, and comes back when it passes (a start-up failure can be a passing outage).
 */
export async function bootstrap() {
  const db = await getDb();
  void getMcp()
    .discover()
    .catch(() => undefined);
  if (process.env.SANDORA_SKIP_BOOT_BENCHMARKS === "true") return;
  const ids = FIRST_PARTY.map((f) => f.id);
  const rows = await db.select().from(listings).where(inArray(listings.id, ids));
  for (const l of rows) {
    if (!l.currentVersionId) continue;
    const pausedAtStartup = l.status === "paused" && l.statusReason === PAUSED_AT_STARTUP;
    const runs = await db.select({ id: benchmarkRuns.id }).from(benchmarkRuns).where(eq(benchmarkRuns.versionId, l.currentVersionId)).limit(1);
    if (runs.length && !pausedAtStartup) continue;
    try {
      const r = await runBenchmarks(db, l.currentVersionId, null);
      if (r.status === "failed") {
        await db.update(listings).set({ status: "paused", statusReason: PAUSED_AT_STARTUP }).where(and(eq(listings.id, l.id), eq(listings.status, "approved")));
      } else if (r.status === "error") {
        // Inconclusive (data unavailable) leaves a listing active but flagged, as on a first start.
        await db
          .update(listings)
          .set({ ...(pausedAtStartup ? { status: "approved" as const } : {}), statusReason: "Benchmark inconclusive: CoinMarketCap reference data unavailable for some tasks." })
          .where(eq(listings.id, l.id));
      } else if (pausedAtStartup) {
        await db.update(listings).set({ status: "approved", statusReason: null }).where(and(eq(listings.id, l.id), eq(listings.status, "paused")));
      } else {
        await db.update(listings).set({ statusReason: null }).where(eq(listings.id, l.id));
      }
    } catch (err) {
      console.error("[sandora] first-party benchmark failed to run", l.id, err);
    }
  }
}
