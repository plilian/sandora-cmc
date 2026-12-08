import type { AgentOutput, Claim, Table } from "../agents/contract";
import type { AssetQuote, GlobalMetrics } from "../cmc/normalize";
import type { ClaimValidation } from "../validation/validator";
import { pct, usd } from "../agents/builtin/helpers";

/** Shapes of the consolidated result returned to the user (stored on the workflow record). */

export interface SectionClaim extends Claim {
  validation: Pick<ClaimValidation, "status" | "reason" | "referenceValue" | "referenceTimestamp" | "deviation"> | null;
}

export interface ResultSection {
  stepKey: string;
  listingId: string;
  name: string;
  type: string;
  status: "accepted" | "rejected" | "failed";
  charged: boolean;
  summary: string;
  tables: Table[];
  claims: SectionClaim[];
  conclusions: Array<AgentOutput["conclusions"][number] & { flagged?: string }>;
  limitations: string[];
  note?: string;
}

export interface DirectAnswer {
  rows: Array<{ symbol: string; name: string; cmcId: number; price: number | null; change24h: number | null; change7d: number | null; volume24h: number | null; marketCap: number | null; dominance: number | null; lastUpdated: string | null }>;
  global: GlobalMetrics | null;
  text: string;
}

export interface ClaimCheck {
  symbol: string;
  metric: string;
  claimed: number;
  unit: string;
  validation: ClaimValidation;
}

export interface WorkflowResult {
  headline: string;
  summary: string;
  dataSource: "live" | "fixture" | "mixed" | "none";
  fixtureNotice: string | null;
  attribution: string;
  direct: DirectAnswer | null;
  claimChecks: ClaimCheck[] | null;
  sections: ResultSection[];
  validationTotals: Record<string, number>;
  limitations: string[];
  assumptions: string[];
  unavailable: string[];
  generatedBy: string;
}

function fmtTime(iso: string | null) {
  if (!iso) return "time n/a";
  return new Date(iso).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export function directAnswerText(quotes: AssetQuote[], metrics: string[], global: GlobalMetrics | null): string {
  const parts = quotes.map((q) => {
    const bits: string[] = [];
    if (metrics.includes("price") || metrics.length === 0) bits.push(`price ${usd(q.priceUsd)}`);
    if (metrics.includes("percent_change_24h")) bits.push(`${pct(q.percentChange24h)} over 24h`);
    if (metrics.includes("percent_change_7d")) bits.push(`${pct(q.percentChange7d)} over 7d`);
    if (metrics.includes("volume_24h")) bits.push(`24h volume ${usd(q.volume24hUsd)}`);
    if (metrics.includes("market_cap")) bits.push(`market cap ${usd(q.marketCapUsd)}`);
    if (metrics.includes("market_cap_dominance")) bits.push(`dominance ${q.marketCapDominancePct?.toFixed(2) ?? "n/a"}%`);
    if (metrics.includes("circulating_supply")) bits.push(`circulating supply ${q.circulatingSupply?.toLocaleString("en-US") ?? "n/a"}`);
    return `${q.name} (${q.symbol}): ${bits.join(", ")} — CoinMarketCap, ${fmtTime(q.lastUpdated)}.`;
  });
  if (global) parts.push(`Total crypto market cap ${usd(global.totalMarketCapUsd)} (${pct(global.totalMarketCapChange24hPct)} 24h); BTC dominance ${global.btcDominancePct?.toFixed(2) ?? "n/a"}%.`);
  return parts.join(" ");
}
