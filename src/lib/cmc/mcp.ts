import "server-only";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "../config";
import { newId } from "../ids";
import type { ToolCallRecord } from "./gateway";

/**
 * Client for CoinMarketCap's official MCP server (https://mcp.coinmarketcap.com/mcp).
 * Tools are discovered dynamically with `tools/list`; only tools on the reviewed allowlist below are exposed
 * to the Master Orchestrator and to agents that declared them. The API key is sent only by this module.
 */

/** Reviewed MCP tools (names per the official cmc-mcp skill). Discovery decides which are actually live. */
export const APPROVED_MCP_TOOLS: Record<string, { label: string; purpose: string }> = {
  get_global_crypto_derivatives_metrics: { label: "Global derivatives metrics", purpose: "Market-wide open interest, funding and liquidations" },
  get_global_metrics_latest: { label: "Global market metrics", purpose: "Total market cap, fear & greed, dominance" },
  get_crypto_technical_analysis: { label: "Technical analysis", purpose: "MA, EMA, MACD, RSI, support/resistance for an asset" },
  get_crypto_marketcap_technical_analysis: { label: "Market-cap technical analysis", purpose: "Indicators for total crypto market cap" },
  trending_crypto_narratives: { label: "Trending narratives", purpose: "Narrative sectors with performance" },
  get_upcoming_macro_events: { label: "Macro events", purpose: "Scheduled macro events" },
  get_crypto_quotes_latest: { label: "Live quotes (MCP)", purpose: "Price, market cap, volume" },
  search_cryptos: { label: "Search cryptocurrencies", purpose: "Fuzzy search by name/symbol/slug" },
};

export interface McpToolInfo {
  name: string;
  description?: string;
  approved: boolean;
}

export interface McpCallResult {
  ok: boolean;
  data: unknown;
  text: string | null;
  error?: string;
  requestId: string;
  latencyMs: number;
}

type Sink = (rec: ToolCallRecord) => Promise<void>;

export class CmcMcpClient {
  private client: Client | null = null;
  private connecting: Promise<Client> | null = null;
  private tools: McpToolInfo[] | null = null;
  private discoveredAt: string | null = null;
  private lastError: string | null = null;
  private sink: Sink | null = null;

  get enabled() {
    const cfg = config();
    return cfg.cmc.mcp.enabled && !!cfg.cmc.mcp.apiKey;
  }

  setToolCallSink(sink: Sink) {
    this.sink = sink;
  }

  status() {
    return { enabled: this.enabled, url: config().cmc.mcp.url, discoveredAt: this.discoveredAt, lastError: this.lastError, tools: this.tools };
  }

  private async connect(): Promise<Client> {
    if (this.client) return this.client;
    if (this.connecting) return this.connecting;
    const cfg = config();
    this.connecting = (async () => {
      const transport = new StreamableHTTPClientTransport(new URL(cfg.cmc.mcp.url), {
        requestInit: { headers: { "X-CMC-MCP-API-KEY": cfg.cmc.mcp.apiKey ?? "" } },
      });
      const client = new Client({ name: "sandora-gateway", version: "0.1.0" });
      await client.connect(transport);
      this.client = client;
      return client;
    })();
    try {
      return await this.connecting;
    } catch (err) {
      this.lastError = (err as Error).message;
      throw err;
    } finally {
      this.connecting = null;
    }
  }

  async discover(force = false): Promise<McpToolInfo[]> {
    if (!this.enabled) return [];
    if (this.tools && !force) return this.tools;
    try {
      const client = await this.connect();
      const res = await client.listTools();
      this.tools = res.tools.map((t) => ({ name: t.name, description: t.description, approved: t.name in APPROVED_MCP_TOOLS }));
      this.discoveredAt = new Date().toISOString();
      this.lastError = null;
      return this.tools;
    } catch (err) {
      this.lastError = (err as Error).message;
      this.client = null;
      return [];
    }
  }

  async call(name: string, args: Record<string, unknown>, ctx: { workflowId?: string | null; executionId?: string | null; userId?: string | null } = {}): Promise<McpCallResult> {
    const requestId = newId("mcpreq");
    const started = Date.now();
    if (!this.enabled) return { ok: false, data: null, text: null, error: "CMC MCP is not enabled (set CMC_MCP_ENABLED and an API key).", requestId, latencyMs: 0 };
    if (!(name in APPROVED_MCP_TOOLS)) return { ok: false, data: null, text: null, error: `MCP tool ${name} is not on the reviewed allowlist.`, requestId, latencyMs: 0 };
    const tools = await this.discover();
    if (!tools.some((t) => t.name === name)) {
      return { ok: false, data: null, text: null, error: `MCP tool ${name} was not offered by the server during discovery.`, requestId, latencyMs: Date.now() - started };
    }
    let result: McpCallResult;
    try {
      const client = await this.connect();
      const res = await client.callTool({ name, arguments: args }, undefined, { timeout: config().cmc.timeoutMs * 2 });
      const content = Array.isArray(res.content) ? res.content : [];
      const text = content
        .filter((c): c is { type: "text"; text: string } => (c as { type?: string }).type === "text")
        .map((c) => c.text)
        .join("\n");
      let data: unknown = res.structuredContent ?? null;
      if (data === null && text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = null;
        }
      }
      result = { ok: !res.isError, data, text: text || null, error: res.isError ? text || "MCP tool error" : undefined, requestId, latencyMs: Date.now() - started };
    } catch (err) {
      this.client = null;
      result = { ok: false, data: null, text: null, error: (err as Error).message, requestId, latencyMs: Date.now() - started };
    }
    await this.sink?.({
      id: newId("tc"),
      workflowId: ctx.workflowId ?? null,
      executionId: ctx.executionId ?? null,
      userId: ctx.userId ?? null,
      provider: "cmc-mcp",
      endpoint: `mcp:${name}`,
      params: args,
      ok: result.ok,
      statusCode: null,
      errorCode: result.ok ? null : "mcp_error",
      error: result.error ?? null,
      cacheHit: false,
      deduped: false,
      latencyMs: result.latencyMs,
      creditCount: 0,
      costAtomic: 0n,
      sourceTimestamp: new Date().toISOString(),
      requestId,
    }).catch(() => undefined);
    return result;
  }
}
