import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "../db/client";
import { benchmarkRuns, listingVersions, reputationSnapshots } from "../db/schema";
import { executionStats, loadListings, type ListingRecord } from "./listings";
import { capabilityById } from "./capabilities";
import { GATEWAY_TOOLS } from "../cmc/endpoints";
import { skillById } from "../cmc/skills";
import { PERMISSIONS } from "../agents/contract";
import { toJsonSafe } from "../json-safe";

/** Public, evidence-only representation of a listing (no secrets, no endpoint auth). */
export function publicListing(r: ListingRecord, stats?: { total: number; succeeded: number; failed: number; avgLatencyMs: number | null; validated: number; contradicted: number }) {
  const m = r.manifest;
  return toJsonSafe({
    id: r.listing.id,
    name: r.listing.name,
    description: r.listing.description,
    type: r.listing.type,
    category: r.listing.category,
    status: r.listing.status,
    statusReason: r.listing.statusReason,
    firstParty: r.listing.firstParty,
    creator: r.creatorName,
    version: r.version.version,
    versionId: r.version.id,
    publishedAt: r.version.publishedAt,
    priceAtomic: r.version.priceAtomic,
    expectedLatencyMs: r.version.expectedLatencyMs,
    payoutAddress: r.version.payoutAddress,
    executionKind: m.execution.kind,
    capabilities: r.capabilities.map((c) => ({ id: c, name: capabilityById(c)?.name ?? c })),
    supportedChains: m.supportedChains,
    cmcTools: m.cmcTools.map((t) => ({ id: t, label: GATEWAY_TOOLS.find((g) => g.id === t)?.label ?? t })),
    skills: m.skills.map((s) => ({ id: s, name: skillById(s)?.name ?? s })),
    permissions: m.permissions.map((p) => ({ id: p, label: PERMISSIONS.find((x) => x.id === p)?.label ?? p })),
    limits: m.limits,
    inputSchema: m.inputSchema,
    outputSchema: m.outputSchema,
    reputation: r.reputation,
    latestBenchmark: r.latestBenchmark,
    stats: stats ?? null,
  });
}

export async function searchListings(q: { query?: string; category?: string; type?: string; maxPriceAtomic?: bigint; minScore?: number; includeUnavailable?: boolean }) {
  const db = await getDb();
  const all = await loadListings(db, { activeOnly: !q.includeUnavailable });
  const visible = all.filter((r) => ["approved", "paused"].includes(r.listing.status) && r.version.status === "approved");
  const needle = q.query?.toLowerCase().trim();
  const filtered = visible.filter((r) => {
    if (needle && ![r.listing.name, r.listing.description, r.listing.category, ...r.capabilities, ...r.capabilities.map((c) => capabilityById(c)?.name ?? "")].join(" ").toLowerCase().includes(needle)) return false;
    if (q.category && r.listing.category !== q.category) return false;
    if (q.type && r.listing.type !== q.type) return false;
    if (q.maxPriceAtomic !== undefined && r.version.priceAtomic > q.maxPriceAtomic) return false;
    if (q.minScore !== undefined && (r.reputation?.score ?? 0) < q.minScore) return false;
    return true;
  });
  const stats = await executionStats(db, filtered.map((r) => r.version.id));
  return filtered.map((r) => publicListing(r, stats.get(r.version.id)));
}

export async function listingDetail(id: string, viewer: { id: string; role: string } | null) {
  const db = await getDb();
  const [rec] = await loadListings(db, { ids: [id] });
  if (!rec) return null;
  const isOwner = viewer && (viewer.id === rec.listing.creatorId || viewer.role === "admin");
  if (!["approved", "paused"].includes(rec.listing.status) && !isOwner) return null;
  const versions = await db.select().from(listingVersions).where(eq(listingVersions.listingId, id)).orderBy(desc(listingVersions.createdAt));
  const published = versions.filter((v) => ["approved", "superseded"].includes(v.status));
  const benches = await db.select().from(benchmarkRuns).where(eq(benchmarkRuns.versionId, rec.version.id)).orderBy(desc(benchmarkRuns.startedAt)).limit(5);
  const reps = await db.select().from(reputationSnapshots).where(eq(reputationSnapshots.versionId, rec.version.id)).orderBy(desc(reputationSnapshots.computedAt)).limit(30);
  const stats = await executionStats(db, [rec.version.id]);
  const allStats = await executionStats(db, published.map((v) => v.id));
  return toJsonSafe({
    listing: publicListing(rec, stats.get(rec.version.id)),
    versions: published.map((v) => ({ id: v.id, version: v.version, status: v.status, publishedAt: v.publishedAt, priceAtomic: v.priceAtomic, changelog: v.changelog, stats: allStats.get(v.id) ?? null })),
    benchmarks: benches,
    reputationHistory: reps.map((r) => ({ at: r.computedAt, score: r.score, confidence: r.confidence, sampleSize: r.sampleSize })),
    isOwner: !!isOwner,
  });
}

export async function versionsOf(ids: string[]) {
  const db = await getDb();
  return ids.length ? db.select().from(listingVersions).where(and(inArray(listingVersions.id, ids))) : [];
}
