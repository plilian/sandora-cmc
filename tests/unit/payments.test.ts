import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { generatePrivateKey } from "viem/accounts";
import { getDb } from "@/lib/db/client";
import { budgetReservations, ledgerEntries, paymentIntents, wallets, workflows } from "@/lib/db/schema";
import { authorizeCharge, BudgetError, buildReceipt, refundCharge, releaseReservation, reserveWorkflowBudget, settleCharge, voidCharge } from "@/lib/payments/service";
import { buildRequirements, signPayment, verifyPaymentLocally } from "@/lib/payments/x402-marketplace";
import { newId } from "@/lib/ids";
import { makeUser } from "../support/helpers";

async function wf(userId: string) {
  const db = await getDb();
  const id = newId("wf");
  await db.insert(workflows).values({ id, userId, query: "test", preference: "balanced", budgetAtomic: 1_000_000n, status: "running" });
  return id;
}

const svc = (userId: string, workflowId: string, key: string, amount = 100_000n) => ({
  userId,
  workflowId,
  category: "marketplace_service" as const,
  amount,
  payee: "creator:test",
  idempotencyKey: key,
  listingId: "marketdna",
});

describe("payments & settlement", () => {
  it("rejects charges without an authorized budget reservation", async () => {
    const u = await makeUser();
    const id = await wf(u.id);
    await expect(authorizeCharge(await getDb(), svc(u.id, id, "k-none"))).rejects.toBeInstanceOf(BudgetError);
  });

  it("cannot reserve more than the available balance", async () => {
    const u = await makeUser();
    const id = await wf(u.id);
    await expect(reserveWorkflowBudget(await getDb(), { userId: u.id, workflowId: id, amount: 6_000_000n })).rejects.toMatchObject({ code: expect.stringMatching(/insufficient_funds|daily_limit/) });
  });

  it("prevents concurrent tasks from overspending the reservation", async () => {
    const u = await makeUser();
    const db = await getDb();
    const id = await wf(u.id);
    await reserveWorkflowBudget(db, { userId: u.id, workflowId: id, amount: 300_000n });
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => authorizeCharge(db, svc(u.id, id, `k-conc-${i}`))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    const [r] = await db.select().from(budgetReservations).where(eq(budgetReservations.workflowId, id));
    expect(r.consumedAtomic).toBe(300_000n);
  });

  it("prevents duplicate payments with idempotency keys", async () => {
    const u = await makeUser();
    const db = await getDb();
    const id = await wf(u.id);
    await reserveWorkflowBudget(db, { userId: u.id, workflowId: id, amount: 500_000n });
    const a = await authorizeCharge(db, svc(u.id, id, "dup-key"));
    const b = await authorizeCharge(db, svc(u.id, id, "dup-key"));
    expect(b.duplicate).toBe(true);
    expect(b.intentId).toBe(a.intentId);
    await settleCharge(db, a.intentId);
    await settleCharge(db, a.intentId); // idempotent settle
    const entries = await db.select().from(ledgerEntries).where(eq(ledgerEntries.paymentIntentId, a.intentId));
    expect(entries.filter((e) => e.kind === "charge")).toHaveLength(1);
  });

  it("settles, voids and refunds with receipts that match the ledger", async () => {
    const u = await makeUser();
    const db = await getDb();
    const id = await wf(u.id);
    await reserveWorkflowBudget(db, { userId: u.id, workflowId: id, amount: 600_000n });
    const ok = await authorizeCharge(db, svc(u.id, id, "s1", 150_000n));
    const failed = await authorizeCharge(db, svc(u.id, id, "s2", 120_000n));
    const refunded = await authorizeCharge(db, svc(u.id, id, "s3", 100_000n));
    await settleCharge(db, ok.intentId);
    await voidCharge(db, failed.intentId, "execution failed");
    await settleCharge(db, refunded.intentId);
    await refundCharge(db, refunded.intentId, "delivered output later retracted");
    await releaseReservation(db, id);

    const receipt = await buildReceipt(db, { workflowId: id, userId: u.id, estimatedTotal: 370_000n, describe: () => "x" });
    expect(receipt.charged).toBe(150_000n);
    expect(receipt.refunded).toBe(100_000n);
    expect(receipt.simulated).toBe(true);
    expect(receipt.lines.every((l) => l.simulated)).toBe(true);
    const statuses = Object.fromEntries(receipt.lines.map((l) => [l.amount, l.status]));
    expect(statuses).toMatchObject({ "150000": "settled", "120000": "voided", "100000": "refunded" });

    const [w] = await db.select().from(wallets).where(eq(wallets.userId, u.id));
    expect(w.balanceAtomic).toBe(5_000_000n - 150_000n);
    expect(w.reservedAtomic).toBe(0n);
    const ledger = await db.select().from(ledgerEntries).where(eq(ledgerEntries.account, `user:${u.id}`));
    expect(ledger.reduce((s, e) => s + e.deltaAtomic, 0n)).toBe(-150_000n);
    const intent = (await db.select().from(paymentIntents).where(eq(paymentIntents.id, ok.intentId)))[0];
    expect(intent.creatorShareAtomic + intent.platformFeeAtomic).toBe(150_000n);
    expect(intent.platformFeeAtomic).toBe(15_000n);
  });

  it("signs x402 EIP-3009 authorizations server-side and rejects tampering", async () => {
    const key = generatePrivateKey();
    const req = buildRequirements(150_000n, "0x271189c860DB25bC43173B0335784aD68a680908");
    expect(req.network).toBe("eip155:84532");
    const payload = await signPayment(key, req, "http://localhost/api/x402/listings/marketdna");
    expect((await verifyPaymentLocally(payload, req)).valid).toBe(true);
    const tampered = { ...payload, payload: { ...(payload.payload as object), authorization: { ...(payload.payload as { authorization: Record<string, string> }).authorization, value: "1500000" } } };
    expect((await verifyPaymentLocally(tampered, { ...req, amount: "1500000" })).reason).toBe("invalid_signature");
    expect((await verifyPaymentLocally(payload, { ...req, payTo: "0x0000000000000000000000000000000000000001" })).reason).toBe("recipient_mismatch");
    expect((await verifyPaymentLocally(payload, req, Date.now() + 3_600_000)).reason).toBe("authorization_expired");
  });
});
