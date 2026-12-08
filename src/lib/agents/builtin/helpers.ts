import type { AgentInput, AgentOutput, Claim, Conclusion, ResolvedAsset, Table } from "../contract";
import type { AgentToolbox } from "../toolbox";
import type { AssetQuote } from "../../cmc/normalize";

export interface BuiltinContext {
  input: AgentInput;
  tools: AgentToolbox;
  /** Optional LLM narrator; returns null when no model is configured or it fails. */
  narrate?: (args: { role: string; claims: Claim[]; conclusions: Conclusion[]; question: string }) => Promise<{ summary: string; conclusions: Conclusion[] } | null>;
}

export type BuiltinAgent = (ctx: BuiltinContext) => Promise<AgentOutput>;

export class ClaimBuilder {
  readonly claims: Claim[] = [];
  private n = 0;

  add(c: Omit<Claim, "id">): string {
    const id = `c${++this.n}`;
    this.claims.push({ id, ...c });
    return id;
  }

  quoteClaims(q: AssetQuote, requestId: string, metrics: Array<keyof typeof QUOTE_METRICS>): Record<string, string> {
    const ids: Record<string, string> = {};
    for (const m of metrics) {
      const def = QUOTE_METRICS[m];
      const v = def.pick(q);
      if (v === null) continue;
      ids[m] = this.add({
        scope: "asset",
        asset: { cmcId: q.cmcId, symbol: q.symbol },
        metric: m,
        value: v,
        unit: def.unit,
        currency: def.unit === "USD" ? "USD" : null,
        source: "CoinMarketCap /v3/cryptocurrency/quotes/latest",
        sourceTimestamp: q.lastUpdated,
        referenceRequestId: requestId,
        label: `${q.symbol} ${def.label}`,
      });
    }
    return ids;
  }
}

export const QUOTE_METRICS = {
  price: { unit: "USD", label: "price", pick: (q: AssetQuote) => q.priceUsd },
  volume_24h: { unit: "USD", label: "24h volume", pick: (q: AssetQuote) => q.volume24hUsd },
  market_cap: { unit: "USD", label: "market cap", pick: (q: AssetQuote) => q.marketCapUsd },
  percent_change_1h: { unit: "percent", label: "1h change", pick: (q: AssetQuote) => q.percentChange1h },
  percent_change_24h: { unit: "percent", label: "24h change", pick: (q: AssetQuote) => q.percentChange24h },
  percent_change_7d: { unit: "percent", label: "7d change", pick: (q: AssetQuote) => q.percentChange7d },
  percent_change_30d: { unit: "percent", label: "30d change", pick: (q: AssetQuote) => q.percentChange30d },
  market_cap_dominance: { unit: "percent", label: "market-cap dominance", pick: (q: AssetQuote) => q.marketCapDominancePct },
  circulating_supply: { unit: "units", label: "circulating supply", pick: (q: AssetQuote) => q.circulatingSupply },
  cmc_rank: { unit: "count", label: "CMC rank", pick: (q: AssetQuote) => q.rank },
} as const;

export function usd(n: number | null | undefined, digits?: number): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  const abs = Math.abs(n);
  if (abs >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: digits ?? 2 })}`;
  if (abs >= 1) return `$${n.toFixed(digits ?? 2)}`;
  if (abs === 0) return "$0";
  return `$${n.toPrecision(digits ?? 4)}`;
}

export function pct(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  return `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
}

export function plainPct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "n/a";
  return `${n.toFixed(digits)}%`;
}

export function cmcAssets(input: AgentInput): ResolvedAsset[] {
  return input.assets.filter((a) => a.cmcId !== null);
}

export function emptyOutput(summary: string, limitations: string[], status: AgentOutput["status"] = "error"): AgentOutput {
  return { status, summary, claims: [], conclusions: [], tables: [], limitations, error: status === "error" ? summary : undefined };
}

export function conclusion(list: Conclusion[], kind: Conclusion["kind"], text: string, basedOn: string[]): void {
  list.push({ id: `k${list.length + 1}`, kind, text, basedOn });
}

export function table(title: string, columns: string[], rows: Table["rows"], note?: string): Table {
  return { title, columns, rows, note };
}

export function dataNotices(tools: AgentToolbox): string[] {
  const notes: string[] = [];
  if (tools.anyFixture) notes.push("Computed on development fixture data — not live CoinMarketCap market data.");
  const failed = tools.evidence.filter((e) => !e.ok);
  if (failed.length) notes.push(`Unavailable data sources: ${[...new Set(failed.map((f) => f.endpoint))].join(", ")}.`);
  return notes;
}
