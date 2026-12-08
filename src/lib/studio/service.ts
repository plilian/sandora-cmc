import "server-only";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { config } from "../config";
import { getDb, type DB } from "../db/client";
import { agentManifests, benchmarkRuns, cmcToolConfigs, executions, externalEndpoints, listingVersionCapabilities, listingVersions, listings, modelCredentials, toolCalls, validationResults } from "../db/schema";
import { getGateway, getMcp } from "../cmc";
import { newId, slugify } from "../ids";
import { audit } from "../audit";
import { HttpError } from "../http";
import { toJsonSafe } from "../json-safe";
import { parseUsdc } from "../money";
import { DEFAULT_INPUT_SCHEMA, DEFAULT_OUTPUT_SCHEMA, ManifestSchema, PROTOCOL_VERSION, type AgentInput, type Manifest } from "../agents/contract";
import { executeListingVersion } from "../agents/runtime";
import { TEMPLATES, TemplateConfigSchemas, type TemplateId } from "../agents/templates";
import { CAPABILITY_IDS, CATEGORIES, capabilityById } from "../registry/capabilities";
import { CMC_SKILLS, SKILLS_PINNED_COMMIT, skillById } from "../cmc/skills";
import { encryptSecret, sha256, stableStringify } from "../security/crypto";
import { checkUrl, EgressError, safeFetchJson } from "../security/ssrf";
import { extractIntent } from "../orchestrator/intent";
import { resolveEntities } from "../orchestrator/entities";
import { ReferenceProvider } from "../validation/reference";
import { validateOutput } from "../validation/validator";
import { runBenchmarks, staticChecks } from "../validation/benchmarks";
import { llmAvailable } from "../llm/adapter";
import { MODEL_PROVIDER_IDS, MODEL_PROVIDERS, modelChoiceError } from "../llm/providers";

/**
 * Agent Studio: draft → test → benchmark → publish. Creators configure approved templates, LLM instructions,
 * or an external HTTPS endpoint; no user code ever runs on the server. Published versions are immutable.
 */

export const DraftSchema = z
  .object({
    type: z.enum(["agent", "tool"]),
    name: z.string().trim().min(3).max(60),
    description: z.string().trim().min(20).max(600),
    category: z.enum(CATEGORIES),
    capabilities: z.array(z.string()).min(1).max(8).refine((a) => a.every((c) => CAPABILITY_IDS.includes(c)), "Unknown capability"),
    executionKind: z.enum(["template", "llm", "external"]),
    template: z.enum(["metric_screener", "basket_valuation", "peg_monitor"]).optional(),
    templateConfig: z.record(z.string(), z.unknown()).optional(),
    instructions: z.string().max(6000).optional(),
    model: z.string().max(80).optional(),
    /** AI agents run on the creator's own model account: provider, model and API key (the key is stored encrypted). */
    modelProvider: z.enum(MODEL_PROVIDER_IDS).optional(),
    modelApiKey: z.string().trim().max(300).optional(),
    externalUrl: z.string().max(500).optional(),
    externalAuthType: z.enum(["none", "bearer", "header"]).optional(),
    externalAuthHeaderName: z.string().max(60).optional(),
    externalAuthSecret: z.string().max(500).optional(),
    cmcTools: z.array(z.string()).max(20).default([]),
    skills: z.array(z.string()).max(10).default([]),
    priceUsd: z.string().regex(/^\d+(\.\d{1,6})?$/),
    payoutAddress: z
      .string()
      .regex(/^0x[0-9a-fA-F]{40}$/, "Must be an EVM address")
      .optional()
      .or(z.literal("")),
    expectedLatencyMs: z.number().int().min(50).max(60000).default(2000),
    timeoutMs: z.number().int().min(1000).max(60000).default(15000),
    maxToolCalls: z.number().int().min(0).max(20).default(6),
    supportedChains: z.array(z.string().max(40)).max(20).default([]),
    changelog: z.string().max(400).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.executionKind === "template" && !d.template) ctx.addIssue({ code: "custom", path: ["template"], message: "Choose a template" });
    if (d.executionKind === "llm" && (!d.instructions || d.instructions.length < 20)) ctx.addIssue({ code: "custom", path: ["instructions"], message: "Instructions must be at least 20 characters" });
    if (d.executionKind === "llm") {
      const e = modelChoiceError(d.modelProvider ?? "", d.model ?? "", d.modelApiKey || undefined);
      if (e) ctx.addIssue({ code: "custom", path: ["model"], message: e });
      if (d.cmcTools.length === 0 && d.skills.length === 0) ctx.addIssue({ code: "custom", path: ["cmcTools"], message: "Choose at least one CoinMarketCap tool or Skill, so your agent has data to work with" });
    }
    if (d.executionKind === "external" && !d.externalUrl) ctx.addIssue({ code: "custom", path: ["externalUrl"], message: "Endpoint URL is required" });
    if (d.executionKind === "llm" && d.type === "tool") ctx.addIssue({ code: "custom", path: ["type"], message: "Deterministic tools cannot use a language model" });
    if (d.executionKind === "template" && d.type === "agent") ctx.addIssue({ code: "custom", path: ["type"], message: "Templates are deterministic tools" });
  });
