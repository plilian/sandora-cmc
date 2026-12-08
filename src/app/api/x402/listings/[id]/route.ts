import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import type { PaymentRequired } from "@x402/core/types";
import { config } from "@/lib/config";
import { getDb } from "@/lib/db/client";
import { agentManifests, executions, ledgerEntries, listingVersions, listings, paymentIntents, settlements } from "@/lib/db/schema";
import { getGateway, getMcp } from "@/lib/cmc";
import { handle, HttpError, json, limit } from "@/lib/http";
import { newId } from "@/lib/ids";
import { toJsonSafe } from "@/lib/json-safe";
import { splitServicePrice } from "@/lib/money";
import { audit } from "@/lib/audit";
import { PROTOCOL_VERSION, type AgentInput, type Manifest } from "@/lib/agents/contract";
import { executeListingVersion } from "@/lib/agents/runtime";
import { extractIntent } from "@/lib/orchestrator/intent";
import { resolveEntities } from "@/lib/orchestrator/entities";
import { ReferenceProvider } from "@/lib/validation/reference";
import { validateOutput } from "@/lib/validation/validator";
import { refreshReputation } from "@/lib/validation/reputation";
import { capabilityById } from "@/lib/registry/capabilities";
import { buildRequirements, facilitator, verifyOnChain, verifyPaymentLocally } from "@/lib/payments/x402-marketplace";

/**
 * Machine-to-machine access to a single listing, paid with x402 (Base Sepolia USDC in testnet mode).
 * No payment header → HTTP 402 with PaymentRequirements. Valid payment → the listing runs, its output is
 * validated, and the authorization is settled only if delivery passed validation (otherwise it is not submitted).
 */

