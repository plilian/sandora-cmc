import "server-only";
import { config } from "../config";
import { newId } from "../ids";
import { CMC_ENDPOINTS, TTL_GROUP, type EndpointId } from "./endpoints";
import { fixtureResponse, FIXTURE_NOTICE } from "./fixtures";
import {
  normalizeDerivatives,
  normalizeDexLiquidity,
  normalizeDexPairQuotes,
  normalizeDexPools,
  normalizeDexSearch,
  normalizeDexSecurity,
  normalizeFearGreed,
  normalizeGlobal,
  normalizeKeyInfo,
  normalizeLiquidationsByCrypto,
  normalizeLiquidationsTotal,
  normalizeMap,
  normalizeQuotes,
  statusOf,
  type AssetLiquidations,
  type AssetQuote,
  type DerivativesMarkets,
  type DexPairQuote,
  type DexPool,
  type DexSecurity,
  type DexToken,
  type FearGreed,
  type GlobalMetrics,
  type KeyInfo,
  type LiquidationWindowSet,
  type LiquidityPoint,
  type MapEntry,
} from "./normalize";
import { createCmcX402Fetcher, X402PolicyError } from "./x402-client";

/**
 * CoinMarketCap Data Gateway — the only component that talks to CoinMarketCap.
 *
 * Responsibilities: access-method selection (Pro REST / keyless public / x402 / fixtures), TTL caching,
 * in-flight request de-duplication, client-side rate limiting, retries with exponential backoff,
 * timeouts, normalization, usage/credit tracking, explicit unavailable states and source attribution.
 * Marketplace agents never receive credentials; they call typed gateway methods through an allowlisted toolbox.
 */

export type Provider = "cmc-pro" | "cmc-public" | "cmc-x402" | "fixture";

export type GatewayErrorKind =
  | "unavailable"
  | "plan_restricted"
  | "rate_limited"
  | "auth"
  | "bad_request"
  | "not_found"
  | "timeout"
  | "network"
  | "not_supported"
  | "budget_exceeded"
  | "payment_failed";

export interface GatewayMeta {
  requestId: string;
  endpointId: EndpointId;
  endpoint: string;
  provider: Provider;
  sourceTimestamp: string | null;
  fetchedAt: string;
  cacheHit: boolean;
  deduped: boolean;
  fixture: boolean;
  creditCount: number;
  costAtomic: bigint;
  latencyMs: number;
  attribution: string;
  notice?: string;
}

export type GatewayResult<T> =
  | { ok: true; data: T; meta: GatewayMeta }
  | { ok: false; error: { kind: GatewayErrorKind; message: string; statusCode?: number }; meta: GatewayMeta };

/** Context passed by callers so usage, budgets and traces are attributed correctly. */
export interface GatewayCallContext {
  workflowId?: string | null;
  executionId?: string | null;
  userId?: string | null;
  /** Authorizes a pay-per-request x402 charge against the caller's reserved budget. */
  authorizePayment?: (amountAtomic: bigint, payTo: string) => Promise<boolean>;
  /** Records a settled/failed x402 data payment. */
  recordPayment?: (p: { amountAtomic: bigint; payTo: string; network: string; txHash?: string; success: boolean; requestId: string; reason?: string }) => Promise<void>;
}

export interface ToolCallRecord {
  id: string;
  workflowId: string | null;
  executionId: string | null;
  userId: string | null;
  provider: Provider | "cmc-mcp" | "llm" | "external";
  endpoint: string;
  params: Record<string, unknown>;
  ok: boolean;
  statusCode: number | null;
  errorCode: string | null;
  error: string | null;
  cacheHit: boolean;
  deduped: boolean;
  latencyMs: number;
  creditCount: number;
  costAtomic: bigint;
  sourceTimestamp: string | null;
  requestId: string;
}

type Params = Record<string, string | number | boolean | undefined>;

interface RawOutcome {
  ok: boolean;
  status: number;
  body: unknown;
  provider: Provider;
  latencyMs: number;
  costAtomic: bigint;
  retryAfterMs?: number;
  errorKind?: GatewayErrorKind;
  errorMessage?: string;
}

interface CachedEntry {
  expiresAt: number;
  body: unknown;
  meta: GatewayMeta;
}

export interface CapabilityState {
  endpointId: EndpointId;
  path: string;
  status: "available" | "restricted" | "error" | "untested" | "fixture" | "not_supported";
  provider: Provider | null;
  lastStatusCode: number | null;
  lastError: string | null;
  lastCheckedAt: string | null;
  calls: number;
  cacheHits: number;
  credits: number;
}

