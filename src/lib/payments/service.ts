import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import type { Hex } from "viem";
import { config } from "../config";
import type { DB, DbOrTx } from "../db/client";
import {
  budgetReservations,
  ledgerEntries,
  paymentIntents,
  paymentReceipts,
  refunds,
  settlements,
  spendingPolicies,
  wallets,
} from "../db/schema";
import { newId } from "../ids";
import { audit } from "../audit";
import { splitServicePrice, type Atomic } from "../money";
import { buildRequirements, facilitator, signPayment, verifyOnChain, verifyPaymentLocally } from "./x402-marketplace";

/**
 * Payment & settlement service. Integer atomic USDC units only. Every paid operation:
 *   reservation (per workflow, concurrency-safe) → authorization (idempotent intent) → execution →
 *   settlement (only after successful, validated delivery) or void (nothing charged).
 * Signing happens here, server-side, never inside an LLM or an agent.
 */

export type Category = "marketplace_service" | "cmc_data" | "orchestration" | "network";

export class BudgetError extends Error {
  constructor(
    public readonly code: "insufficient_funds" | "daily_limit" | "reservation_exceeded" | "no_reservation" | "payment_verification_failed",
    message: string,
  ) {
    super(message);
  }
}

/** In-memory only: signed authorizations awaiting settlement. Lost on restart → they expire unsubmitted (no charge). */
const g = globalThis as unknown as { __sandoraPending?: Map<string, { payload: PaymentPayload; requirements: PaymentRequirements }> };
const pendingAuthorizations = (g.__sandoraPending ??= new Map());

function startOfUtcDay(d = new Date()) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function railForMode(): "simulated" | "x402-testnet" {
  return config().payments.mode === "testnet" ? "x402-testnet" : "simulated";
}

export async function getWallet(db: DbOrTx, userId: string) {
  const [w] = await db.select().from(wallets).where(eq(wallets.userId, userId));
  return w ?? null;
}

export async function getPolicy(db: DbOrTx, userId: string) {
  const [p] = await db.select().from(spendingPolicies).where(eq(spendingPolicies.userId, userId));
  return p ?? null;
}

/* ─────────────── reservations ─────────────── */

export async function reserveWorkflowBudget(db: DB, args: { userId: string; workflowId: string; amount: Atomic }): Promise<string> {
  return db.transaction(async (tx) => {
    // Serialize reservations per user (row lock) so concurrent workflows cannot both pass the daily-limit check.
    await tx.select({ id: wallets.id }).from(wallets).where(eq(wallets.userId, args.userId)).for("update");
    const existing = await tx.select().from(budgetReservations).where(eq(budgetReservations.workflowId, args.workflowId));
    if (existing.length) return existing[0].id; // idempotent

    const policy = await getPolicy(tx, args.userId);
    if (policy) {
      const today = await tx
        .select({ total: sql<string>`coalesce(sum(${budgetReservations.amountAtomic} - ${budgetReservations.releasedAtomic}), 0)` })
        .from(budgetReservations)
        .where(and(eq(budgetReservations.userId, args.userId), gte(budgetReservations.createdAt, startOfUtcDay())));
      const used = BigInt(today[0]?.total ?? "0");
      if (used + args.amount > policy.dailyLimitAtomic) {
        throw new BudgetError("daily_limit", `Daily spending limit reached (${used} + ${args.amount} > ${policy.dailyLimitAtomic} atomic units).`);
      }
    }

    // Atomic, conditional reservation: fails if available balance is insufficient, even under concurrency.
    const updated = await tx
      .update(wallets)
      .set({ reservedAtomic: sql`${wallets.reservedAtomic} + ${args.amount}`, updatedAt: new Date() })
      .where(and(eq(wallets.userId, args.userId), sql`${wallets.balanceAtomic} - ${wallets.reservedAtomic} >= ${args.amount}`))
      .returning({ id: wallets.id });
    if (!updated.length) throw new BudgetError("insufficient_funds", "Insufficient available balance to reserve this workflow's budget.");

    const id = newId("res");
    await tx.insert(budgetReservations).values({ id, workflowId: args.workflowId, userId: args.userId, walletId: updated[0].id, amountAtomic: args.amount });
    await audit(tx, { actorType: "system", action: "budget.reserve", targetType: "workflow", targetId: args.workflowId, details: { amount: args.amount } });
    return id;
  });
}

