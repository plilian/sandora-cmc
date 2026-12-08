import "server-only";
import { eq } from "drizzle-orm";
import type { DB } from "../db/client";
import { agentManifests, benchmarkRuns, executions, externalEndpoints, listingVersions, listings, modelCredentials } from "../db/schema";
import { getGateway, getMcp } from "../cmc";
import { newId } from "../ids";
import { audit } from "../audit";
import { toJsonSafe } from "../json-safe";
import { latencyBudgetMs, ManifestSchema, PROTOCOL_VERSION, type AgentInput, type Holding, type Manifest, type ResolvedAsset } from "../agents/contract";
import { executeListingVersion } from "../agents/runtime";
import { capabilityById } from "../registry/capabilities";
import { GATEWAY_TOOLS } from "../cmc/endpoints";
import { APPROVED_MCP_TOOLS } from "../cmc/mcp";
import { ReferenceProvider } from "./reference";
import { validateOutput } from "./validator";
import { refreshReputation } from "./reputation";
import { suitesForCapabilities, type BenchmarkTask } from "./benchmark-suites";

/**
 * Mandatory pre-publication benchmarks. Answers are not hardcoded: each task's output is validated against
 * CoinMarketCap reference data fetched at run time. Data-source outages are reported as "error" (inconclusive),
 * never as agent failures.
 */

export interface TaskResult {
  suiteId: string;
  taskId: string;
  instruction: string;
  status: "passed" | "failed" | "error";
  checks: Array<{ id: string; passed: boolean; detail: string }>;
  latencyMs: number;
  counts: Record<string, number> | null;
  executionId: string;
}

const STABLES = new Set(["USDT", "USDC", "DAI"]);

async function resolveTaskAssets(task: BenchmarkTask, ctx: { userId?: string | null }): Promise<{ assets: ResolvedAsset[]; holdings: Holding[]; error?: string }> {
  const gw = getGateway();
  const assets: ResolvedAsset[] = [];
  const syms = [...new Set([...(task.symbols ?? []), ...(task.holdings ?? []).map((h) => h.symbol)])];
  if (syms.length) {
    const m = await gw.map(syms, { userId: ctx.userId ?? null });
    if (!m.ok) return { assets: [], holdings: [], error: `Entity resolution unavailable: ${m.error.message}` };
    for (const s of syms) {
      const best = m.data.filter((x) => x.symbol.toUpperCase() === s && x.isActive).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9))[0];
      if (best)
        assets.push({ key: `cmc:${best.cmcId}`, cmcId: best.cmcId, symbol: best.symbol, name: best.name, slug: best.slug, kind: STABLES.has(best.symbol) ? "stablecoin" : best.platform ? "token" : "coin", chain: best.platform?.slug ?? null, contractAddress: best.platform?.tokenAddress?.toLowerCase() ?? null, pegTarget: STABLES.has(best.symbol) ? 1 : null });
    }
  }
  if (task.token) {
    assets.push({ key: `dex:${task.token.chain}:${task.token.contractAddress}`, cmcId: null, symbol: task.token.symbol, name: null, slug: null, kind: "token", chain: task.token.chain, contractAddress: task.token.contractAddress, pegTarget: null });
  }
  const holdings = (task.holdings ?? [])
    .map((h) => {
      const a = assets.find((x) => x.symbol === h.symbol);
      return a ? { assetKey: a.key, quantity: h.quantity } : null;
    })
    .filter((x): x is Holding => x !== null);
  return { assets, holdings };
}

