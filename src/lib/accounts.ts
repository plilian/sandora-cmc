import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { benchmarkRuns, executions, ledgerEntries, listingVersions, listings, paymentIntents, paymentReceipts, reputationSnapshots, spendingPolicies, toolCalls, validationResults, wallets, workflows } from "./db/schema";
import { toJsonSafe } from "./json-safe";
import { config } from "./config";

/** Creator analytics — computed only from recorded executions, validations and settled payments. */
export async function creatorDashboard(userId: string) {
  const db = await getDb();
  const mine = await db.select().from(listings).where(and(eq(listings.creatorId, userId), sql`${listings.status} <> 'removed'`)).orderBy(desc(listings.updatedAt));
  const ids = mine.map((l) => l.id);
  if (!ids.length) return { listings: [] };
  const versions = await db.select().from(listingVersions).where(inArray(listingVersions.listingId, ids)).orderBy(desc(listingVersions.createdAt));
  const vids = versions.map((v) => v.id);
  const [execs, vals, intents, reps, benches] = await Promise.all([
    db.select({ versionId: executions.versionId, status: executions.status, latency: executions.latencyMs, context: executions.context }).from(executions).where(inArray(executions.versionId, vids)),
    db.select({ versionId: validationResults.versionId, status: validationResults.status, executionId: validationResults.executionId, benchmarkRunId: validationResults.benchmarkRunId }).from(validationResults).where(inArray(validationResults.versionId, vids)),
    db.select().from(paymentIntents).where(and(inArray(paymentIntents.listingId, ids), eq(paymentIntents.category, "marketplace_service"))),
    db.select().from(reputationSnapshots).where(inArray(reputationSnapshots.versionId, vids)).orderBy(desc(reputationSnapshots.computedAt)),
    db.select({ id: benchmarkRuns.id, versionId: benchmarkRuns.versionId, status: benchmarkRuns.status, startedAt: benchmarkRuns.startedAt, accuracy: benchmarkRuns.accuracy }).from(benchmarkRuns).where(inArray(benchmarkRuns.versionId, vids)).orderBy(desc(benchmarkRuns.startedAt)),
  ]);
  return toJsonSafe({
    listings: mine.map((l) => {
      const vs = versions.filter((v) => v.listingId === l.id);
      const vIds = vs.map((v) => v.id);
      const ex = execs.filter((e) => vIds.includes(e.versionId) && e.context === "workflow" && e.status !== "running");
      const lat = ex.map((e) => e.latency).filter((x): x is number => x !== null);
      const settled = intents.filter((i) => i.listingId === l.id && i.status === "settled");
      const runtimeVals = vals.filter((v) => vIds.includes(v.versionId ?? "") && !v.benchmarkRunId);
      return {
        listing: l,
        versions: vs.map((v) => ({ id: v.id, version: v.version, status: v.status, createdAt: v.createdAt, publishedAt: v.publishedAt, priceAtomic: v.priceAtomic, benchmark: benches.find((b) => b.versionId === v.id) ?? null })),
        executions: ex.length,
        succeeded: ex.filter((e) => e.status === "succeeded").length,
        failures: ex.filter((e) => e.status !== "succeeded").length,
        avgLatencyMs: lat.length ? Math.round(lat.reduce((s, x) => s + x, 0) / lat.length) : null,
        revenueAtomic: settled.reduce((s, i) => s + i.creatorShareAtomic, 0n),
        grossAtomic: settled.reduce((s, i) => s + i.amountAtomic, 0n),
        simulatedRevenue: settled.every((i) => i.rail === "simulated"),
        validationFailures: runtimeVals.filter((v) => v.status === "contradicted").length,
        validatedClaims: runtimeVals.filter((v) => v.status === "verified" || v.status === "partially_verified").length,
        reputation: reps.find((r) => r.versionId === l.currentVersionId) ?? null,
      };
    }),
  });
}

export async function walletOverview(userId: string) {
  const db = await getDb();
  const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, userId));
  const [policy] = await db.select().from(spendingPolicies).where(eq(spendingPolicies.userId, userId));
  const receipts = await db
    .select({ r: paymentReceipts, query: workflows.query, status: workflows.status })
    .from(paymentReceipts)
    .innerJoin(workflows, eq(workflows.id, paymentReceipts.workflowId))
    .where(eq(paymentReceipts.userId, userId))
    .orderBy(desc(paymentReceipts.createdAt))
    .limit(50);
  const cmc = await db
    .select({
      provider: toolCalls.provider,
      endpoint: toolCalls.endpoint,
      calls: sql<number>`count(*)::int`,
      cacheHits: sql<number>`sum(case when ${toolCalls.cacheHit} or ${toolCalls.deduped} then 1 else 0 end)::int`,
      credits: sql<number>`coalesce(sum(${toolCalls.creditCount}),0)::int`,
      cost: sql<string>`coalesce(sum(${toolCalls.costAtomic}),0)::text`,
    })
    .from(toolCalls)
    .where(eq(toolCalls.userId, userId))
    .groupBy(toolCalls.provider, toolCalls.endpoint);
  const spent = await db
    .select({ category: paymentIntents.category, status: paymentIntents.status, total: sql<string>`coalesce(sum(${paymentIntents.amountAtomic}),0)::text`, n: sql<number>`count(*)::int` })
    .from(paymentIntents)
    .where(eq(paymentIntents.userId, userId))
    .groupBy(paymentIntents.category, paymentIntents.status);
  const ledger = await db.select({ total: sql<string>`coalesce(sum(${ledgerEntries.deltaAtomic}),0)::text` }).from(ledgerEntries).where(eq(ledgerEntries.account, `user:${userId}`));
  const cfg = config();
  return toJsonSafe({
    wallet,
    policy,
    receipts: receipts.map((x) => ({ ...x.r, query: x.query, workflowStatus: x.status })),
    cmcUsage: cmc,
    spending: spent,
    ledgerNetAtomic: ledger[0]?.total ?? "0",
    paymentMode: cfg.payments.mode,
    network: cfg.payments.mode === "testnet" ? cfg.payments.network : "simulated",
    commercialMonetizationEnabled: cfg.payments.commercialMonetizationEnabled,
  });
}