async function consumeReservation(tx: DbOrTx, workflowId: string, amount: Atomic) {
  const res = await tx
    .update(budgetReservations)
    .set({ consumedAtomic: sql`${budgetReservations.consumedAtomic} + ${amount}`, updatedAt: new Date() })
    .where(
      and(
        eq(budgetReservations.workflowId, workflowId),
        eq(budgetReservations.status, "active"),
        sql`${budgetReservations.consumedAtomic} + ${budgetReservations.releasedAtomic} + ${amount} <= ${budgetReservations.amountAtomic}`,
      ),
    )
    .returning({ id: budgetReservations.id });
  if (!res.length) throw new BudgetError("reservation_exceeded", "This charge would exceed the workflow's reserved budget.");
}

async function returnToReservation(tx: DbOrTx, workflowId: string, amount: Atomic) {
  await tx
    .update(budgetReservations)
    .set({ consumedAtomic: sql`greatest(${budgetReservations.consumedAtomic} - ${amount}, 0)`, updatedAt: new Date() })
    .where(eq(budgetReservations.workflowId, workflowId));
}

export async function releaseReservation(db: DB, workflowId: string) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(budgetReservations).where(eq(budgetReservations.workflowId, workflowId));
    if (!r || r.status !== "active") return;
    // Any authorization still pending at release time is voided first (pay-on-delivery policy).
    const open = await tx.select().from(paymentIntents).where(and(eq(paymentIntents.workflowId, workflowId), eq(paymentIntents.status, "authorized")));
    for (const i of open) await voidInTx(tx, i.id, "Released before settlement");
    const [fresh] = await tx.select().from(budgetReservations).where(eq(budgetReservations.workflowId, workflowId));
    const unused = fresh.amountAtomic - fresh.consumedAtomic - fresh.releasedAtomic;
    await tx.update(budgetReservations).set({ releasedAtomic: fresh.releasedAtomic + unused, status: "released", updatedAt: new Date() }).where(eq(budgetReservations.id, fresh.id));
    if (unused > 0n) await tx.update(wallets).set({ reservedAtomic: sql`${wallets.reservedAtomic} - ${unused}`, updatedAt: new Date() }).where(eq(wallets.id, fresh.walletId));
  });
}

/* ─────────────── authorization ─────────────── */

export interface AuthorizeArgs {
  userId: string;
  workflowId: string;
  stepId?: string | null;
  executionId?: string | null;
  listingId?: string | null;
  category: Category;
  amount: Atomic;
  payee: string;
  idempotencyKey: string;
  resourceUrl?: string;
  rail?: "simulated" | "x402-testnet" | "cmc-x402" | "internal";
  payToAddress?: string | null;
}

export async function authorizeCharge(db: DB, a: AuthorizeArgs): Promise<{ intentId: string; duplicate: boolean; rail: string }> {
  const rail = a.rail ?? (a.category === "marketplace_service" ? railForMode() : "internal");
  const split = a.category === "marketplace_service" ? splitServicePrice(a.amount, config().payments.platformFeeBps) : { creator: 0n, platform: 0n };

  const created = await db.transaction(async (tx) => {
    const dupe = await tx.select().from(paymentIntents).where(eq(paymentIntents.idempotencyKey, a.idempotencyKey));
    if (dupe.length) return { intentId: dupe[0].id, duplicate: true };
    if (a.amount > 0n) await consumeReservation(tx, a.workflowId, a.amount);
    const id = newId("pi");
    await tx.insert(paymentIntents).values({
      id,
      idempotencyKey: a.idempotencyKey,
      userId: a.userId,
      workflowId: a.workflowId,
      stepId: a.stepId ?? null,
      executionId: a.executionId ?? null,
      listingId: a.listingId ?? null,
      category: a.category,
      rail,
      payee: a.payee,
      payToAddress: a.payToAddress ?? null,
      amountAtomic: a.amount,
      creatorShareAtomic: split.creator,
      platformFeeAtomic: split.platform,
      status: "authorized",
    });
    return { intentId: id, duplicate: false };
  });
  if (created.duplicate) return { ...created, rail };

  if (rail === "x402-testnet" && a.amount > 0n) {
    const cfg = config();
    const payTo = cfg.payments.platformPayoutAddress!;
    const requirements = buildRequirements(a.amount, payTo);
    try {
      const payload = await signPayment(cfg.payments.testnetPayerKey!, requirements, a.resourceUrl ?? `${cfg.appUrl}/api/x402/listings/${a.listingId}`);
      const local = await verifyPaymentLocally(payload, requirements);
      if (!local.valid) throw new BudgetError("payment_verification_failed", `Local x402 verification failed: ${local.reason}`);
      const remote = await facilitator().verify(payload, requirements);
      if (!remote.isValid) throw new BudgetError("payment_verification_failed", `Facilitator rejected authorization: ${remote.invalidReason ?? "unknown"}`);
      const validBefore = new Date(Number((payload.payload as { authorization: { validBefore: string } }).authorization.validBefore) * 1000);
      await db.update(paymentIntents).set({ requirements, payToAddress: payTo, authorizationNonce: local.nonce!, validBefore, updatedAt: new Date() }).where(eq(paymentIntents.id, created.intentId));
      pendingAuthorizations.set(created.intentId, { payload, requirements });
    } catch (err) {
      await markFailed(db, created.intentId, (err as Error).message);
      throw err instanceof BudgetError ? err : new BudgetError("payment_verification_failed", (err as Error).message);
    }
  }
  return { intentId: created.intentId, duplicate: false, rail };
}

