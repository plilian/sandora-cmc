import "server-only";
import { HTTPFacilitatorClient } from "@x402/core/server";
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { authorizationTypes, getDefaultAsset, toClientEvmSigner } from "@x402/evm";
import { createPublicClient, http, verifyTypedData, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { config } from "../config";

/**
 * Sandora's own x402 marketplace rail (independent of CoinMarketCap's x402 data payments).
 *
 * Testnet flow (Base Sepolia, USDC):
 *   1. Build PaymentRequirements for the listing (exact scheme, verified platform settlement address).
 *   2. Sign an EIP-3009 transferWithAuthorization with the platform-operated *testnet* payer key — outside any LLM.
 *   3. Verify locally (signature, amount, recipient, expiry), then with the facilitator (/verify).
 *   4. Execute the service. Settlement policy: settle via the facilitator only after successful, validated
 *      delivery; otherwise the unsubmitted authorization expires and nothing is charged.
 *   5. Verify the settlement transaction receipt on-chain.
 */

export function marketplaceAsset() {
  const cfg = config();
  return getDefaultAsset(cfg.payments.network as `${string}:${string}`);
}

export function buildRequirements(amountAtomic: bigint, payTo: string, maxTimeoutSeconds = 600): PaymentRequirements {
  const cfg = config();
  const asset = marketplaceAsset();
  return {
    scheme: "exact",
    network: cfg.payments.network as `${string}:${string}`,
    asset: asset.asset,
    amount: amountAtomic.toString(),
    payTo,
    maxTimeoutSeconds,
    extra: { name: asset.name, version: asset.version },
  };
}

export function chainIdOf(network: string): number {
  const id = Number(network.split(":")[1]);
  if (!Number.isInteger(id)) throw new Error(`Unsupported network ${network}`);
  return id;
}

export interface Eip3009Payload {
  authorization: { from: Hex; to: Hex; value: string; validAfter: string; validBefore: string; nonce: Hex };
  signature: Hex;
}

export async function signPayment(privateKey: Hex, requirements: PaymentRequirements, resourceUrl: string): Promise<PaymentPayload> {
  const account = privateKeyToAccount(privateKey);
  const scheme = new ExactEvmScheme(toClientEvmSigner(account));
  const result = await scheme.createPaymentPayload(2, requirements);
  return { x402Version: 2, resource: { url: resourceUrl }, accepted: requirements, payload: result.payload };
}

/** Local verification before trusting a facilitator: signature, recipient, amount, asset and validity window. */
export async function verifyPaymentLocally(payload: PaymentPayload, requirements: PaymentRequirements, now = Date.now()): Promise<{ valid: boolean; reason?: string; payer?: string; nonce?: string }> {
  const p = payload.payload as unknown as Eip3009Payload;
  if (!p?.authorization || !p.signature) return { valid: false, reason: "missing_authorization" };
  const a = p.authorization;
  if (payload.accepted.scheme !== requirements.scheme || payload.accepted.network !== requirements.network) return { valid: false, reason: "scheme_or_network_mismatch" };
  if (a.to.toLowerCase() !== requirements.payTo.toLowerCase()) return { valid: false, reason: "recipient_mismatch" };
  if (BigInt(a.value) !== BigInt(requirements.amount)) return { valid: false, reason: "amount_mismatch" };
  const nowS = Math.floor(now / 1000);
  if (Number(a.validBefore) <= nowS) return { valid: false, reason: "authorization_expired" };
  if (Number(a.validAfter) > nowS) return { valid: false, reason: "authorization_not_yet_valid" };
  const extra = requirements.extra as { name?: string; version?: string };
  const ok = await verifyTypedData({
    address: a.from,
    domain: { name: extra.name, version: extra.version, chainId: chainIdOf(requirements.network), verifyingContract: requirements.asset as Hex },
    types: authorizationTypes,
    primaryType: "TransferWithAuthorization",
    message: { from: a.from, to: a.to, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce },
    signature: p.signature,
  } as unknown as Parameters<typeof verifyTypedData>[0]);
  return ok ? { valid: true, payer: a.from, nonce: a.nonce } : { valid: false, reason: "invalid_signature" };
}

export function facilitator() {
  return new HTTPFacilitatorClient({ url: config().payments.facilitatorUrl });
}

export async function verifyOnChain(txHash: Hex): Promise<{ verified: boolean; detail: Record<string, unknown> }> {
  try {
    const client = createPublicClient({ chain: baseSepolia, transport: http(config().payments.rpcUrl) });
    const receipt = await client.waitForTransactionReceipt({ hash: txHash, timeout: 30_000 });
    return { verified: receipt.status === "success", detail: { blockNumber: receipt.blockNumber.toString(), status: receipt.status } };
  } catch (err) {
    return { verified: false, detail: { error: (err as Error).message } };
  }
}
