import "server-only";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "./db/client";
import { auditLogs, executions, ledgerEntries, listings, paymentIntents, refunds, settlements, toolCalls, users, validationResults, wallets, workflows } from "./db/schema";
import { getGateway, getMcp } from "./cmc";
import { config } from "./config";
import { toJsonSafe } from "./json-safe";
import { llmLabel } from "./llm/adapter";
import { dbDriver } from "./db/client";

export async function adminOverview() {
  const db = await getDb();
  const cfg = config();
  const [userRows, listingRows, failed, incidents, usage, intents, ledger, settles, refundRows, audits, wfStats] = await Promise.all([
    db.select({ id: users.id, email: users.email, name: users.name, role: users.role, status: users.status, createdAt: users.createdAt }).from(users).where(sql`${users.role} <> 'system'`).orderBy(desc(users.createdAt)).limit(200),
    db.select().from(listings).orderBy(desc(listings.updatedAt)),
    db.select({ id: executions.id, listingId: executions.listingId, versionId: executions.versionId, status: executions.status, error: executions.error, context: executions.context, startedAt: executions.startedAt, workflowId: executions.workflowId }).from(executions).where(inArray(executions.status, ["failed", "timeout", "invalid_output", "policy_violation"])).orderBy(desc(executions.startedAt)).limit(100),
    db.select().from(validationResults).where(eq(validationResults.status, "contradicted")).orderBy(desc(validationResults.createdAt)).limit(100),
    db
      .select({
        provider: toolCalls.provider,
        endpoint: toolCalls.endpoint,
        calls: sql<number>`count(*)::int`,
        errors: sql<number>`sum(case when ${toolCalls.ok} then 0 else 1 end)::int`,
        cacheHits: sql<number>`sum(case when ${toolCalls.cacheHit} then 1 else 0 end)::int`,
        deduped: sql<number>`sum(case when ${toolCalls.deduped} then 1 else 0 end)::int`,
        credits: sql<number>`coalesce(sum(${toolCalls.creditCount}),0)::int`,
        avgLatency: sql<number>`coalesce(avg(${toolCalls.latencyMs}),0)::int`,
        cost: sql<string>`coalesce(sum(${toolCalls.costAtomic}),0)::text`,
      })
      .from(toolCalls)
      .groupBy(toolCalls.provider, toolCalls.endpoint),
    db.select({ category: paymentIntents.category, status: paymentIntents.status, rail: paymentIntents.rail, n: sql<number>`count(*)::int`, total: sql<string>`coalesce(sum(${paymentIntents.amountAtomic}),0)::text` }).from(paymentIntents).groupBy(paymentIntents.category, paymentIntents.status, paymentIntents.rail),
    db.select({ account: ledgerEntries.account, total: sql<string>`coalesce(sum(${ledgerEntries.deltaAtomic}),0)::text` }).from(ledgerEntries).groupBy(ledgerEntries.account),
    db.select({ n: sql<number>`count(*)::int`, total: sql<string>`coalesce(sum(${settlements.amountAtomic}),0)::text` }).from(settlements).where(eq(settlements.status, "settled")),
    db.select().from(refunds).orderBy(desc(refunds.createdAt)).limit(50),
    db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
    db.select({ status: workflows.status, n: sql<number>`count(*)::int` }).from(workflows).groupBy(workflows.status),
  ]);
  const walletSum = await db.select({ reserved: sql<string>`coalesce(sum(${wallets.reservedAtomic}),0)::text` }).from(wallets);
  const ledgerTotal = ledger.reduce((s, l) => s + BigInt(l.total), 0n);
  const settledIntents = intents.filter((i) => i.status === "settled").reduce((s, i) => s + BigInt(i.total), 0n);
  return toJsonSafe({
    users: userRows,
    listings: listingRows,
    failedExecutions: failed,
    validationIncidents: incidents,
    apiUsage: usage,
    capabilityMatrix: getGateway().capabilityMatrix(),
    mcp: getMcp().status(),
    payments: {
      intents,
      ledger,
      settlements: settles[0],
      refunds: refundRows,
      reconciliation: {
        ledgerBalances: ledgerTotal.toString(),
        ledgerBalanced: ledgerTotal === 0n,
        settledIntentsAtomic: settledIntents.toString(),
        settlementsAtomic: settles[0]?.total ?? "0",
        intentsMatchSettlements: settledIntents.toString() === (settles[0]?.total ?? "0"),
        outstandingReservationsAtomic: walletSum[0]?.reserved ?? "0",
      },
    },
    workflows: wfStats,
    audit: audits,
    settings: {
      cmcMode: cfg.cmc.mode,
      mcpEnabled: cfg.cmc.mcp.enabled,
      cmcX402Enabled: cfg.cmc.x402.enabled,
      llm: llmLabel(),
      paymentMode: cfg.payments.mode,
      platformFeeBps: cfg.payments.platformFeeBps,
      commercialMonetizationEnabled: cfg.payments.commercialMonetizationEnabled,
      facilitator: cfg.payments.mode === "testnet" ? cfg.payments.facilitatorUrl : null,
      network: cfg.payments.mode === "testnet" ? cfg.payments.network : "simulated",
      database: await dbDriver(),
      sessionSecret: cfg.usingDevSessionSecret ? "development default (set SESSION_SECRET)" : "configured",
      rateLimitPerMinute: cfg.cmc.rateLimitPerMinute,
      cacheTtlSeconds: cfg.cmc.ttl,
    },
  });
}