async function markFailed(db: DB, intentId: string, reason: string) {
  await db.transaction(async (tx) => {
    const [i] = await tx.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
    if (!i || i.status !== "authorized") return;
    await tx.update(paymentIntents).set({ status: "failed", failureReason: reason, updatedAt: new Date() }).where(eq(paymentIntents.id, intentId));
    if (i.workflowId && i.amountAtomic > 0n) await returnToReservation(tx, i.workflowId, i.amountAtomic);
  });
}

/* ─────────────── settlement / void / refund ─────────────── */

async function postLedger(tx: DbOrTx, intentId: string, entries: Array<[string, Atomic, string]>) {
  for (const [account, delta, kind] of entries) {
    if (delta === 0n) continue;
    await tx.insert(ledgerEntries).values({ id: newId("le"), account, deltaAtomic: delta, paymentIntentId: intentId, kind });
  }
}

export async function settleCharge(db: DB, intentId: string): Promise<{ status: "settled" | "failed"; txHash?: string | null }> {
  const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
  if (!intent) throw new Error("Unknown payment intent");
  if (intent.status === "settled") return { status: "settled" }; // idempotent
  if (intent.status !== "authorized") return { status: "failed" };

  let txHash: string | null = null;
  let network = intent.rail === "simulated" ? "simulated" : intent.rail === "internal" ? "internal" : config().payments.network;
  let onChain = false;
  let verification: Record<string, unknown> | null = null;

  if (intent.rail === "x402-testnet" && intent.amountAtomic > 0n) {
    const pending = pendingAuthorizations.get(intentId);
    if (!pending) {
      await db.update(paymentIntents).set({ status: "expired", failureReason: "Signed authorization no longer available (process restart) — not submitted, nothing charged", updatedAt: new Date() }).where(eq(paymentIntents.id, intentId));
      if (intent.workflowId) await db.transaction((tx) => returnToReservation(tx, intent.workflowId!, intent.amountAtomic));
      return { status: "failed" };
    }
    await db.update(paymentIntents).set({ status: "submitted", updatedAt: new Date() }).where(eq(paymentIntents.id, intentId));
    try {
      const res = await facilitator().settle(pending.payload, pending.requirements);
      pendingAuthorizations.delete(intentId);
      if (!res.success) throw new Error(res.errorReason ?? "settlement failed");
      txHash = res.transaction;
      network = res.network;
      const v = await verifyOnChain(res.transaction as Hex);
      onChain = v.verified;
      verification = v.detail;
    } catch (err) {
      await db.transaction(async (tx) => {
        await tx.update(paymentIntents).set({ status: "failed", failureReason: (err as Error).message, updatedAt: new Date() }).where(eq(paymentIntents.id, intentId));
        await tx.insert(settlements).values({ id: newId("set"), paymentIntentId: intentId, rail: intent.rail, network, txHash: null, amountAtomic: intent.amountAtomic, status: "failed", verification: { error: (err as Error).message } });
        if (intent.workflowId) await returnToReservation(tx, intent.workflowId, intent.amountAtomic);
      });
      return { status: "failed" };
    }
  }

  await db.transaction(async (tx) => {
    const moved = await tx
      .update(paymentIntents)
      .set({ status: "settled", updatedAt: new Date() })
      .where(and(eq(paymentIntents.id, intentId), inArray(paymentIntents.status, ["authorized", "submitted"])))
      .returning({ id: paymentIntents.id });
    if (!moved.length) return; // concurrent settle already handled it
    await tx.insert(settlements).values({
      id: newId("set"),
      paymentIntentId: intentId,
      rail: intent.rail,
      network,
      txHash,
      amountAtomic: intent.amountAtomic,
      status: "settled",
      onChainVerified: onChain,
      verification,
    });
    if (intent.amountAtomic > 0n && intent.userId) {
      await tx
        .update(wallets)
        .set({ balanceAtomic: sql`${wallets.balanceAtomic} - ${intent.amountAtomic}`, reservedAtomic: sql`${wallets.reservedAtomic} - ${intent.amountAtomic}`, updatedAt: new Date() })
        .where(eq(wallets.userId, intent.userId));
    }
    const payeeAccount = intent.category === "marketplace_service" ? intent.payee : intent.category === "cmc_data" ? "cmc:data" : "platform:orchestration";
    await postLedger(tx, intentId, [
      [`user:${intent.userId}`, -intent.amountAtomic, "charge"],
      [payeeAccount, intent.category === "marketplace_service" ? intent.creatorShareAtomic : intent.amountAtomic, "revenue"],
      ["platform:fees", intent.platformFeeAtomic, "platform_fee"],
    ]);
  });
  return { status: "settled", txHash };
}