/* ───────────────────────── rate limiter ───────────────────────── */

class SlidingWindowLimiter {
  private stamps: number[] = [];
  constructor(private readonly perMinute: number) {}
  async acquire(): Promise<void> {
    if (this.perMinute <= 0) return;
    for (;;) {
      const now = Date.now();
      this.stamps = this.stamps.filter((t) => now - t < 60_000);
      if (this.stamps.length < this.perMinute) {
        this.stamps.push(now);
        return;
      }
      const wait = 60_000 - (now - this.stamps[0]) + 5;
      await new Promise((r) => setTimeout(r, Math.min(wait, 5_000)));
    }
  }
}

/* ───────────────────────── gateway ───────────────────────── */

type ToolCallSink = (rec: ToolCallRecord) => Promise<void>;

const X402_NETWORK_BASE_MAINNET = "eip155:8453";

export class CmcGateway {
  private cache = new Map<string, CachedEntry>();
  private inflight = new Map<string, Promise<{ body: unknown; meta: GatewayMeta; okStatus: boolean; outcome: RawOutcome }>>();
  private limiter: SlidingWindowLimiter;
  private capability = new Map<EndpointId, CapabilityState>();
  private sink: ToolCallSink | null = null;
  private x402Fetcher: ReturnType<typeof createCmcX402Fetcher> | null = null;
  readonly mode: "pro" | "public" | "x402" | "fixtures";

  constructor(private readonly fetchImpl: typeof fetch = (...a) => fetch(...a)) {
    const cfg = config();
    this.mode = cfg.cmc.mode;
    this.limiter = new SlidingWindowLimiter(cfg.cmc.rateLimitPerMinute);
    if (cfg.cmc.x402.enabled && cfg.cmc.x402.privateKey) this.x402Fetcher = createCmcX402Fetcher(cfg.cmc.x402.privateKey);
    for (const def of Object.values(CMC_ENDPOINTS)) {
      this.capability.set(def.id as EndpointId, {
        endpointId: def.id as EndpointId,
        path: def.path,
        status: this.mode === "fixtures" ? "fixture" : this.mode === "public" && !("keyless" in def && def.keyless) ? "not_supported" : "untested",
        provider: null,
        lastStatusCode: null,
        lastError: null,
        lastCheckedAt: null,
        calls: 0,
        cacheHits: 0,
        credits: 0,
      });
    }
  }

  setToolCallSink(sink: ToolCallSink) {
    this.sink = sink;
  }

  get isFixtureMode() {
    return this.mode === "fixtures";
  }

  capabilityMatrix(): CapabilityState[] {
    return [...this.capability.values()];
  }

  clearCache() {
    this.cache.clear();
  }

  /* ─────────────── typed endpoint methods ─────────────── */

  quotes(ids: number[], ctx: GatewayCallContext = {}): Promise<GatewayResult<AssetQuote[]>> {
    const unique = [...new Set(ids)].sort((a, b) => a - b);
    return this.call("quotesLatest", { id: unique.join(","), convert: "USD", skip_invalid: "true" }, normalizeQuotes, ctx);
  }

  listings(limit: number, ctx: GatewayCallContext = {}): Promise<GatewayResult<AssetQuote[]>> {
    return this.call("listingsLatest", { start: 1, limit: Math.min(Math.max(limit, 1), 100), convert: "USD" }, normalizeQuotes, ctx);
  }

  map(symbols: string[], ctx: GatewayCallContext = {}): Promise<GatewayResult<MapEntry[]>> {
    const unique = [...new Set(symbols.map((s) => s.toUpperCase()))].sort();
    return this.call("cryptoMap", { symbol: unique.join(","), listing_status: "active" }, normalizeMap, ctx);
  }

  global(ctx: GatewayCallContext = {}): Promise<GatewayResult<GlobalMetrics>> {
    return this.call("globalMetrics", { convert: "USD" }, normalizeGlobal, ctx);
  }

  fearGreed(ctx: GatewayCallContext = {}): Promise<GatewayResult<FearGreed>> {
    return this.call("fearGreedLatest", {}, normalizeFearGreed, ctx);
  }

