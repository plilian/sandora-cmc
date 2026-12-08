import "server-only";
import type { CmcGateway, GatewayCallContext, GatewayResult } from "../cmc/gateway";
import type { CmcMcpClient } from "../cmc/mcp";

/**
 * The only way an agent can reach market data. It enforces the version's declared tool allowlist and the
 * per-execution tool-call ceiling, and records evidence (request IDs + timestamps) for every call.
 */

export class ToolPolicyError extends Error {}

export interface EvidenceRef {
  tool: string;
  requestId: string;
  endpoint: string;
  sourceTimestamp: string | null;
  cacheHit: boolean;
  fixture: boolean;
  ok: boolean;
}

export class AgentToolbox {
  private calls = 0;
  readonly evidence: EvidenceRef[] = [];
  costAtomic = 0n;

  constructor(
    private readonly gw: CmcGateway,
    private readonly mcp: CmcMcpClient | null,
    private readonly ctx: GatewayCallContext,
    private readonly allowed: Set<string>,
    private readonly maxCalls: number,
  ) {}

  get callCount() {
    return this.calls;
  }

  get anyFixture() {
    return this.evidence.some((e) => e.fixture);
  }

  private guard(tool: string) {
    if (!this.allowed.has(tool)) throw new ToolPolicyError(`Tool ${tool} is not in this listing's approved tool set`);
    if (this.calls >= this.maxCalls) throw new ToolPolicyError(`Tool-call limit (${this.maxCalls}) reached`);
    this.calls++;
  }

  private track<T>(tool: string, res: GatewayResult<T>): GatewayResult<T> {
    this.costAtomic += res.meta.costAtomic;
    this.evidence.push({
      tool,
      requestId: res.meta.requestId,
      endpoint: res.meta.endpoint,
      sourceTimestamp: res.meta.sourceTimestamp,
      cacheHit: res.meta.cacheHit,
      fixture: res.meta.fixture,
      ok: res.ok,
    });
    return res;
  }

  async quotes(ids: number[]) {
    this.guard("cmc.quotes");
    return this.track("cmc.quotes", await this.gw.quotes(ids, this.ctx));
  }
  async listings(limit: number) {
    this.guard("cmc.listings");
    return this.track("cmc.listings", await this.gw.listings(limit, this.ctx));
  }
  async global() {
    this.guard("cmc.global");
    return this.track("cmc.global", await this.gw.global(this.ctx));
  }
  async fearGreed() {
    this.guard("cmc.fear_greed");
    return this.track("cmc.fear_greed", await this.gw.fearGreed(this.ctx));
  }
  /** True when this listing version may call the tool (lets agents skip optional tools older manifests did not declare). */
  allows(tool: string) {
    return this.allowed.has(tool);
  }
  async derivatives(cmcId: number) {
    this.guard("cmc.derivatives");
    return this.track("cmc.derivatives", await this.gw.derivatives(cmcId, this.ctx));
  }
  async liquidations(ids: number[]) {
    this.guard("cmc.liquidations");
    return this.track("cmc.liquidations", await this.gw.liquidationsByCrypto(ids, this.ctx));
  }
  async liquidationsTotal() {
    this.guard("cmc.liquidations_total");
    return this.track("cmc.liquidations_total", await this.gw.liquidationsTotal(this.ctx));
  }
  async dexSearch(q: string, platform?: string) {
    this.guard("cmc.dex_search");
    return this.track("cmc.dex_search", await this.gw.dexSearch(q, this.ctx, platform));
  }
  async dexPools(chain: string, address: string) {
    this.guard("cmc.dex_pools");
    return this.track("cmc.dex_pools", await this.gw.dexPools(chain, address, this.ctx));
  }
  async dexLiquidity(chain: string, address: string) {
    this.guard("cmc.dex_liquidity");
    return this.track("cmc.dex_liquidity", await this.gw.dexLiquidity(chain, address, this.ctx));
  }
  async dexSecurity(chain: string, address: string) {
    this.guard("cmc.dex_security");
    return this.track("cmc.dex_security", await this.gw.dexSecurity(chain, address, this.ctx));
  }
  async dexPair(network: string, pair: string) {
    this.guard("cmc.dex_pair");
    return this.track("cmc.dex_pair", await this.gw.dexPair(network, pair, this.ctx));
  }
  async mcpCall(name: string, args: Record<string, unknown>) {
    const tool = `mcp.${name}`;
    this.guard(tool);
    if (!this.mcp) throw new ToolPolicyError("MCP is not available");
    const r = await this.mcp.call(name, args, this.ctx);
    this.evidence.push({ tool, requestId: r.requestId, endpoint: `mcp:${name}`, sourceTimestamp: new Date().toISOString(), cacheHit: false, fixture: false, ok: r.ok });
    return r;
  }
}