export function staticChecks(manifest: unknown): Array<{ id: string; passed: boolean; detail: string }> {
  const checks: Array<{ id: string; passed: boolean; detail: string }> = [];
  const parsed = ManifestSchema.safeParse(manifest);
  checks.push({ id: "manifest_schema", passed: parsed.success, detail: parsed.success ? "Manifest matches schema" : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  if (!parsed.success) return checks;
  const m = parsed.data;
  const known = new Set<string>([...GATEWAY_TOOLS.map((t) => t.id), ...Object.keys(APPROVED_MCP_TOOLS).map((t) => `mcp.${t}`)]);
  const unknownTools = m.cmcTools.filter((t) => !known.has(t));
  checks.push({ id: "tool_allowlist", passed: unknownTools.length === 0, detail: unknownTools.length ? `Unapproved tools: ${unknownTools.join(", ")}` : "All tools are on the approved gateway allowlist" });
  const unknownCaps = m.capabilities.filter((c) => !capabilityById(c));
  checks.push({ id: "capabilities", passed: unknownCaps.length === 0, detail: unknownCaps.length ? `Unknown capabilities: ${unknownCaps.join(", ")}` : "Capabilities are recognised" });
  const needsHoldings = m.capabilities.some((c) => c.startsWith("portfolio.") || c === "stablecoin.stress");
  const permOk = !needsHoldings || m.permissions.includes("portfolio.holdings");
  checks.push({ id: "permissions", passed: permOk, detail: permOk ? "Declared permissions cover the capabilities" : "Portfolio capabilities require the portfolio.holdings permission" });
  if (m.execution.kind === "llm") checks.push({ id: "llm_permission", passed: m.permissions.includes("llm.inference"), detail: "LLM agents must declare llm.inference" });
  if (m.execution.kind === "external") checks.push({ id: "egress_permission", passed: m.permissions.includes("network.egress"), detail: "External agents must declare network.egress" });
  return checks;
}

export async function runBenchmarks(db: DB, versionId: string, triggeredBy: string | null) {
  const [version] = await db.select().from(listingVersions).where(eq(listingVersions.id, versionId));
  const [manifestRow] = await db.select().from(agentManifests).where(eq(agentManifests.versionId, versionId));
  if (!version || !manifestRow) throw new Error("Version not found");
  const [listing] = await db.select().from(listings).where(eq(listings.id, version.listingId));
  const [ext] = await db.select().from(externalEndpoints).where(eq(externalEndpoints.versionId, versionId));
  const [cred] = await db.select().from(modelCredentials).where(eq(modelCredentials.versionId, versionId));
  const manifest = manifestRow.manifest as Manifest;
  const runId = newId("bench");
  const suites = suitesForCapabilities(manifest.capabilities);
  await db.insert(benchmarkRuns).values({ id: runId, versionId, status: "running", triggeredBy, suites: suites.map((s) => ({ id: s.id, name: s.name, tasks: s.tasks.map((t) => t.id) })), checks: [], dataSource: getGateway().isFixtureMode ? "fixture" : "live" });

  const checks = staticChecks(manifest);
  const taskResults: TaskResult[] = [];
  let verified = 0;
  let partial = 0;
  let verifiable = 0;
  const completeness: number[] = [];
  const latencies: number[] = [];
  let usedFixtures = false;

  if (checks.every((c) => c.passed)) {
    const { persistValidation } = await import("../orchestrator/executor");
    for (const suite of suites) {
      for (const task of suite.tasks) {
        const executionId = newId("exe");
        const resolved = await resolveTaskAssets(task, { userId: triggeredBy });
        if (resolved.error) {
          taskResults.push({ suiteId: suite.id, taskId: task.id, instruction: task.instruction, status: "error", checks: [{ id: "data_available", passed: false, detail: resolved.error }], latencyMs: 0, counts: null, executionId });
          continue;
        }
        const input: AgentInput = {
          protocol: PROTOCOL_VERSION,
          requestId: executionId,
          task: { capability: suite.capabilityId, capabilities: manifest.capabilities, instruction: task.instruction, params: task.params ?? {} },
          assets: resolved.assets,
          holdings: resolved.holdings.length ? resolved.holdings : undefined,
          referenceTimestamp: new Date().toISOString(),
          limits: manifest.limits,
        };
        await db.insert(executions).values({ id: executionId, benchmarkRunId: runId, listingId: version.listingId, versionId, userId: triggeredBy, context: "benchmark", status: "running", input: toJsonSafe(input) as object });
        const gctx = { executionId, userId: triggeredBy };
        const outcome = await executeListingVersion({ manifest, input, gateway: getGateway(), mcp: getMcp(), gatewayCtx: gctx, externalAuth: ext ? { authType: ext.authType, headerName: ext.authHeaderName, secretEnc: ext.authSecretEnc } : null, modelAuth: cred ? { provider: cred.provider, keyEnc: cred.apiKeyEnc } : null });
        if (outcome.usedFixtures) usedFixtures = true;
        latencies.push(outcome.latencyMs);
        const tChecks: TaskResult["checks"] = [];
        tChecks.push({ id: "executed", passed: outcome.status === "succeeded", detail: outcome.status === "succeeded" ? "Execution succeeded" : `${outcome.status}: ${outcome.error ?? ""}` });
        let counts: Record<string, number> | null = null;
        let status: TaskResult["status"] = "passed";
        if (outcome.output) {
          const refs = new ReferenceProvider(getGateway(), gctx);
          const factual = capabilityById(suite.capabilityId)?.factual ?? true;
          const v = await validateOutput(outcome.output, { refs, assets: resolved.assets, holdings: resolved.holdings }, { factual });
          await persistValidation(db, { executionId, versionId, benchmarkRunId: runId }, v.claims, outcome.output.claims);
          counts = v.counts;
          verified += v.counts.verified;
          partial += v.counts.partially_verified;
          verifiable += v.verifiableCount;
          completeness.push(v.completeness);
          tChecks.push({ id: "no_contradictions", passed: v.counts.contradicted === 0, detail: `${v.counts.contradicted} contradicted claim(s)` });
          tChecks.push({ id: "policy", passed: v.policyViolations.length === 0, detail: v.policyViolations.length ? v.policyViolations.join(", ") : "No policy violations" });
          for (const metric of task.requiredMetrics) {
            const rows = v.claims.filter((c) => c.metric === metric);
            const ok = rows.some((c) => c.status === "verified" || c.status === "partially_verified");
            const unavailable = rows.length > 0 && rows.every((c) => c.status === "validation_unavailable");
            tChecks.push({ id: `metric:${metric}`, passed: ok, detail: ok ? `${metric} verified against CoinMarketCap` : unavailable ? `${metric}: reference data unavailable` : rows.length ? `${metric} not verified (${rows.map((r) => r.status).join(", ")})` : `${metric} missing from output` });
            if (unavailable) status = "error";
          }
          if (task.requireConclusion) tChecks.push({ id: "conclusion", passed: outcome.output.conclusions.length > 0, detail: `${outcome.output.conclusions.length} conclusion(s)` });
          await db.update(executions).set({ status: outcome.status, finishedAt: new Date(), latencyMs: outcome.latencyMs, output: toJsonSafe(outcome.output) as object, validationSummary: { counts: v.counts, passed: v.passed }, completeness: v.completeness, toolCallCount: outcome.toolCallCount }).where(eq(executions.id, executionId));
        } else {
          await db.update(executions).set({ status: outcome.status, finishedAt: new Date(), latencyMs: outcome.latencyMs, error: outcome.error, toolCallCount: outcome.toolCallCount }).where(eq(executions.id, executionId));
        }
        const latencyBudget = latencyBudgetMs(manifest.expectedLatencyMs);
        tChecks.push({ id: "latency", passed: outcome.latencyMs <= latencyBudget, detail: `${outcome.latencyMs}ms (limit ${latencyBudget}ms)` });
        if (status !== "error") status = tChecks.every((c) => c.passed) ? "passed" : "failed";
        taskResults.push({ suiteId: suite.id, taskId: task.id, instruction: task.instruction, status, checks: tChecks, latencyMs: outcome.latencyMs, counts, executionId });
      }
    }
  }

  const failedStatic = checks.some((c) => !c.passed);
  const anyFailed = taskResults.some((t) => t.status === "failed");
  const anyError = taskResults.some((t) => t.status === "error");
  const status = failedStatic || anyFailed ? "failed" : anyError ? "error" : "passed";
  const accuracy = verifiable ? (verified + 0.5 * partial) / verifiable : null;
  await db
    .update(benchmarkRuns)
    .set({
      status,
      finishedAt: new Date(),
      checks: toJsonSafe({ static: checks, tasks: taskResults }) as object,
      accuracy,
      completeness: completeness.length ? completeness.reduce((s, c) => s + c, 0) / completeness.length : null,
      avgLatencyMs: latencies.length ? Math.round(latencies.reduce((s, l) => s + l, 0) / latencies.length) : null,
      mandatoryPassed: status === "passed",
      dataSource: usedFixtures ? "fixture" : "live",
      suites: suites.map((s) => ({ id: s.id, name: s.name, capabilityId: s.capabilityId, tasks: s.tasks.map((t) => t.id) })),
    })
    .where(eq(benchmarkRuns.id, runId));
  await refreshReputation(db, versionId);
  await audit(db, { actorType: "system", action: "benchmark.finished", targetType: "listing_version", targetId: versionId, details: { status, listing: listing?.id, accuracy } });
  return { runId, status, accuracy, taskResults, checks };
}