  derivatives(cryptoId: number, ctx: GatewayCallContext = {}): Promise<GatewayResult<DerivativesMarkets>> {
    return this.call(
      "derivativesPairs",
      { crypto_id: cryptoId, category: "perpetual", limit: 100, convert: "USD" },
      normalizeDerivatives,
      ctx,
    );
  }

  liquidationsTotal(ctx: GatewayCallContext = {}): Promise<GatewayResult<LiquidationWindowSet>> {
    return this.call("liquidationsTotal", { convert: "USD" }, normalizeLiquidationsTotal, ctx);
  }

  liquidationsByCrypto(ids: number[], ctx: GatewayCallContext = {}): Promise<GatewayResult<AssetLiquidations[]>> {
    const unique = [...new Set(ids)].sort((a, b) => a - b);
    return this.call("liquidationsByCrypto", { crypto_id: unique.join(","), convert: "USD", skip_invalid: true }, normalizeLiquidationsByCrypto, ctx);
  }

  dexSearch(q: string, ctx: GatewayCallContext = {}, platform?: string): Promise<GatewayResult<DexToken[]>> {
    return this.call("dexSearch", { q: q.trim(), platform, limit: 10 }, normalizeDexSearch, ctx);
  }

  dexPools(platform: string, address: string, ctx: GatewayCallContext = {}): Promise<GatewayResult<DexPool[]>> {
    return this.call("dexTokenPools", { platform, address: address.toLowerCase(), size: 20 }, normalizeDexPools, ctx);
  }

  /**
   * Liquidity history. CMC's SDK (platform/address/interval/limit) and its Skills reference (network_slug/contract_address/
   * time_period) document different parameters, and neither lists the allowed `interval` values. A live Basic key answered
   * "Parameter error" (HTTP 400, no credits) to the first form, so the documented forms are tried in order and the first one
   * that CoinMarketCap accepts is remembered for this process.
   */
  async dexLiquidity(platform: string, address: string, ctx: GatewayCallContext = {}): Promise<GatewayResult<LiquidityPoint[]>> {
    const addr = address.toLowerCase();
    const forms: Params[] = [
      { platform, address: addr, interval: "1d", limit: 7 },
      { platform, address: addr, interval: "1h", limit: 48 },
      { platform, address: addr, limit: 7 },
      { platform, address: addr },
      { network_slug: platform, contract_address: addr, time_period: "7d", interval: "1d" },
    ];
    // Every form was rejected recently: answer from memory instead of spending requests on known 400s.
    if (this.dexLiquidityRejected && this.dexLiquidityRejected.until > Date.now()) return this.dexLiquidityRejected.result;
    const start = this.dexLiquidityForm ?? 0;
    let last: GatewayResult<LiquidityPoint[]> | null = null;
    for (let i = start; i < forms.length; i++) {
      const r = await this.call("dexTokenLiquidity", forms[i], normalizeDexLiquidity, ctx);
      if (r.ok || r.error.kind !== "bad_request") {
        if (r.ok) this.dexLiquidityForm = i;
        return r;
      }
      last = r;
      if (this.dexLiquidityForm !== null) break; // a remembered form stopped working: don't loop on every call
    }
    if (this.dexLiquidityForm === null && last) this.dexLiquidityRejected = { until: Date.now() + 6 * 3_600_000, result: last };
    return last!;
  }

  /** Set when CoinMarketCap rejected every liquidity parameter form; retried after it expires. */
  private dexLiquidityRejected: { until: number; result: GatewayResult<LiquidityPoint[]> } | null = null;

  /** Index of the dexTokenLiquidity parameter form CoinMarketCap last accepted (null until one has). */
  dexLiquidityForm: number | null = null;

  dexSecurity(platform: string, address: string, ctx: GatewayCallContext = {}): Promise<GatewayResult<DexSecurity | null>> {
    return this.call("dexSecurity", { platformName: platform, address: address.toLowerCase() }, normalizeDexSecurity, ctx);
  }

  dexPair(network: string, pairAddress: string, ctx: GatewayCallContext = {}): Promise<GatewayResult<DexPairQuote[]>> {
    return this.call("dexPairsQuotes", { network_slug: network, contract_address: pairAddress }, normalizeDexPairQuotes, ctx);
  }

  keyInfo(ctx: GatewayCallContext = {}): Promise<GatewayResult<KeyInfo>> {
    return this.call("keyInfo", {}, normalizeKeyInfo, ctx, { bypassCache: true });
  }

  /* ─────────────── core call path ─────────────── */