const Body = z.object({ query: z.string().trim().min(3).max(1000), holdings: z.string().max(500).optional() });

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const cfg = config();
  await limit("x402", 30);
  const { id } = await ctx.params;
  if (cfg.payments.mode !== "testnet") {
    throw new HttpError(501, "The x402 paywall is available when PAYMENT_MODE=testnet (Base Sepolia). This instance runs simulated payments.");
  }
  const db = await getDb();
  const [row] = await db.select({ l: listings, v: listingVersions }).from(listings).innerJoin(listingVersions, eq(listingVersions.id, listings.currentVersionId)).where(eq(listings.id, id));
  if (!row || row.l.status !== "approved" || row.v.status !== "approved") throw new HttpError(404, "Listing not available");
  const requirements = buildRequirements(row.v.priceAtomic, cfg.payments.platformPayoutAddress!);
  const resourceUrl = `${cfg.appUrl}/api/x402/listings/${id}`;
  const header = req.headers.get("payment-signature") ?? req.headers.get("x-payment");

  if (!header) {
    const pr: PaymentRequired = { x402Version: 2, error: "Payment required", resource: { url: resourceUrl, description: `${row.l.name} — one execution`, mimeType: "application/json" }, accepts: [requirements] };
    return new NextResponse(JSON.stringify(pr), { status: 402, headers: { "content-type": "application/json", "PAYMENT-REQUIRED": encodePaymentRequiredHeader(pr) } });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "Body must be JSON");
  }
  const body = Body.safeParse(raw);
  if (!body.success) throw new HttpError(422, "Invalid request body");

  const payload = decodePaymentSignatureHeader(header);
  const local = await verifyPaymentLocally(payload, requirements);
  if (!local.valid) throw new HttpError(402, `Payment rejected: ${local.reason}`);
  const remote = await facilitator().verify(payload, requirements);
  if (!remote.isValid) throw new HttpError(402, `Payment rejected by facilitator: ${remote.invalidReason ?? "invalid"}`);

  const split = splitServicePrice(row.v.priceAtomic, cfg.payments.platformFeeBps);
  const intentId = newId("pi");
  try {
    await db.insert(paymentIntents).values({ id: intentId, idempotencyKey: `x402:${local.nonce}`, userId: null, listingId: id, category: "marketplace_service", rail: "x402-testnet", payee: `creator:${row.l.creatorId}`, payToAddress: requirements.payTo, amountAtomic: row.v.priceAtomic, creatorShareAtomic: split.creator, platformFeeAtomic: split.platform, status: "authorized", requirements, authorizationNonce: local.nonce, validBefore: new Date(Number((payload.payload as { authorization: { validBefore: string } }).authorization.validBefore) * 1000) });
  } catch {
    throw new HttpError(409, "This payment authorization was already used (replay rejected)");
  }

  const [m] = await db.select().from(agentManifests).where(eq(agentManifests.versionId, row.v.id));
  const manifest = m.manifest as Manifest;
  const executionId = newId("exe");
  const gw = getGateway();
  const { intent } = await extractIntent(body.data.query, body.data.holdings);
  const resolution = await resolveEntities(gw, intent, { executionId });
  const input: AgentInput = { protocol: PROTOCOL_VERSION, requestId: executionId, task: { capability: manifest.capabilities[0], capabilities: manifest.capabilities, instruction: body.data.query, params: { ...intent.params } }, assets: resolution.assets, holdings: manifest.permissions.includes("portfolio.holdings") ? resolution.holdings : undefined, referenceTimestamp: new Date().toISOString(), limits: manifest.limits };
  await db.insert(executions).values({ id: executionId, listingId: id, versionId: row.v.id, context: "workflow", status: "running", input: toJsonSafe(input) as object });
  const outcome = await executeListingVersion({ manifest, input, gateway: gw, mcp: getMcp(), gatewayCtx: { executionId } });
  const validation = outcome.output ? await validateOutput(outcome.output, { refs: new ReferenceProvider(gw, { executionId }), assets: resolution.assets, holdings: resolution.holdings }, { factual: manifest.capabilities.some((c) => capabilityById(c)?.factual) }) : null;
  const passed = outcome.status === "succeeded" && !!validation?.passed;
  await db.update(executions).set({ status: passed ? "succeeded" : outcome.status === "succeeded" ? "invalid_output" : outcome.status, finishedAt: new Date(), latencyMs: outcome.latencyMs, output: outcome.output ? (toJsonSafe(outcome.output) as object) : null, error: outcome.error, validationSummary: validation ? { counts: validation.counts, passed: validation.passed } : null, completeness: validation?.completeness ?? null, costAtomic: row.v.priceAtomic, toolCallCount: outcome.toolCallCount }).where(eq(executions.id, executionId));
  await refreshReputation(db, row.v.id);

  if (!passed) {
    await db.update(paymentIntents).set({ status: "voided", failureReason: "Delivery failed validation — authorization not submitted", executionId }).where(eq(paymentIntents.id, intentId));
    return json({ charged: false, status: outcome.status, error: outcome.error ?? "Output failed validation", validation: validation && { counts: validation.counts, policyViolations: validation.policyViolations } }, { status: 422 });
  }

  const settle = await facilitator().settle(payload, requirements);
  if (!settle.success) {
    await db.update(paymentIntents).set({ status: "failed", failureReason: settle.errorReason ?? "settlement failed", executionId }).where(eq(paymentIntents.id, intentId));
    throw new HttpError(402, `Settlement failed: ${settle.errorReason ?? "unknown"}`);
  }
  const onchain = await verifyOnChain(settle.transaction as `0x${string}`);
  await db.transaction(async (tx) => {
    await tx.update(paymentIntents).set({ status: "settled", executionId, updatedAt: new Date() }).where(eq(paymentIntents.id, intentId));
    await tx.insert(settlements).values({ id: newId("set"), paymentIntentId: intentId, rail: "x402-testnet", network: settle.network, txHash: settle.transaction, amountAtomic: row.v.priceAtomic, status: "settled", onChainVerified: onchain.verified, verification: onchain.detail });
    for (const [account, delta, kind] of [[`x402:${local.payer}`, -row.v.priceAtomic, "charge"], [`creator:${row.l.creatorId}`, split.creator, "revenue"], ["platform:fees", split.platform, "platform_fee"]] as const) {
      await tx.insert(ledgerEntries).values({ id: newId("le"), account, deltaAtomic: delta, paymentIntentId: intentId, kind });
    }
    await audit(tx, { actorType: "agent", actorId: local.payer ?? null, action: "x402.paid_execution", targetType: "listing", targetId: id, details: { tx: settle.transaction, executionId } });
  });
  const res = json({ charged: true, transaction: settle.transaction, network: settle.network, onChainVerified: onchain.verified, output: outcome.output, validation: { counts: validation!.counts } });
  res.headers.set("PAYMENT-RESPONSE", encodePaymentResponseHeader(settle));
  return res;
});
