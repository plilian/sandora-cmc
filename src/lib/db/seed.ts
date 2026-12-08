import "server-only";
import { eq } from "drizzle-orm";
import type { DB } from "./client";
import {
  agentManifests,
  benchmarkSuites,
  capabilities,
  cmcToolConfigs,
  creatorProfiles,
  listingVersionCapabilities,
  listingVersions,
  listings,
  platformSettings,
  users,
} from "./schema";
import { CAPABILITIES } from "../registry/capabilities";
import { FIRST_PARTY, SYSTEM_USER_ID } from "../registry/first-party";
import { BENCHMARK_SUITES, GENERIC_SUITE } from "../validation/benchmark-suites";
import { sha256, stableStringify } from "../security/crypto";
import { SKILLS_PINNED_COMMIT } from "../cmc/skills";

/**
 * Idempotent seed: capability taxonomy, benchmark suites, the platform system account and the five
 * first-party listings. No demo users, reviews, executions or metrics are fabricated — those only come
 * from real activity.
 */
export async function seed(db: DB) {
  await db.insert(capabilities).values(CAPABILITIES.map((c) => ({ id: c.id, name: c.name, description: c.description, category: c.category, factual: c.factual }))).onConflictDoNothing();

  await db
    .insert(benchmarkSuites)
    .values([...BENCHMARK_SUITES, GENERIC_SUITE].map((s) => ({ id: s.id, capabilityId: s.capabilityId, name: s.name, description: s.description, version: s.version, tasks: s.tasks, passThreshold: s.passThreshold, mandatory: true })))
    .onConflictDoNothing();

  await db.insert(users).values({ id: SYSTEM_USER_ID, email: "system@sandora.local", name: "Sandora", role: "system", passwordHash: null }).onConflictDoNothing();
  await db.insert(creatorProfiles).values({ userId: SYSTEM_USER_ID, displayName: "Sandora (first-party)", bio: "Listings built and operated by the Sandora team." }).onConflictDoNothing();

  await db.insert(platformSettings).values({ key: "platform_fee_bps", value: { bps: 1000 } }).onConflictDoNothing();

  for (const fp of FIRST_PARTY) {
    const existing = await db.select({ id: listings.id }).from(listings).where(eq(listings.id, fp.id));
    if (existing.length) continue;
    const versionId = `lv_${fp.id.replace(/-/g, "_")}_${fp.version.replace(/\./g, "_")}`;
    const m = fp.manifest;
    await db.transaction(async (tx) => {
      await tx.insert(listings).values({
        id: fp.id,
        creatorId: SYSTEM_USER_ID,
        name: m.name,
        description: m.description,
        type: m.type,
        category: m.category,
        status: "approved",
        firstParty: true,
        currentVersionId: versionId,
        statusReason: "First-party listing. Mandatory benchmarks run against CoinMarketCap data after start-up.",
      });
      await tx.insert(listingVersions).values({
        id: versionId,
        listingId: fp.id,
        version: fp.version,
        status: "approved",
        executionKind: m.execution.kind,
        priceAtomic: BigInt(m.priceAtomic),
        expectedLatencyMs: m.expectedLatencyMs,
        payoutAddress: m.payoutAddress,
        changelog: "Initial release",
        submittedAt: new Date(),
        publishedAt: new Date(),
      });
      await tx.insert(agentManifests).values({ versionId, manifest: m, inputSchema: m.inputSchema, outputSchema: m.outputSchema, contentHash: sha256(stableStringify(m)) });
      await tx.insert(listingVersionCapabilities).values(m.capabilities.map((c) => ({ versionId, capabilityId: c })));
      const toolRows = [
        ...m.cmcTools.map((t) => ({ id: `${versionId}:${t}`, versionId, toolId: t, kind: (t.startsWith("mcp.") ? "mcp" : "rest") as "mcp" | "rest", pinnedRef: null })),
        ...m.skills.map((s) => ({ id: `${versionId}:skill:${s}`, versionId, toolId: `skill:${s}`, kind: "skill" as const, pinnedRef: SKILLS_PINNED_COMMIT })),
      ];
      if (toolRows.length) await tx.insert(cmcToolConfigs).values(toolRows);
    });
  }
}