async function voidInTx(tx: DbOrTx, intentId: string, reason: string) {
  const [i] = await tx.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
  if (!i || i.status !== "authorized") return;
  await tx.update(paymentIntents).set({ status: "voided", failureReason: reason, updatedAt: new Date() }).where(eq(paymentIntents.id, intentId));
  if (i.workflowId && i.amountAtomic > 0n) await returnToReservation(tx, i.workflowId, i.amountAtomic);
  pendingAuthorizations.delete(intentId);
}

/** Cancel an authorization that will not be settled (failed or invalid delivery). Nothing is charged. */
export async function voidCharge(db: DB, intentId: string, reason: string) {
  await db.transaction((tx) => voidInTx(tx, intentId, reason));
}

/** Refund a settled charge. Simulated: immediate. Testnet on-chain: recorded as refund_pending for manual payout. */
export async function refundCharge(db: DB, intentId: string, reason: string) {
  await db.transaction(async (tx) => {
    const [i] = await tx.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
    if (!i || i.status !== "settled") return;
    const exists = await tx.select().from(refunds).where(eq(refunds.paymentIntentId, intentId));
    if (exists.length) return;
    if (i.rail === "simulated" || i.rail === "internal") {
      await tx.update(wallets).set({ balanceAtomic: sql`${wallets.balanceAtomic} + ${i.amountAtomic}`, updatedAt: new Date() }).where(eq(wallets.userId, i.userId!));
      await postLedger(tx, intentId, [
        [`user:${i.userId}`, i.amountAtomic, "refund"],
        [i.category === "marketplace_service" ? i.payee : "platform:orchestration", -(i.category === "marketplace_service" ? i.creatorShareAtomic : i.amountAtomic), "refund"],
        ["platform:fees", -i.platformFeeAtomic, "refund"],
      ]);
      await tx.insert(refunds).values({ id: newId("rf"), paymentIntentId: intentId, amountAtomic: i.amountAtomic, reason, status: "completed", completedAt: new Date() });
      await tx.update(paymentIntents).set({ status: "refunded", updatedAt: new Date() }).where(eq(paymentIntents.id, intentId));
    } else {
      await tx.insert(refunds).values({ id: newId("rf"), paymentIntentId: intentId, amountAtomic: i.amountAtomic, reason, status: "pending" });
      await tx.update(paymentIntents).set({ status: "refund_pending", updatedAt: new Date() }).where(eq(paymentIntents.id, intentId));
    }
    await audit(tx, { actorType: "system", action: "payment.refund", targetType: "payment_intent", targetId: intentId, details: { reason } });
  });
}