export type DraftInput = z.infer<typeof DraftSchema>;

function buildManifest(d: DraftInput): Manifest {
  const permissions = new Set<string>(["cmc.read"]);
  if (d.capabilities.some((c) => c.startsWith("portfolio.") || c === "stablecoin.stress")) permissions.add("portfolio.holdings");
  if (d.executionKind === "llm") permissions.add("llm.creator_key");
  if (d.executionKind === "external") permissions.add("network.egress");
  const skillTools = d.skills.flatMap((s) => skillById(s)?.grants ?? []);
  let execution: Manifest["execution"];
  let tools = [...new Set([...d.cmcTools, ...skillTools])];
  if (d.executionKind === "template") {
    const t = d.template as TemplateId;
    const cfg = TemplateConfigSchemas[t].parse(d.templateConfig ?? TEMPLATES[t].defaultConfig);
    execution = { kind: "template", template: t, config: cfg as Record<string, unknown> };
    tools = TEMPLATES[t].tools;
  } else if (d.executionKind === "llm") {
    const guidance = d.skills.map((s) => skillById(s)?.guidance).filter(Boolean).join("\n");
    execution = { kind: "llm", provider: d.modelProvider!, model: d.model!, instructions: `${d.instructions}${guidance ? `\n\nReviewed skill guidance:\n${guidance}` : ""}`.slice(0, 6000), maxToolCalls: Math.min(d.maxToolCalls, 12) };
  } else {
    execution = { kind: "external", url: d.externalUrl!, authType: d.externalAuthType ?? "none", authHeaderName: d.externalAuthHeaderName, timeoutMs: Math.min(d.timeoutMs, 30000) };
    tools = [];
  }
  return {
    schemaVersion: 1,
    name: d.name,
    description: d.description,
    type: d.type,
    category: d.category,
    capabilities: d.capabilities,
    supportedChains: d.supportedChains,
    supportedAssets: "any",
    inputSchema: DEFAULT_INPUT_SCHEMA,
    outputSchema: DEFAULT_OUTPUT_SCHEMA,
    cmcTools: tools,
    skills: d.skills.filter((s) => skillById(s)?.status === "supported"),
    permissions: [...permissions],
    execution,
    priceAtomic: parseUsdc(d.priceUsd).toString(),
    expectedLatencyMs: d.expectedLatencyMs,
    payoutAddress: d.payoutAddress ? d.payoutAddress : null,
    limits: { timeoutMs: d.timeoutMs, maxToolCalls: d.maxToolCalls },
  };
}

