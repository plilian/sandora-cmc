import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { DB } from "../db/client";
import {
  agentManifests,
  benchmarkRuns,
  executions,
  externalEndpoints,
  listingVersionCapabilities,
  listingVersions,
  listings,
  users,
  creatorProfiles,
  validationResults,
} from "../db/schema";
import type { Manifest } from "../agents/contract";
import { latestReputation } from "../validation/reputation";

export interface ListingRecord {
  listing: typeof listings.$inferSelect;
  version: typeof listingVersions.$inferSelect;
  manifest: Manifest;
  capabilities: string[];
  creatorName: string;
  external: typeof externalEndpoints.$inferSelect | null;
  reputation: {
    score: number;
    confidence: number;
    sampleSize: number;
    successRate: number | null;
    validationPassRate: number | null;
    benchmarkAccuracy: number | null;
    p50LatencyMs: number | null;
  } | null;
  latestBenchmark: { status: string; accuracy: number | null; finishedAt: Date | null; dataSource: string } | null;
}

/** Loads listings (optionally only marketplace-active ones) with their current version, manifest and evidence. */
export async function loadListings(db: DB, opts: { activeOnly?: boolean; ids?: string[]; creatorId?: string } = {}): Promise<ListingRecord[]> {
  const conds = [];
  if (opts.activeOnly) conds.push(eq(listings.status, "approved"));
  if (opts.ids?.length) conds.push(inArray(listings.id, opts.ids));
  if (opts.creatorId) conds.push(eq(listings.creatorId, opts.creatorId));
  const rows = await db
    .select({ listing: listings, creatorName: sql<string>`coalesce(${creatorProfiles.displayName}, ${users.name})` })
    .from(listings)
    .innerJoin(users, eq(users.id, listings.creatorId))
    .leftJoin(creatorProfiles, eq(creatorProfiles.userId, listings.creatorId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(listings.firstParty), listings.name);
  const versionIds = rows.map((r) => r.listing.currentVersionId).filter((x): x is string => !!x);
  if (!versionIds.length) return [];
  const [versions, manifests, caps, exts, reps, benches] = await Promise.all([
    db.select().from(listingVersions).where(inArray(listingVersions.id, versionIds)),
    db.select().from(agentManifests).where(inArray(agentManifests.versionId, versionIds)),
    db.select().from(listingVersionCapabilities).where(inArray(listingVersionCapabilities.versionId, versionIds)),
    db.select().from(externalEndpoints).where(inArray(externalEndpoints.versionId, versionIds)),
    latestReputation(db, versionIds),
    db.select().from(benchmarkRuns).where(inArray(benchmarkRuns.versionId, versionIds)).orderBy(desc(benchmarkRuns.startedAt)),
  ]);
  const out: ListingRecord[] = [];
  for (const r of rows) {
    const version = versions.find((v) => v.id === r.listing.currentVersionId);
    const manifest = manifests.find((m) => m.versionId === r.listing.currentVersionId);
    if (!version || !manifest) continue;
    if (opts.activeOnly && version.status !== "approved") continue;
    const rep = reps.get(version.id);
    const bench = benches.find((b) => b.versionId === version.id);
    out.push({
      listing: r.listing,
      version,
      manifest: manifest.manifest as Manifest,
      capabilities: caps.filter((c) => c.versionId === version.id).map((c) => c.capabilityId),
      creatorName: r.creatorName,
      external: exts.find((e) => e.versionId === version.id) ?? null,
      reputation: rep
        ? { score: rep.score, confidence: rep.confidence, sampleSize: rep.sampleSize, successRate: rep.successRate, validationPassRate: rep.validationPassRate, benchmarkAccuracy: rep.benchmarkAccuracy, p50LatencyMs: rep.p50LatencyMs }
        : null,
      latestBenchmark: bench ? { status: bench.status, accuracy: bench.accuracy, finishedAt: bench.finishedAt, dataSource: bench.dataSource } : null,
    });
  }
  return out;
}

/** Real execution statistics for a version (counts only what actually happened). */
export async function executionStats(db: DB, versionIds: string[]) {
  if (!versionIds.length) return new Map<string, { total: number; succeeded: number; failed: number; avgLatencyMs: number | null; validated: number; contradicted: number }>();
  const ex = await db
    .select({ versionId: executions.versionId, status: executions.status, latency: executions.latencyMs, id: executions.id })
    .from(executions)
    .where(and(inArray(executions.versionId, versionIds), eq(executions.context, "workflow")));
  const vr = await db
    .select({ versionId: validationResults.versionId, status: validationResults.status })
    .from(validationResults)
    .where(and(inArray(validationResults.versionId, versionIds), sql`${validationResults.executionId} is not null`, sql`${validationResults.benchmarkRunId} is null`));
  const map = new Map<string, { total: number; succeeded: number; failed: number; avgLatencyMs: number | null; validated: number; contradicted: number }>();
  for (const id of versionIds) {
    const mine = ex.filter((e) => e.versionId === id && e.status !== "running");
    const lat = mine.map((m) => m.latency).filter((l): l is number => l !== null);
    const v = vr.filter((x) => x.versionId === id);
    map.set(id, {
      total: mine.length,
      succeeded: mine.filter((m) => m.status === "succeeded").length,
      failed: mine.filter((m) => m.status !== "succeeded").length,
      avgLatencyMs: lat.length ? Math.round(lat.reduce((s, l) => s + l, 0) / lat.length) : null,
      validated: v.filter((x) => x.status === "verified" || x.status === "partially_verified").length,
      contradicted: v.filter((x) => x.status === "contradicted").length,
    });
  }
  return map;
}
