import "server-only";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import type { PaymentRequired, PaymentRequirements } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { toClientEvmSigner } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";

/**
 * Pay-per-request client for CoinMarketCap's official x402 endpoints.
 *
 * Payment requirements are always read from the HTTP 402 response (never hardcoded). Before anything is
 * signed, the requirements pass Sandora policy: allowed network/asset/scheme, per-request ceiling,
 * optional payTo allowlist, and the caller's remaining workflow budget. Signing happens here with a
 * server-side key that no LLM or marketplace agent can reach.
 */

export interface X402PolicyInput {
  maxAmountAtomic: bigint;
  allowedPayTo: string[];
  allowedNetworks: string[];
}

export interface X402PaidResponse {
  response: Response;
  paid: boolean;
  requirement?: PaymentRequirements;
  settlement?: { success: boolean; transaction?: string; network?: string; payer?: string; errorReason?: string };
}

export class X402PolicyError extends Error {
  constructor(
    message: string,
    public readonly requirement?: PaymentRequirements,
  ) {
    super(message);
  }
}

export function selectAllowedRequirement(paymentRequired: PaymentRequired, policy: X402PolicyInput): PaymentRequirements {
  const candidates = paymentRequired.accepts.filter((r) => r.scheme === "exact" && policy.allowedNetworks.includes(r.network));
  if (candidates.length === 0) {
    throw new X402PolicyError(
      `No acceptable x402 payment option (offered: ${paymentRequired.accepts.map((a) => `${a.scheme}@${a.network}`).join(", ") || "none"}).`,
    );
  }
  const affordable = candidates
    .filter((r) => BigInt(r.amount) <= policy.maxAmountAtomic)
    .filter((r) => policy.allowedPayTo.length === 0 || policy.allowedPayTo.includes(r.payTo.toLowerCase()))
    .sort((a, b) => (BigInt(a.amount) < BigInt(b.amount) ? -1 : 1));
  if (affordable.length === 0) {
    const cheapest = candidates.sort((a, b) => (BigInt(a.amount) < BigInt(b.amount) ? -1 : 1))[0];
    throw new X402PolicyError(
      `x402 price ${cheapest.amount} atomic units to ${cheapest.payTo} is outside policy (max ${policy.maxAmountAtomic}, allowlist ${policy.allowedPayTo.length ? "enforced" : "not set"}).`,
      cheapest,
    );
  }
  return affordable[0];
}

export function createCmcX402Fetcher(privateKey: `0x${string}`) {
  const account = privateKeyToAccount(privateKey);
  const signer = toClientEvmSigner(account);

  return {
    payerAddress: account.address,
    async fetchWithPayment(
      url: string,
      init: RequestInit,
      policy: X402PolicyInput,
      authorize: (requirement: PaymentRequirements) => Promise<boolean>,
    ): Promise<X402PaidResponse> {
      const first = await fetch(url, init);
      if (first.status !== 402) return { response: first, paid: false };

      let body: unknown = undefined;
      try {
        body = await first.clone().json();
      } catch {
        body = undefined;
      }
      const selectedHolder: { req?: PaymentRequirements } = {};
      const client = new x402Client((_version, reqs) => {
        const sel = selectAllowedRequirement({ x402Version: _version, accepts: reqs, resource: { url } } as PaymentRequired, policy);
        selectedHolder.req = sel;
        return sel;
      });
      for (const network of policy.allowedNetworks) client.register(network as `${string}:${string}`, new ExactEvmScheme(signer));
      const http = new x402HTTPClient(client);
      const paymentRequired = http.getPaymentRequiredResponse((name) => first.headers.get(name), body);

      // Policy is evaluated before any signature is produced.
      const requirement = selectAllowedRequirement(paymentRequired, policy);
      const ok = await authorize(requirement);
      if (!ok) throw new X402PolicyError("x402 payment not authorized: workflow budget exhausted.", requirement);

      const payload = await http.createPaymentPayload(paymentRequired);
      const headers = new Headers(init.headers);
      for (const [k, v] of Object.entries(http.encodePaymentSignatureHeader(payload))) headers.set(k, v);
      const second = await fetch(url, { ...init, headers });
      let settlement: X402PaidResponse["settlement"];
      try {
        const s = http.getPaymentSettleResponse((name) => second.headers.get(name));
        settlement = { success: s.success, transaction: s.transaction, network: s.network, payer: s.payer, errorReason: s.errorReason };
      } catch {
        settlement = undefined;
      }
      return { response: second, paid: true, requirement: selectedHolder.req ?? requirement, settlement };
    },
  };
}