async function ownedListing(db: DB, user: { id: string; role: string }, listingId: string) {
  const [l] = await db.select().from(listings).where(eq(listings.id, listingId));
  if (!l || (l.creatorId !== user.id && user.role !== "admin")) throw new HttpError(404, "Listing not found");
  if (l.firstParty && user.role !== "admin") throw new HttpError(403, "First-party listings are managed by administrators");
  return l;
}

async function latestVersion(db: DB, listingId: string) {
  const [v] = await db.select().from(listingVersions).where(eq(listingVersions.listingId, listingId)).orderBy(desc(listingVersions.createdAt)).limit(1);
  return v ?? null;
}

async function writeVersionData(db: DB, versionId: string, manifest: Manifest, d: DraftInput) {
  const parsed = ManifestSchema.safeParse(manifest);
  if (!parsed.success) throw new HttpError(422, "Manifest is invalid", parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  if (manifest.execution.kind === "external") {
    try {
      checkUrl(manifest.execution.url, { allowedDevOrigins: config().external.allowedDevOrigins });
    } catch (e) {
      throw new HttpError(422, `Endpoint rejected: ${(e as Error).message}`);
    }
  }
  await db.delete(agentManifests).where(eq(agentManifests.versionId, versionId));
  await db.insert(agentManifests).values({ versionId, manifest, inputSchema: manifest.inputSchema, outputSchema: manifest.outputSchema, contentHash: sha256(stableStringify(manifest)) });
  await db.delete(listingVersionCapabilities).where(eq(listingVersionCapabilities.versionId, versionId));
  await db.insert(listingVersionCapabilities).values(manifest.capabilities.map((c) => ({ versionId, capabilityId: c })));
  await db.delete(cmcToolConfigs).where(eq(cmcToolConfigs.versionId, versionId));
  const rows = [
    ...manifest.cmcTools.map((t) => ({ id: newId("tcfg"), versionId, toolId: t, kind: (t.startsWith("mcp.") ? "mcp" : "rest") as "mcp" | "rest", pinnedRef: null })),
    ...manifest.skills.map((s) => ({ id: newId("tcfg"), versionId, toolId: `skill:${s}`, kind: "skill" as const, pinnedRef: SKILLS_PINNED_COMMIT })),
  ];
  if (rows.length) await db.insert(cmcToolConfigs).values(rows);
  if (manifest.execution.kind === "external") {
    const [existing] = await db.select().from(externalEndpoints).where(eq(externalEndpoints.versionId, versionId));
    const secretEnc = d.externalAuthSecret ? encryptSecret(d.externalAuthSecret) : (existing?.authSecretEnc ?? null);
    await db.delete(externalEndpoints).where(eq(externalEndpoints.versionId, versionId));
    await db.insert(externalEndpoints).values({ versionId, url: manifest.execution.url, authType: manifest.execution.authType, authHeaderName: manifest.execution.authHeaderName ?? null, authSecretEnc: secretEnc });
  } else {
    await db.delete(externalEndpoints).where(eq(externalEndpoints.versionId, versionId));
  }
  if (manifest.execution.kind === "llm") {
    // The creator's own key: a new one replaces the saved one; without one, the saved key is kept if it is for the same provider.
    const [existing] = await db.select().from(modelCredentials).where(eq(modelCredentials.versionId, versionId));
    const key = d.modelApiKey?.trim();
    if (key) {
      await db.delete(modelCredentials).where(eq(modelCredentials.versionId, versionId));
      await db.insert(modelCredentials).values({ versionId, provider: manifest.execution.provider, apiKeyEnc: encryptSecret(key), keyHint: key.slice(-4) });
    } else if (!existing || existing.provider !== manifest.execution.provider) {
      throw new HttpError(422, "Add your own API key for this model. Your agent runs on your model account, never on Sandora's.");
    }
  } else {
    await db.delete(modelCredentials).where(eq(modelCredentials.versionId, versionId));
  }
  await db
    .update(listingVersions)
    .set({ executionKind: manifest.execution.kind, priceAtomic: BigInt(manifest.priceAtomic), expectedLatencyMs: manifest.expectedLatencyMs, payoutAddress: manifest.payoutAddress, changelog: d.changelog ?? null })
    .where(eq(listingVersions.id, versionId));
}

/** Guest (demo) sessions can build template and LLM agents, but registering an outside endpoint needs a full account. */
function assertExecutionAllowed(user: { guest?: boolean }, d: DraftInput) {
  if (user.guest && d.executionKind === "external")
    throw new HttpError(403, "Registering an externally hosted agent needs a full account. Create one from the sign-up page, then register your endpoint.");
}

export async function createDraft(user: { id: string; role: string; guest?: boolean }, d: DraftInput) {
  assertExecutionAllowed(user, d);
  const db = await getDb();
  const manifest = buildManifest(d);
  let id = slugify(d.name) || "agent";
  const clash = await db.select({ id: listings.id }).from(listings).where(eq(listings.id, id));
  if (clash.length) id = `${id}-${newId("x").slice(-5)}`;
  const versionId = newId("lv");
  await db.transaction(async (tx) => {
    await tx.insert(listings).values({ id, creatorId: user.id, name: d.name, description: d.description, type: d.type, category: d.category, status: "draft", currentVersionId: null });
    await tx.insert(listingVersions).values({ id: versionId, listingId: id, version: "0.1.0", status: "draft", executionKind: manifest.execution.kind, priceAtomic: BigInt(manifest.priceAtomic), expectedLatencyMs: manifest.expectedLatencyMs, payoutAddress: manifest.payoutAddress });
    await writeVersionData(tx as unknown as DB, versionId, manifest, d);
    await audit(tx, { actorType: "user", actorId: user.id, action: "listing.create_draft", targetType: "listing", targetId: id });
  });
  return { listingId: id, versionId };
}

export async function updateDraft(user: { id: string; role: string; guest?: boolean }, listingId: string, d: DraftInput) {
  assertExecutionAllowed(user, d);
  const db = await getDb();
  const l = await ownedListing(db, user, listingId);
  const v = await latestVersion(db, listingId);
  if (!v || v.status !== "draft") throw new HttpError(409, "Only draft versions can be edited. Create a new version to make changes.");
  const manifest = buildManifest(d);
  await db.transaction(async (tx) => {
    await writeVersionData(tx as unknown as DB, v.id, manifest, d);
    if (l.status === "draft") await tx.update(listings).set({ name: d.name, description: d.description, type: d.type, category: d.category, updatedAt: new Date() }).where(eq(listings.id, listingId));
    await audit(tx, { actorType: "user", actorId: user.id, action: "listing.update_draft", targetType: "listing", targetId: listingId, details: { versionId: v.id } });
  });
  return { versionId: v.id };
}

export async function newVersion(user: { id: string; role: string }, listingId: string) {
  const db = await getDb();
  await ownedListing(db, user, listingId);
  const v = await latestVersion(db, listingId);
  if (!v) throw new HttpError(404, "No version to copy");
  if (v.status === "draft") return { versionId: v.id };
  const [m] = await db.select().from(agentManifests).where(eq(agentManifests.versionId, v.id));
  const [maj, min] = v.version.split(".").map(Number);
  const next = `${maj}.${min + 1}.0`;
  const id = newId("lv");
  const manifest = m.manifest as Manifest;
  await db.transaction(async (tx) => {
    await tx.insert(listingVersions).values({ id, listingId, version: next, status: "draft", executionKind: v.executionKind, priceAtomic: v.priceAtomic, expectedLatencyMs: v.expectedLatencyMs, payoutAddress: v.payoutAddress });
    await tx.insert(agentManifests).values({ versionId: id, manifest, inputSchema: manifest.inputSchema, outputSchema: manifest.outputSchema, contentHash: sha256(stableStringify(manifest)) });
    await tx.insert(listingVersionCapabilities).values(manifest.capabilities.map((c) => ({ versionId: id, capabilityId: c })));
    const [ext] = await tx.select().from(externalEndpoints).where(eq(externalEndpoints.versionId, v.id));
    if (ext) await tx.insert(externalEndpoints).values({ ...ext, versionId: id, healthStatus: "unknown", lastHealthAt: null, lastHealthDetail: null });
    const [cred] = await tx.select().from(modelCredentials).where(eq(modelCredentials.versionId, v.id));
    if (cred) await tx.insert(modelCredentials).values({ ...cred, versionId: id, createdAt: new Date() });
    const tools = await tx.select().from(cmcToolConfigs).where(eq(cmcToolConfigs.versionId, v.id));
    if (tools.length) await tx.insert(cmcToolConfigs).values(tools.map((t) => ({ ...t, id: newId("tcfg"), versionId: id })));
    await audit(tx, { actorType: "user", actorId: user.id, action: "listing.new_version", targetType: "listing", targetId: listingId, details: { from: v.version, to: next } });
  });
  return { versionId: id, version: next };
}

export const TestSchema = z.object({ query: z.string().trim().min(3).max(1000), holdings: z.string().max(500).optional() });

/** Playground run: real execution + real validation, no payment, not counted toward reputation. */
export async function testDraft(user: { id: string; role: string }, listingId: string, t: z.infer<typeof TestSchema>) {
  const db = await getDb();
  await ownedListing(db, user, listingId);
  const v = await latestVersion(db, listingId);
  if (!v) throw new HttpError(404, "No version");
  const [m] = await db.select().from(agentManifests).where(eq(agentManifests.versionId, v.id));
  const [ext] = await db.select().from(externalEndpoints).where(eq(externalEndpoints.versionId, v.id));
  const [cred] = await db.select().from(modelCredentials).where(eq(modelCredentials.versionId, v.id));
  const manifest = m.manifest as Manifest;
  const gw = getGateway();
  const { intent } = await extractIntent(t.query, t.holdings);
  const executionId = newId("exe");
  const resolution = await resolveEntities(gw, intent, { userId: user.id, executionId });
  const input: AgentInput = {
    protocol: PROTOCOL_VERSION,
    requestId: executionId,
    task: { capability: manifest.capabilities[0], capabilities: manifest.capabilities, instruction: t.query, params: { ...intent.params } },
    assets: resolution.assets,
    holdings: manifest.permissions.includes("portfolio.holdings") ? resolution.holdings : undefined,
    referenceTimestamp: new Date().toISOString(),
    limits: manifest.limits,
  };
  await db.insert(executions).values({ id: executionId, listingId, versionId: v.id, userId: user.id, context: "playground", status: "running", input: toJsonSafe(input) as object });
  const ctx = { executionId, userId: user.id };
  const outcome = await executeListingVersion({
    manifest,
    input,
    gateway: gw,
    mcp: getMcp(),
    gatewayCtx: ctx,
    externalAuth: ext ? { authType: ext.authType, headerName: ext.authHeaderName, secretEnc: ext.authSecretEnc } : null,
    modelAuth: cred ? { provider: cred.provider, keyEnc: cred.apiKeyEnc } : null,
  });
  let validation = null;
  if (outcome.output) {
    const refs = new ReferenceProvider(gw, ctx);
    validation = await validateOutput(outcome.output, { refs, assets: resolution.assets, holdings: resolution.holdings }, { factual: manifest.capabilities.some((c) => capabilityById(c)?.factual) });
  }
  await db.update(executions).set({ status: outcome.status, finishedAt: new Date(), latencyMs: outcome.latencyMs, output: outcome.output ? (toJsonSafe(outcome.output) as object) : null, error: outcome.error, validationSummary: validation ? { counts: validation.counts, passed: validation.passed } : null, completeness: validation?.completeness ?? null, toolCallCount: outcome.toolCallCount }).where(eq(executions.id, executionId));
  return toJsonSafe({
    executionId,
    status: outcome.status,
    error: outcome.error,
    latencyMs: outcome.latencyMs,
    output: outcome.output,
    validation,
    trace: outcome.evidence,
    resolvedAssets: resolution.assets,
    ambiguities: resolution.ambiguities,
    cost: { estimatedServiceAtomic: manifest.priceAtomic, actualDataAtomic: outcome.dataCostAtomic.toString(), actualLlmAtomic: outcome.llmCostAtomic.toString(), toolCalls: outcome.toolCallCount },
    usedFixtures: outcome.usedFixtures,
  });
}

export async function benchmarkDraft(user: { id: string; role: string }, listingId: string) {
  const db = await getDb();
  await ownedListing(db, user, listingId);
  const v = await latestVersion(db, listingId);
  if (!v) throw new HttpError(404, "No version");
  if (v.status !== "draft" && v.status !== "rejected") throw new HttpError(409, "Benchmarks run on draft versions; create a new version first");
  const r = await runBenchmarks(db, v.id, user.id);
  if (r.status === "failed") await db.update(listingVersions).set({ rejectionReason: "Mandatory benchmark failed" }).where(eq(listingVersions.id, v.id));
  return r;
}

export async function publishDraft(user: { id: string; role: string }, listingId: string) {
  const db = await getDb();
  const l = await ownedListing(db, user, listingId);
  const v = await latestVersion(db, listingId);
  if (!v || v.status !== "draft") throw new HttpError(409, "No draft version to publish");
  const [m] = await db.select().from(agentManifests).where(eq(agentManifests.versionId, v.id));
  const fail = staticChecks(m.manifest).filter((c) => !c.passed);
  if (fail.length) throw new HttpError(422, `Mandatory checks failed: ${fail.map((f) => f.detail).join("; ")}`);
  const [bench] = await db.select().from(benchmarkRuns).where(eq(benchmarkRuns.versionId, v.id)).orderBy(desc(benchmarkRuns.startedAt)).limit(1);
  if (!bench) throw new HttpError(409, "Run the mandatory benchmarks before publishing");
  if (bench.status !== "passed") {
    await db.update(listingVersions).set({ status: "rejected", rejectionReason: `Latest benchmark ${bench.status}` }).where(eq(listingVersions.id, v.id));
    // Keep editing possible: a rejected version can be re-drafted.
    await db.update(listingVersions).set({ status: "draft" }).where(eq(listingVersions.id, v.id));
    throw new HttpError(409, bench.status === "error" ? "Benchmarks were inconclusive because reference data was unavailable — re-run them." : "The latest mandatory benchmark failed. Fix the issues and re-run before publishing.");
  }
  const manifest = m.manifest as Manifest;
  if (manifest.execution.kind === "llm" && !llmAvailable()) throw new HttpError(409, "LLM agents cannot be published while no language model is configured on this instance.");
  await db.transaction(async (tx) => {
    await tx.update(listingVersions).set({ status: "superseded" }).where(and(eq(listingVersions.listingId, listingId), eq(listingVersions.status, "approved"), ne(listingVersions.id, v.id)));
    await tx.update(listingVersions).set({ status: "approved", submittedAt: new Date(), publishedAt: new Date(), rejectionReason: null }).where(eq(listingVersions.id, v.id));
    await tx.update(listings).set({ status: l.status === "paused" ? "paused" : "approved", currentVersionId: v.id, name: manifest.name, description: manifest.description, category: manifest.category, type: manifest.type, statusReason: null, updatedAt: new Date() }).where(eq(listings.id, listingId));
    await audit(tx, { actorType: "user", actorId: user.id, action: "listing.publish", targetType: "listing", targetId: listingId, details: { versionId: v.id, version: v.version, benchmarkRun: bench.id } });
  });
  return { versionId: v.id, version: v.version };
}

/**
 * Deletes an agent its creator no longer wants. One that was never published (drafts, with their playground tests and
 * benchmark runs) is deleted for good. One that was published is taken off the marketplace instead, so the runs and
 * receipts that used it keep their record.
 */
export async function deleteListing(user: { id: string; role: string }, listingId: string) {
  const db = await getDb();
  const l = await ownedListing(db, user, listingId);
  const versions = await db.select().from(listingVersions).where(eq(listingVersions.listingId, listingId));
  const everPublished = l.status !== "draft" || versions.some((v) => v.publishedAt !== null || v.status === "approved");
  const usedInRuns = (await db.select({ id: executions.id }).from(executions).where(and(eq(executions.listingId, listingId), ne(executions.context, "playground"), ne(executions.context, "benchmark"))).limit(1)).length > 0;
  if (everPublished || usedInRuns) {
    await db.update(listings).set({ status: "removed", statusReason: "Removed by its creator." }).where(eq(listings.id, listingId));
    await audit(db, { actorType: "user", actorId: user.id, action: "listing.remove", targetType: "listing", targetId: listingId });
    return { deleted: false, removed: true };
  }
  await db.transaction(async (tx) => {
    const exe = await tx.select({ id: executions.id }).from(executions).where(eq(executions.listingId, listingId));
    const ids = exe.map((e) => e.id);
    if (ids.length) {
      await tx.delete(validationResults).where(inArray(validationResults.executionId, ids));
      await tx.delete(toolCalls).where(inArray(toolCalls.executionId, ids));
      await tx.delete(executions).where(inArray(executions.id, ids));
    }
    await tx.update(listings).set({ currentVersionId: null }).where(eq(listings.id, listingId));
    await tx.delete(listingVersions).where(eq(listingVersions.listingId, listingId));
    await tx.delete(listings).where(eq(listings.id, listingId));
    await audit(tx, { actorType: "user", actorId: user.id, action: "listing.delete", targetType: "listing", targetId: listingId, details: { name: l.name } });
  });
  return { deleted: true, removed: false };
}

export async function setListingStatus(user: { id: string; role: string }, listingId: string, action: "pause" | "resume" | "remove") {
  const db = await getDb();
  const l = await ownedListing(db, user, listingId);
  const next = action === "pause" ? "paused" : action === "remove" ? "removed" : "approved";
  if (action === "resume" && (!l.currentVersionId || l.status !== "paused")) throw new HttpError(409, "Only paused, published listings can be resumed");
  if (l.status === "suspended") throw new HttpError(403, "Suspended by an administrator");
  await db.update(listings).set({ status: next, updatedAt: new Date() }).where(eq(listings.id, listingId));
  await audit(db, { actorType: "user", actorId: user.id, action: `listing.${action}`, targetType: "listing", targetId: listingId });
}

export async function healthCheck(user: { id: string; role: string }, listingId: string) {
  const db = await getDb();
  await ownedListing(db, user, listingId);
  const v = await latestVersion(db, listingId);
  const [ext] = v ? await db.select().from(externalEndpoints).where(eq(externalEndpoints.versionId, v.id)) : [];
  if (!ext) throw new HttpError(409, "This listing is not an external agent");
  const probe: AgentInput = { protocol: PROTOCOL_VERSION, requestId: newId("health"), task: { capability: "health", capabilities: [], instruction: "health check", params: {} }, assets: [], referenceTimestamp: new Date().toISOString(), limits: { timeoutMs: 5000, maxToolCalls: 0 } };
  let status: "healthy" | "unhealthy" = "unhealthy";
  let detail = "";
  try {
    const { decryptSecret } = await import("../security/crypto");
    const headers: Record<string, string> = { "x-sandora-protocol": PROTOCOL_VERSION, "x-sandora-health": "1" };
    if (ext.authType !== "none" && ext.authSecretEnc) {
      const s = decryptSecret(ext.authSecretEnc);
      if (ext.authType === "bearer") headers.authorization = `Bearer ${s}`;
      else headers[(ext.authHeaderName || "x-api-key").toLowerCase()] = s;
    }
    const r = await safeFetchJson(ext.url, { method: "POST", headers, body: JSON.stringify(probe) }, { allowedDevOrigins: config().external.allowedDevOrigins, timeoutMs: 6000, maxResponseBytes: 64_000 });
    status = r.status === 200 ? "healthy" : "unhealthy";
    detail = `HTTP ${r.status} in ${r.latencyMs}ms`;
  } catch (err) {
    detail = err instanceof EgressError ? err.message : (err as Error).message;
  }
  await db.update(externalEndpoints).set({ healthStatus: status, lastHealthAt: new Date(), lastHealthDetail: detail }).where(eq(externalEndpoints.versionId, ext.versionId));
  return { status, detail };
}

/** Everything the Studio needs to render a listing's builder state. */
export async function studioState(user: { id: string; role: string }, listingId: string) {
  const db = await getDb();
  const l = await ownedListing(db, user, listingId);
  const versions = await db.select().from(listingVersions).where(eq(listingVersions.listingId, listingId)).orderBy(desc(listingVersions.createdAt));
  const ids = versions.map((v) => v.id);
  const creds = ids.length ? await db.select({ versionId: modelCredentials.versionId, provider: modelCredentials.provider, keyHint: modelCredentials.keyHint }).from(modelCredentials).where(inArray(modelCredentials.versionId, ids)) : [];
  const [manifests, benches, ext, tests] = await Promise.all([
    ids.length ? db.select().from(agentManifests).where(inArray(agentManifests.versionId, ids)) : [],
    ids.length ? db.select().from(benchmarkRuns).where(inArray(benchmarkRuns.versionId, ids)).orderBy(desc(benchmarkRuns.startedAt)) : [],
    ids.length ? db.select().from(externalEndpoints).where(inArray(externalEndpoints.versionId, ids)) : [],
    ids.length
      ? db.select({ id: executions.id, versionId: executions.versionId, status: executions.status, startedAt: executions.startedAt, latencyMs: executions.latencyMs, validationSummary: executions.validationSummary }).from(executions).where(and(inArray(executions.versionId, ids), eq(executions.context, "playground"))).orderBy(desc(executions.startedAt)).limit(20)
      : [],
  ]);
  return toJsonSafe({
    listing: l,
    versions: versions.map((v) => ({
      ...v,
      manifest: manifests.find((m) => m.versionId === v.id)?.manifest ?? null,
      contentHash: manifests.find((m) => m.versionId === v.id)?.contentHash ?? null,
      external: (() => {
        const e = ext.find((x) => x.versionId === v.id);
        return e ? { url: e.url, authType: e.authType, authHeaderName: e.authHeaderName, hasSecret: !!e.authSecretEnc, healthStatus: e.healthStatus, lastHealthAt: e.lastHealthAt, lastHealthDetail: e.lastHealthDetail } : null;
      })(),
      benchmarks: benches.filter((b) => b.versionId === v.id),
      modelKey: creds.find((c) => c.versionId === v.id) ?? null,
    })),
    testHistory: tests,
  });
}

export function studioCatalog() {
  return {
    templates: Object.entries(TEMPLATES).map(([id, t]) => ({ id, ...t })),
    skills: CMC_SKILLS,
    skillsCommit: SKILLS_PINNED_COMMIT,
    llmAvailable: llmAvailable(),
    modelProviders: MODEL_PROVIDERS,
    allowedDevOrigins: config().external.allowedDevOrigins,
  };
}