  private cacheKey(endpointId: EndpointId, params: Params) {
    const sorted = Object.entries(params)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${String(v)}`)
      .join("&");
    return `${endpointId}?${sorted}`;
  }

  private ttlMs(endpointId: EndpointId) {
    const group = TTL_GROUP[CMC_ENDPOINTS[endpointId].group];
    return config().cmc.ttl[group] * 1000;
  }

  private async call<T>(
    endpointId: EndpointId,
    params: Params,
    normalize: (body: unknown) => T,
    ctx: GatewayCallContext,
    opts: { bypassCache?: boolean } = {},
  ): Promise<GatewayResult<T>> {
    const key = this.cacheKey(endpointId, params);
    const def = CMC_ENDPOINTS[endpointId];
    const cap = this.capability.get(endpointId)!;

    if (!opts.bypassCache) {
      const hit = this.cache.get(key);
      if (hit && hit.expiresAt > Date.now()) {
        const meta: GatewayMeta = { ...hit.meta, cacheHit: true, deduped: false, costAtomic: 0n, creditCount: 0, latencyMs: 0 };
        cap.cacheHits++;
        await this.log(ctx, params, meta, true, 200, null, null);
        return { ok: true, data: normalize(hit.body), meta };
      }
    }

    let deduped = false;
    let pending = this.inflight.get(key);
    if (pending) {
      deduped = true;
    } else {
      pending = this.fetchRaw(endpointId, params, ctx).finally(() => this.inflight.delete(key));
      this.inflight.set(key, pending);
    }
    const { body, meta: baseMeta, okStatus, outcome } = await pending;
    const meta: GatewayMeta = deduped ? { ...baseMeta, deduped: true, costAtomic: 0n, creditCount: 0 } : baseMeta;

    cap.calls++;
    cap.lastCheckedAt = new Date().toISOString();
    cap.provider = outcome.provider;
    cap.lastStatusCode = outcome.status;

    if (!okStatus) {
      cap.status =
        outcome.errorKind === "plan_restricted" || outcome.errorKind === "auth"
          ? "restricted"
          : outcome.errorKind === "not_supported"
            ? "not_supported"
            : "error";
      cap.lastError = outcome.errorMessage ?? null;
      await this.log(ctx, params, meta, false, outcome.status, outcome.errorKind ?? "unavailable", outcome.errorMessage ?? null);
      return {
        ok: false,
        error: { kind: outcome.errorKind ?? "unavailable", message: outcome.errorMessage ?? `${def.path} unavailable`, statusCode: outcome.status },
        meta,
      };
    }

    cap.status = outcome.provider === "fixture" ? "fixture" : "available";
    cap.lastError = null;
    cap.credits += meta.creditCount;
    if (!deduped && !opts.bypassCache) this.cache.set(key, { expiresAt: Date.now() + this.ttlMs(endpointId), body, meta });
    if (this.cache.size > 1000) this.cache.delete(this.cache.keys().next().value!);
    await this.log(ctx, params, meta, true, outcome.status, null, null);
    try {
      return { ok: true, data: normalize(body), meta };
    } catch (err) {
      return { ok: false, error: { kind: "unavailable", message: `Could not normalize ${def.path}: ${(err as Error).message}` }, meta };
    }
  }

  private async fetchRaw(
    endpointId: EndpointId,
    params: Params,
    ctx: GatewayCallContext,
  ): Promise<{ body: unknown; meta: GatewayMeta; okStatus: boolean; outcome: RawOutcome }> {
    const def = CMC_ENDPOINTS[endpointId];
    const requestId = newId("cmcreq");
    const outcome = await this.dispatch(endpointId, params, ctx, requestId);
    const st = statusOf(outcome.body);
    const meta: GatewayMeta = {
      requestId,
      endpointId,
      endpoint: def.path,
      provider: outcome.provider,
      sourceTimestamp: st.timestamp,
      fetchedAt: new Date().toISOString(),
      cacheHit: false,
      deduped: false,
      fixture: outcome.provider === "fixture",
      creditCount: st.creditCount,
      costAtomic: outcome.costAtomic + BigInt(st.creditCount) * config().cmc.creditCostAtomic,
      latencyMs: outcome.latencyMs,
      attribution: "Data provided by CoinMarketCap",
      notice: outcome.provider === "fixture" ? FIXTURE_NOTICE : undefined,
    };
    return { body: outcome.body, meta, okStatus: outcome.ok, outcome };
  }

  private async dispatch(endpointId: EndpointId, params: Params, ctx: GatewayCallContext, requestId: string): Promise<RawOutcome> {
    const cfg = config();
    const def = CMC_ENDPOINTS[endpointId];
    if (this.mode === "fixtures") {
      const started = Date.now();
      if (cfg.cmc.fixtureLatencyMs > 0) await new Promise((res) => setTimeout(res, cfg.cmc.fixtureLatencyMs));
      const r = fixtureResponse(def.path, params);
      const ok = r.status >= 200 && r.status < 300;
      return {
        ok,
        status: r.status,
        body: r.body,
        provider: "fixture",
        latencyMs: Date.now() - started,
        costAtomic: 0n,
        errorKind: ok ? undefined : r.status === 404 ? "not_found" : "bad_request",
        errorMessage: ok ? undefined : statusOf(r.body).errorMessage ?? "fixture error",
      };
    }

    // x402 is used only for endpoints CMC exposes on its x402 surface. Other endpoints fall back to the
    // Pro key when one is configured; otherwise they are explicitly unavailable.
    if (this.mode === "x402" || (cfg.cmc.x402.enabled && !cfg.cmc.apiKey && this.x402Fetcher)) {
      if ("x402Path" in def && def.x402Path && this.x402Fetcher) return this.x402Request(def.x402Path, params, ctx, requestId);
      if (!cfg.cmc.apiKey)
        return {
          ok: false,
          status: 0,
          body: null,
          provider: "cmc-x402",
          latencyMs: 0,
          costAtomic: 0n,
          errorKind: "not_supported",
          errorMessage: `${def.path} is not offered on CoinMarketCap's x402 surface and no Pro API key is configured.`,
        };
    }

    const usePublic = this.mode === "public";
    if (usePublic && !("keyless" in def && def.keyless))
      return {
        ok: false,
        status: 0,
        body: null,
        provider: "cmc-public",
        latencyMs: 0,
        costAtomic: 0n,
        errorKind: "not_supported",
        errorMessage: `${def.path} is not part of CoinMarketCap's keyless API. Add CMC_PRO_API_KEY to use it.`,
      };
    const base = usePublic ? cfg.cmc.publicBaseUrl : cfg.cmc.baseUrl;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (!usePublic && cfg.cmc.apiKey) headers["X-CMC_PRO_API_KEY"] = cfg.cmc.apiKey;
    return this.httpWithRetries(`${base}${def.path}${qs(params)}`, headers, usePublic ? "cmc-public" : "cmc-pro");
  }

  private async httpWithRetries(url: string, headers: Record<string, string>, provider: Provider): Promise<RawOutcome> {
    const cfg = config();
    let attempt = 0;
    let last: RawOutcome | null = null;
    while (attempt <= cfg.cmc.maxRetries) {
      await this.limiter.acquire();
      last = await this.httpOnce(url, headers, provider);
      const retryable = last.errorKind === "rate_limited" || last.errorKind === "timeout" || last.errorKind === "network" || last.status >= 500;
      if (last.ok || !retryable || attempt === cfg.cmc.maxRetries) break;
      // Daily/monthly quota errors are not worth retrying.
      if (last.errorKind === "rate_limited" && /daily|monthly/i.test(last.errorMessage ?? "")) break;
      const backoff = last.retryAfterMs ?? Math.min(8_000, 400 * 2 ** attempt + Math.floor(Math.random() * 200));
      await new Promise((r) => setTimeout(r, backoff));
      attempt++;
    }
    return last!;
  }

  private async httpOnce(url: string, headers: Record<string, string>, provider: Provider): Promise<RawOutcome> {
    const cfg = config();
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.cmc.timeoutMs);
    try {
      const res = await this.fetchImpl(url, { headers, signal: controller.signal, cache: "no-store" });
      const latencyMs = Date.now() - started;
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      return classify(res.status, body, provider, latencyMs, res.headers.get("retry-after"));
    } catch (err) {
      const aborted = (err as Error).name === "AbortError";
      return {
        ok: false,
        status: 0,
        body: null,
        provider,
        latencyMs: Date.now() - started,
        costAtomic: 0n,
        errorKind: aborted ? "timeout" : "network",
        errorMessage: aborted ? `Timed out after ${cfg.cmc.timeoutMs}ms` : `Network error: ${(err as Error).message}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private async x402Request(path: string, params: Params, ctx: GatewayCallContext, requestId: string): Promise<RawOutcome> {
    const cfg = config();
    const started = Date.now();
    await this.limiter.acquire();
    const url = `${cfg.cmc.x402.baseUrl}${path}${qs(params)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.cmc.timeoutMs * 2);
    let charged = 0n;
    try {
      const result = await this.x402Fetcher!.fetchWithPayment(
        url,
        { headers: { Accept: "application/json" }, signal: controller.signal },
        {
          maxAmountAtomic: cfg.cmc.x402.maxPerRequestAtomic,
          allowedPayTo: cfg.cmc.x402.allowedPayTo,
          allowedNetworks: [X402_NETWORK_BASE_MAINNET],
        },
        async (req) => {
          const amount = BigInt(req.amount);
          if (!ctx.authorizePayment) return false;
          const ok = await ctx.authorizePayment(amount, req.payTo);
          if (ok) charged = amount;
          return ok;
        },
      );
      let body: unknown = null;
      try {
        body = await result.response.json();
      } catch {
        body = null;
      }
      const out = classify(result.response.status, body, "cmc-x402", Date.now() - started, result.response.headers.get("retry-after"));
      if (result.paid && result.requirement) {
        // CMC documents pay-on-success: the transfer executes only after successful delivery.
        const success = out.ok && (result.settlement?.success ?? true);
        out.costAtomic = success ? charged : 0n;
        await ctx.recordPayment?.({
          amountAtomic: charged,
          payTo: result.requirement.payTo,
          network: result.requirement.network,
          txHash: result.settlement?.transaction,
          success,
          requestId,
          reason: success ? undefined : result.settlement?.errorReason ?? `HTTP ${result.response.status}`,
        });
      }
      return out;
    } catch (err) {
      const isPolicy = err instanceof X402PolicyError;
      return {
        ok: false,
        status: 402,
        body: null,
        provider: "cmc-x402",
        latencyMs: Date.now() - started,
        costAtomic: 0n,
        errorKind: isPolicy ? "budget_exceeded" : (err as Error).name === "AbortError" ? "timeout" : "payment_failed",
        errorMessage: (err as Error).message,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private async log(
    ctx: GatewayCallContext,
    params: Params,
    meta: GatewayMeta,
    ok: boolean,
    statusCode: number | null,
    errorCode: string | null,
    error: string | null,
  ) {
    if (!this.sink) return;
    try {
      await this.sink({
        id: newId("tc"),
        workflowId: ctx.workflowId ?? null,
        executionId: ctx.executionId ?? null,
        userId: ctx.userId ?? null,
        provider: meta.provider,
        endpoint: meta.endpoint,
        params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined)),
        ok,
        statusCode,
        errorCode,
        error,
        cacheHit: meta.cacheHit,
        deduped: meta.deduped,
        latencyMs: meta.latencyMs,
        creditCount: meta.creditCount,
        costAtomic: meta.costAtomic,
        sourceTimestamp: meta.sourceTimestamp,
        requestId: meta.requestId,
      });
    } catch {
      // Usage logging must never break data access.
    }
  }
}

function qs(params: Params) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== "");
  if (entries.length === 0) return "";
  return "?" + entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&");
}

/** Map HTTP status + CMC `status.error_code` to a gateway error kind. */
export function classify(status: number, body: unknown, provider: Provider, latencyMs: number, retryAfter: string | null): RawOutcome {
  const st = statusOf(body);
  const base = { status, body, provider, latencyMs, costAtomic: 0n };
  if (status >= 200 && status < 300 && !st.errorCode) return { ...base, ok: true };
  const msg = st.errorMessage ?? `HTTP ${status}`;
  const code = st.errorCode ? Number(st.errorCode) : NaN;
  let kind: GatewayErrorKind = "unavailable";
  if (status === 401 || code === 1001 || code === 1002) kind = "auth";
  else if (status === 403 || status === 402 || code === 1005 || code === 1006 || code === 1007) kind = "plan_restricted";
  else if (status === 429 || (code >= 1008 && code <= 1011)) kind = "rate_limited";
  else if (status === 400) kind = "bad_request";
  else if (status === 404) kind = "not_found";
  const retryAfterMs = retryAfter && Number.isFinite(Number(retryAfter)) ? Math.min(Number(retryAfter) * 1000, 30_000) : undefined;
  return { ...base, ok: false, errorKind: kind, errorMessage: msg, retryAfterMs };
}