/** Record a CoinMarketCap x402 data payment made by the gateway (settlement handled by CMC's facilitator). */
export async function recordCmcX402Payment(
  db: DB,
  args: { userId: string; workflowId: string; intentId: string; success: boolean; txHash?: string; network: string; reason?: string },
) {
  if (args.success) {
    await db.transaction(async (tx) => {
      const moved = await tx.update(paymentIntents).set({ status: "settled", updatedAt: new Date() }).where(and(eq(paymentIntents.id, args.intentId), eq(paymentIntents.status, "authorized"))).returning();
      if (!moved.length) return;
      const i = moved[0];
      await tx.insert(settlements).values({ id: newId("set"), paymentIntentId: i.id, rail: "cmc-x402", network: args.network, txHash: args.txHash ?? null, amountAtomic: i.amountAtomic, status: "settled", onChainVerified: false, verification: { note: "Settled by CoinMarketCap's facilitator (PAYMENT-RESPONSE header)" } });
      await tx.update(wallets).set({ balanceAtomic: sql`${wallets.balanceAtomic} - ${i.amountAtomic}`, reservedAtomic: sql`${wallets.reservedAtomic} - ${i.amountAtomic}`, updatedAt: new Date() }).where(eq(wallets.userId, args.userId));
      await postLedger(tx, i.id, [[`user:${args.userId}`, -i.amountAtomic, "charge"], ["cmc:data", i.amountAtomic, "data_cost"]]);
    });
  } else {
    await voidCharge(db, args.intentId, args.reason ?? "CMC x402 request failed — no charge (pay-on-success)");
  }
}

/* ─────────────── receipts ─────────────── */

export interface ReceiptLine {
  intentId: string;
  category: Category;
  description: string;
  listingId: string | null;
  amount: string;
  creatorShare: string;
  platformFee: string;
  status: string;
  rail: string;
  txHash: string | null;
  network: string | null;
  onChainVerified: boolean;
  simulated: boolean;
  failureReason: string | null;
}

export async function buildReceipt(db: DB, args: { workflowId: string; userId: string; estimatedTotal: Atomic; describe: (i: typeof paymentIntents.$inferSelect) => string }) {
  const intents = await db.select().from(paymentIntents).where(eq(paymentIntents.workflowId, args.workflowId));
  const sets = intents.length ? await db.select().from(settlements).where(inArray(settlements.paymentIntentId, intents.map((i) => i.id))) : [];
  const lines: ReceiptLine[] = intents.map((i) => {
    const s = sets.find((x) => x.paymentIntentId === i.id);
    return {
      intentId: i.id,
      category: i.category,
      description: args.describe(i),
      listingId: i.listingId,
      amount: i.amountAtomic.toString(),
      creatorShare: i.creatorShareAtomic.toString(),
      platformFee: i.platformFeeAtomic.toString(),
      status: i.status,
      rail: i.rail,
      txHash: s?.txHash ?? null,
      network: s?.network ?? null,
      onChainVerified: s?.onChainVerified ?? false,
      simulated: i.rail === "simulated" || i.rail === "internal",
      failureReason: i.failureReason,
    };
  });
  const charged = intents.filter((i) => i.status === "settled").reduce((s, i) => s + i.amountAtomic, 0n);
  const refunded = intents.filter((i) => i.status === "refunded").reduce((s, i) => s + i.amountAtomic, 0n);
  const simulated = intents.every((i) => i.rail === "simulated" || i.rail === "internal");
  const rail = intents.find((i) => i.category === "marketplace_service")?.rail ?? railForMode();
  const id = newId("rcpt");
  await db
    .insert(paymentReceipts)
    .values({ id, workflowId: args.workflowId, userId: args.userId, rail, simulated, lines, estimatedTotalAtomic: args.estimatedTotal, chargedTotalAtomic: charged, refundedTotalAtomic: refunded })
    .onConflictDoUpdate({ target: paymentReceipts.workflowId, set: { lines, chargedTotalAtomic: charged, refundedTotalAtomic: refunded, simulated, rail } });
  return { lines, charged, refunded, simulated, rail };
}
