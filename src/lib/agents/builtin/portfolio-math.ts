/**
 * Deterministic portfolio calculations. No model ever performs these computations.
 */

export interface PositionInput {
  key: string;
  symbol: string;
  quantity: number;
  priceUsd: number;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  change24hPct: number | null;
  change7dPct: number | null;
  change30dPct: number | null;
}

export interface PositionMetrics extends PositionInput {
  valueUsd: number;
  weightPct: number;
  capBucket: "large" | "mid" | "small" | "unknown";
  turnoverPct: number | null;
  positionShareOfDailyVolumePct: number | null;
}

export interface PortfolioMetrics {
  totalValueUsd: number;
  positions: PositionMetrics[];
  hhi: number;
  effectiveHoldings: number;
  topWeightPct: number;
  capDistributionPct: Record<"large" | "mid" | "small" | "unknown", number>;
  weightedChange24hPct: number | null;
  weightedChange7dPct: number | null;
  weightedChange30dPct: number | null;
  concentration: "highly concentrated" | "concentrated" | "moderately diversified" | "diversified";
}

export function capBucket(marketCapUsd: number | null): PositionMetrics["capBucket"] {
  if (marketCapUsd === null) return "unknown";
  if (marketCapUsd >= 10e9) return "large";
  if (marketCapUsd >= 1e9) return "mid";
  return "small";
}

/** Herfindahl–Hirschman index on the 0–10,000 scale (weights in percent). */
export function hhi(weightsPct: number[]): number {
  return weightsPct.reduce((s, w) => s + w * w, 0);
}

export function concentrationLabel(h: number): PortfolioMetrics["concentration"] {
  if (h >= 5000) return "highly concentrated";
  if (h >= 2500) return "concentrated";
  if (h >= 1500) return "moderately diversified";
  return "diversified";
}

function weighted(positions: PositionMetrics[], pick: (p: PositionMetrics) => number | null): number | null {
  const usable = positions.filter((p) => pick(p) !== null);
  const w = usable.reduce((s, p) => s + p.weightPct, 0);
  if (usable.length === 0 || w === 0) return null;
  return usable.reduce((s, p) => s + pick(p)! * p.weightPct, 0) / w;
}

export function computePortfolio(inputs: PositionInput[]): PortfolioMetrics {
  const valued = inputs.map((p) => ({ ...p, valueUsd: p.quantity * p.priceUsd }));
  const total = valued.reduce((s, p) => s + p.valueUsd, 0);
  const positions: PositionMetrics[] = valued.map((p) => ({
    ...p,
    weightPct: total > 0 ? (p.valueUsd / total) * 100 : 0,
    capBucket: capBucket(p.marketCapUsd),
    turnoverPct: p.marketCapUsd && p.volume24hUsd !== null ? (p.volume24hUsd / p.marketCapUsd) * 100 : null,
    positionShareOfDailyVolumePct: p.volume24hUsd ? (p.valueUsd / p.volume24hUsd) * 100 : null,
  }));
  const h = hhi(positions.map((p) => p.weightPct));
  const dist = { large: 0, mid: 0, small: 0, unknown: 0 };
  for (const p of positions) dist[p.capBucket] += p.weightPct;
  return {
    totalValueUsd: total,
    positions,
    hhi: h,
    effectiveHoldings: h > 0 ? 10_000 / h : 0,
    topWeightPct: positions.length ? Math.max(...positions.map((p) => p.weightPct)) : 0,
    capDistributionPct: dist,
    weightedChange24hPct: weighted(positions, (p) => p.change24hPct),
    weightedChange7dPct: weighted(positions, (p) => p.change7dPct),
    weightedChange30dPct: weighted(positions, (p) => p.change30dPct),
    concentration: concentrationLabel(h),
  };
}

/** Value-at-scenario: loss in USD if every stablecoin position deviates by `deviationPct` from its peg. */
export function scenarioLoss(positionValueUsd: number, currentDeviationPct: number, scenarioDeviationPct: number): number {
  // Value scales with price; price under scenario = peg × (1 + scenario/100); current = peg × (1 + current/100).
  const ratio = (1 + scenarioDeviationPct / 100) / (1 + currentDeviationPct / 100);
  return positionValueUsd * (ratio - 1);
}
