import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { DB } from "../db/client";
import { benchmarkRuns, executions, listingVersions, reputationSnapshots, validationResults } from "../db/schema";
import { newId } from "../ids";

/**
 * Evidence-based, version-specific reputation. Computed only from recorded executions, validation results and
 * benchmark runs; there is no API through which creators or the orchestrator can write these values.
 * Scores shrink toward a neutral prior (0.5) until enough evidence exists, so new listings are never
 * treated as perfectly reliable.
 */

export const PRIOR = 0.5;
export const PRIOR_WEIGHT = 10;

export function wilsonLowerBound(successes: number, n: number, z = 1.96): number {
  if (n === 0) return 0;
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return Math.max(0, (centre - margin) / denom);
}

export interface ReputationInputs {
  executions: number;
  succeeded: number;
  verifiedClaims: number;
  partialClaims: number;
  verifiableClaims: number;
  contradictedClaims: number;
  completenessAvg: number | null;
  latencies: number[];
  expectedLatencyMs: number;
  policyViolations: number;
  benchmarkAccuracy: number | null;
  benchmarkTasks: number;
}

export interface ReputationResult {
  sampleSize: number;
  successRate: number | null;
  successLowerBound: number;
  validationPassRate: number | null;
  benchmarkAccuracy: number | null;
  completeness: number | null;
  p50LatencyMs: number | null;
  latencyConsistency: number | null;
  policyViolations: number;
  score: number;
  confidence: number;
}

export function computeReputationScore(i: ReputationInputs): ReputationResult {
  const successRate = i.executions ? i.succeeded / i.executions : null;
  const validationPassRate = i.verifiableClaims ? (i.verifiedClaims + 0.5 * i.partialClaims) / i.verifiableClaims : null;
  const sorted = [...i.latencies].sort((a, b) => a - b);
  const p50 = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
  const latencyConsistency = sorted.length ? sorted.filter((l) => l <= i.expectedLatencyMs * 1.5).length / sorted.length : null;

  const parts: Array<[number | null, number]> = [
    [successRate, 0.35],
    [validationPassRate, 0.35],
    [i.benchmarkAccuracy, 0.2],
    [i.completenessAvg, 0.1],
  ];
  const usable = parts.filter(([v]) => v !== null) as Array<[number, number]>;
  const weight = usable.reduce((s, [, w]) => s + w, 0);
  const composite = weight > 0 ? usable.reduce((s, [v, w]) => s + v * w, 0) / weight : PRIOR;

  // Evidence count: runtime executions plus benchmark tasks (benchmarks count, but cannot alone reach high confidence).
  const evidence = i.executions + Math.min(i.benchmarkTasks, 5);
  let score = (evidence * composite + PRIOR_WEIGHT * PRIOR) / (evidence + PRIOR_WEIGHT);
  // Policy violations and contradicted claims are penalized directly.
  score -= Math.min(0.3, i.policyViolations * 0.05 + (i.verifiableClaims ? (i.contradictedClaims / i.verifiableClaims) * 0.2 : 0));
  score = Math.max(0, Math.min(1, score));

  return {
    sampleSize: i.executions,
    successRate,
    successLowerBound: wilsonLowerBound(i.succeeded, i.executions),
    validationPassRate,
    benchmarkAccuracy: i.benchmarkAccuracy,
    completeness: i.completenessAvg,
    p50LatencyMs: p50,
    latencyConsistency,
    policyViolations: i.policyViolations,
    score: Math.round(score * 1000) / 1000,
    confidence: Math.round((evidence / (evidence + PRIOR_WEIGHT)) * 1000) / 1000,
  };
}

export async function gatherReputationInputs(db: DB, versionId: string): Promise<ReputationInputs> {
  const [v] = await db.select().from(listingVersions).where(eq(listingVersions.id, versionId));
  const execs = await db
    .select({ id: executions.id, status: executions.status, latencyMs: executions.latencyMs, completeness: executions.completeness })
    .from(executions)
    .where(and(eq(executions.versionId, versionId), eq(executions.context, "workflow")));
  const finished = execs.filter((e) => e.status !== "running");
  const vals = finished.length
    ? await db.select({ status: validationResults.status }).from(validationResults).where(inArray(validationResults.executionId, finished.map((e) => e.id)))
    : [];
  const [bench] = await db.select().from(benchmarkRuns).where(and(eq(benchmarkRuns.versionId, versionId))).orderBy(desc(benchmarkRuns.startedAt)).limit(1);
  const comps = finished.map((e) => e.completeness).filter((c): c is number => c !== null);
  return {
    executions: finished.length,
    succeeded: finished.filter((e) => e.status === "succeeded").length,
    verifiedClaims: vals.filter((x) => x.status === "verified").length,
    partialClaims: vals.filter((x) => x.status === "partially_verified").length,
    verifiableClaims: vals.filter((x) => ["verified", "partially_verified", "contradicted", "stale"].includes(x.status)).length,
    contradictedClaims: vals.filter((x) => x.status === "contradicted").length,
    completenessAvg: comps.length ? comps.reduce((s, c) => s + c, 0) / comps.length : null,
    latencies: finished.map((e) => e.latencyMs).filter((l): l is number => l !== null),
    expectedLatencyMs: v?.expectedLatencyMs ?? 2000,
    policyViolations: finished.filter((e) => e.status === "policy_violation").length,
    benchmarkAccuracy: bench && bench.status !== "error" ? bench.accuracy : null,
    benchmarkTasks: bench && bench.status !== "error" ? ((bench.suites as Array<{ tasks: unknown[] }>)?.reduce((s, x) => s + (x.tasks?.length ?? 0), 0) ?? 0) : 0,
  };
}

export async function refreshReputation(db: DB, versionId: string): Promise<ReputationResult> {
  const inputs = await gatherReputationInputs(db, versionId);
  const r = computeReputationScore(inputs);
  await db.insert(reputationSnapshots).values({
    id: newId("rep"),
    versionId,
    sampleSize: r.sampleSize,
    successRate: r.successRate,
    validationPassRate: r.validationPassRate,
    benchmarkAccuracy: r.benchmarkAccuracy,
    completeness: r.completeness,
    p50LatencyMs: r.p50LatencyMs,
    costConsistency: r.latencyConsistency,
    policyViolations: r.policyViolations,
    score: r.score,
    confidence: r.confidence,
    inputs: { ...inputs, latencies: inputs.latencies.length },
  });
  return r;
}

export async function latestReputation(db: DB, versionIds: string[]) {
  if (!versionIds.length) return new Map<string, typeof reputationSnapshots.$inferSelect>();
  const rows = await db.select().from(reputationSnapshots).where(inArray(reputationSnapshots.versionId, versionIds)).orderBy(desc(reputationSnapshots.computedAt));
  const map = new Map<string, typeof reputationSnapshots.$inferSelect>();
  for (const r of rows) if (!map.has(r.versionId)) map.set(r.versionId, r);
  return map;
}
