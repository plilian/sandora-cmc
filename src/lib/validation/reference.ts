import "server-only";
import type { CmcGateway, GatewayCallContext, GatewayResult } from "../cmc/gateway";
import type { AssetLiquidations, AssetQuote, DerivativesMarkets, DexPool, DexSecurity, FearGreed, GlobalMetrics, LiquidationWindowSet } from "../cmc/normalize";

/**
 * Per-workflow reference data access for validation. All lookups go through the gateway, so they share the
 * workflow's cache snapshot: a claim produced from the same snapshot is compared against the same timestamped
 * values, avoiding false contradictions caused by normal market movement between requests.
 */

export type Ref<T> =
  | { ok: true; value: T; timestamp: string | null; requestId: string; fixture: boolean }
  | { ok: false; kind: "unavailable" | "not_found"; message: string };

export class ReferenceProvider {
  private quoteCache = new Map<number, Promise<Ref<AssetQuote>>>();
  private memo = new Map<string, Promise<Ref<unknown>>>();

  constructor(
    private readonly gw: CmcGateway,
    private readonly ctx: GatewayCallContext,
  ) {}

  private wrap<T, R>(res: GatewayResult<T>, pick: (data: T) => R | null | undefined, ts?: (r: R) => string | null): Ref<R> {
    if (!res.ok) return { ok: false, kind: "unavailable", message: `${res.meta.endpoint}: ${res.error.message}` };
    const v = pick(res.data);
    if (v === null || v === undefined) return { ok: false, kind: "not_found", message: `No reference record in ${res.meta.endpoint}` };
    return { ok: true, value: v, timestamp: (ts ? ts(v) : null) ?? res.meta.sourceTimestamp, requestId: res.meta.requestId, fixture: res.meta.fixture };
  }

  /** Batch-prefetch quotes so validation of many claims costs a single request. */
  async prefetchQuotes(ids: number[]) {
    const missing = [...new Set(ids)].filter((id) => !this.quoteCache.has(id));
    if (missing.length === 0) return;
    const batch = this.gw.quotes(missing, this.ctx);
    for (const id of missing) {
      this.quoteCache.set(
        id,
        batch.then((res) => this.wrap(res, (rows) => rows.find((r) => r.cmcId === id), (q) => q.lastUpdated)),
      );
    }
  }

  async quote(cmcId: number): Promise<Ref<AssetQuote>> {
    if (!this.quoteCache.has(cmcId)) await this.prefetchQuotes([cmcId]);
    return this.quoteCache.get(cmcId)!;
  }

  private once<T>(key: string, fn: () => Promise<Ref<T>>): Promise<Ref<T>> {
    if (!this.memo.has(key)) this.memo.set(key, fn());
    return this.memo.get(key)! as Promise<Ref<T>>;
  }

  global(): Promise<Ref<GlobalMetrics>> {
    return this.once("global", async () => this.wrap(await this.gw.global(this.ctx), (d) => d, (d) => d.lastUpdated));
  }

  fearGreed(): Promise<Ref<FearGreed>> {
    return this.once("feargreed", async () => this.wrap(await this.gw.fearGreed(this.ctx), (d) => (d.value === null ? null : d), (d) => d.updateTime));
  }

  derivatives(cmcId: number): Promise<Ref<DerivativesMarkets>> {
    return this.once(`deriv:${cmcId}`, async () => this.wrap(await this.gw.derivatives(cmcId, this.ctx), (d) => d));
  }

  liquidations(cmcId: number): Promise<Ref<AssetLiquidations>> {
    return this.once(`liq:${cmcId}`, async () =>
      this.wrap(await this.gw.liquidationsByCrypto([cmcId], this.ctx), (rows) => rows.find((r) => r.cryptoId === cmcId), (r) => r.lastUpdated),
    );
  }

  liquidationsTotal(): Promise<Ref<LiquidationWindowSet>> {
    return this.once("liqtotal", async () => this.wrap(await this.gw.liquidationsTotal(this.ctx), (d) => d, (d) => d.lastUpdated));
  }

  dexPools(chain: string, address: string): Promise<Ref<DexPool[]>> {
    return this.once(`pools:${chain}:${address.toLowerCase()}`, async () =>
      this.wrap(await this.gw.dexPools(chain, address, this.ctx), (d) => (d.length ? d : null)),
    );
  }

  dexSecurity(chain: string, address: string): Promise<Ref<DexSecurity>> {
    return this.once(`sec:${chain}:${address.toLowerCase()}`, async () => this.wrap(await this.gw.dexSecurity(chain, address, this.ctx), (d) => d));
  }
}
