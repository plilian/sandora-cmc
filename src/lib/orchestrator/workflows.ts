import "server-only";
import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import {
  apiKeys,
  executions,
  paymentIntents,
  paymentReceipts,
  settlements,
  toolCalls,
  validationResults,
  workflowSteps,
  workflows,
} from "../db/schema";
import { getGateway } from "../cmc";
import { newId } from "../ids";
import { audit } from "../audit";
import { HttpError } from "../http";
import { classifyModelFailure, llmAvailable, llmRoutes } from "../llm/adapter";
import { parseUsdc } from "../money";
import { loadListings } from "../registry/listings";
import { getPolicy } from "../payments/service";
import { toJsonSafe } from "../json-safe";
import { extractIntent } from "./intent";
import { resolveEntities } from "./entities";
import { buildPlan } from "./planner";
import { resumeIfStale, startWorkflow, type StoredIntent } from "./executor";
import type { Preference } from "../routing/router";

export const CreateWorkflowSchema = z.object({
  query: z.string().trim().min(3, "Describe what you need").max(2000),
  preference: z.enum(["balanced", "lowest_cost", "highest_quality", "fastest"]).default("balanced"),
  budgetUsd: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/, "Budget must be a USDC amount like 1 or 0.50")
    .default("1"),
  holdings: z.string().max(500).optional(),
  pinnedListingId: z.string().max(60).optional(),
});

/**
 * What runs started with an API key have used today (UTC), and the caps its owner set. Null when the key has no caps.
 * Finished runs count what they cost; the others count their maximum estimate.
 */
export async function keyAllowance(keyId: string): Promise<{ perRun: bigint | null; daily: bigint | null; usedToday: bigint } | null> {
  const db = await getDb();
  const [k] = await db.select({ perRun: apiKeys.maxPerRunAtomic, daily: apiKeys.dailyCapAtomic }).from(apiKeys).where(eq(apiKeys.id, keyId));
  if (!k || (k.perRun === null && k.daily === null)) return null;
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const rows = await db
    .select({ status: workflows.status, estimate: workflows.estimate, actual: workflows.actual })
    .from(workflows)
    .where(and(eq(workflows.apiKeyId, keyId), gte(workflows.approvedAt, dayStart)));
  let used = 0n;
  for (const r of rows) {
    if (r.status === "cancelled" || r.status === "rejected") continue;
    const actual = (r.actual as { totalAtomic?: string } | null)?.totalAtomic;
    const est = (r.estimate as { maxAtomic?: string } | null)?.maxAtomic;
    used += BigInt(["completed", "partial", "failed"].includes(r.status) && actual ? actual : (est ?? "0"));
  }
  return { perRun: k.perRun, daily: k.daily, usedToday: used };
}

export async function createWorkflow(user: { id: string; keyId?: string }, input: z.infer<typeof CreateWorkflowSchema>, origin: "workspace" | "marketplace" | "api" | "rerun" = "workspace") {
  const db = await getDb();
  const budgetAtomic = parseUsdc(input.budgetUsd);
  if (budgetAtomic > parseUsdc("100")) throw new HttpError(422, "Maximum budget per workflow is 100 USDC in this MVP");
  const id = newId("wf");
  await db.insert(workflows).values({ id, userId: user.id, query: input.query, preference: input.preference, budgetAtomic, origin, pinnedListingId: input.pinnedListingId ?? null, apiKeyId: user.keyId ?? null, status: "planning" });
  await audit(db, { actorType: "user", actorId: user.id, action: "workflow.create", targetType: "workflow", targetId: id, details: { preference: input.preference, budget: input.budgetUsd, origin } });

  const gw = getGateway();
  const gctx = { workflowId: id, userId: user.id };
  const records = await loadListings(db, { activeOnly: true });
  const served = new Set(records.flatMap((r) => r.capabilities));
  const { intent, planner, usage, fallbackReason } = await extractIntent(input.query, input.holdings, { served });
  const resolution = await resolveEntities(gw, intent, gctx);
  const policy = await getPolicy(db, user.id);
  const plan = buildPlan({
    intent,
    assets: resolution.assets,
    holdings: resolution.holdings,
    records,
    preference: input.preference as Preference,
    budgetAtomic,
    maxPerTaskAtomic: policy?.maxPerTaskAtomic ?? budgetAtomic,
    capabilityMatrix: gw.capabilityMatrix(),
    llmAvailable: llmAvailable(),
    pinnedListingId: input.pinnedListingId,
    orchestrationSpentAtomic: usage?.costAtomic ?? 0n,
  });
  for (const a of resolution.ambiguities) plan.warnings.push(a);
  if (resolution.unresolved.length) plan.warnings.push(`Not found on CoinMarketCap: ${resolution.unresolved.join(", ")}`);
  if (fallbackReason) plan.warnings.push(`LLM intent extraction failed; used the rule-based parser instead (${fallbackReason.slice(0, 120)}).`);
  const mainProvider = llmRoutes()[0]?.provider ?? null;
  plan.modelStatus = !llmAvailable()
    ? { mode: "rules", provider: null, model: null }
    : fallbackReason
      ? { mode: "rules_fallback", provider: mainProvider, model: null, reason: classifyModelFailure(fallbackReason) }
      : { mode: usage?.fallbackFrom?.length ? "fallback_model" : "model", provider: usage?.provider ?? mainProvider, model: usage?.model ?? null };

  const total = BigInt(plan.estimate.maxAtomic);
  const needsAssets = intent.kind !== "unsupported" && intent.kind !== "market_overview" && resolution.assets.length === 0 && intent.requiredCapabilities.some((c) => !c.startsWith("market.") && !c.startsWith("stablecoin.") && !c.startsWith("research."));

  let status: "rejected" | "awaiting_approval" | "approved" | "needs_input";
  let statusReason: string | null = null;
  if (!plan.feasible) {
    status = "rejected";
    statusReason = plan.rejectionReason;
  } else if (needsAssets || (intent.kind === "direct_quote" && resolution.assets.length === 0)) {
    status = "needs_input";
    statusReason = intent.missingInputs[0] ?? "Name the assets (e.g. BTC, ETH) or token contract address this request is about.";
  } else if (total === 0n) {
    status = "approved";
  } else {
    // A run started with an API key (for example from an AI app over MCP) stays inside the caps its owner set for that key.
    const caps = user.keyId ? await keyAllowance(user.keyId) : null;
    const withinKeyDaily = !caps || caps.daily === null || caps.usedToday + total <= caps.daily;
    const belowThreshold = !!policy && total <= policy.autoApproveBelowAtomic;
    const withinKeyRun = !!caps && caps.perRun !== null && total <= caps.perRun;
    if (policy && !policy.requireApprovalAlways && withinKeyDaily && total <= policy.maxPerWorkflowAtomic && (belowThreshold || withinKeyRun)) {
      status = "approved";
      statusReason = belowThreshold ? "Auto-approved: estimate is below your auto-approval threshold." : "Auto-approved within the spending cap you set for this API key.";
    } else {
      status = "awaiting_approval";
      statusReason =
        policy && total > policy.maxPerWorkflowAtomic
          ? "Estimate exceeds your per-workflow spending limit — explicit approval required."
          : !withinKeyDaily
            ? "This run would go past today's spending cap of the API key that asked for it — explicit approval required."
            : "Review the plan and approve the estimated cost.";
    }
  }

  const storedIntent: StoredIntent = { ...intent, resolution: { assets: resolution.assets, holdings: resolution.holdings, ambiguities: resolution.ambiguities, unresolved: resolution.unresolved } };
  await db.transaction(async (tx) => {
    await tx
      .update(workflows)
      .set({
        mode: plan.mode,
        planner,
        intent: toJsonSafe(storedIntent) as object,
        plan: toJsonSafe(plan) as object,
        estimate: { ...plan.estimate, orchestrationSpentAtomic: (usage?.costAtomic ?? 0n).toString() },
        status,
        statusReason,
        approvedAt: status === "approved" ? new Date() : null,
      })
      .where(eq(workflows.id, id));
    if (plan.steps.length) {
      await tx.insert(workflowSteps).values(
        plan.steps.map((s, i) => ({
          id: newId("st"),
          workflowId: id,
          key: s.key,
          position: i,
          kind: s.kind,
          title: s.title,
          listingId: s.listingId,
          versionId: s.versionId,
          capabilityIds: s.capabilityIds,
          dependsOn: s.dependsOn,
          params: s.params,
          selection: s.selection,
          estimatedCostAtomic: BigInt(s.estimatedCostAtomic),
          status: status === "rejected" ? ("skipped" as const) : ("pending" as const),
        })),
      );
    }
    await audit(tx, { actorType: "orchestrator", action: `workflow.${status}`, targetType: "workflow", targetId: id, details: { mode: plan.mode, total: plan.estimate.totalAtomic, reason: statusReason } });
  });
  if (status === "approved") startWorkflow(id);
  return id;
}

export async function approveWorkflow(user: { id: string }, id: string, acknowledgeOverLimit: boolean) {
  const db = await getDb();
  const [w] = await db.select().from(workflows).where(and(eq(workflows.id, id), eq(workflows.userId, user.id)));
  if (!w) throw new HttpError(404, "Workflow not found");
  if (w.status !== "awaiting_approval") throw new HttpError(409, `Workflow is ${w.status}`);
  const policy = await getPolicy(db, user.id);
  const est = (w.plan as { estimate: { totalAtomic: string; maxAtomic?: string } }).estimate;
  const total = BigInt(est.maxAtomic ?? est.totalAtomic);
  if (policy && total > policy.maxPerWorkflowAtomic && !acknowledgeOverLimit) throw new HttpError(409, "This plan exceeds your per-workflow limit. Confirm the override to continue.");
  if (total > w.budgetAtomic) throw new HttpError(409, "Plan exceeds the workflow budget and cannot be approved.");
  const moved = await db.update(workflows).set({ status: "approved", approvedAt: new Date(), statusReason: acknowledgeOverLimit ? "Approved with per-workflow limit override" : "Approved by user" }).where(and(eq(workflows.id, id), eq(workflows.status, "awaiting_approval"))).returning({ id: workflows.id });
  if (!moved.length) throw new HttpError(409, "Workflow state changed — reload");
  await audit(db, { actorType: "user", actorId: user.id, action: "workflow.approve", targetType: "workflow", targetId: id, details: { acknowledgeOverLimit } });
  startWorkflow(id);
}

export async function cancelWorkflow(user: { id: string }, id: string) {
  const db = await getDb();
  const moved = await db
    .update(workflows)
    .set({ status: "cancelled", finishedAt: new Date(), statusReason: "Cancelled by user before execution" })
    .where(and(eq(workflows.id, id), eq(workflows.userId, user.id), inArray(workflows.status, ["awaiting_approval", "needs_input"])))
    .returning({ id: workflows.id });
  if (!moved.length) throw new HttpError(409, "Only workflows awaiting approval can be cancelled");
  await db.update(workflowSteps).set({ status: "skipped" }).where(eq(workflowSteps.workflowId, id));
  await audit(db, { actorType: "user", actorId: user.id, action: "workflow.cancel", targetType: "workflow", targetId: id });
}

/** Full, user-safe execution trace: structured decisions and evidence, never secrets or model reasoning. */
export async function getWorkflowTrace(user: { id: string; role: string }, id: string) {
  const db = await getDb();
  const [w] = await db.select().from(workflows).where(eq(workflows.id, id));
  if (!w || (w.userId !== user.id && user.role !== "admin")) throw new HttpError(404, "Workflow not found");
  if (w.status === "running" || w.status === "approved") await resumeIfStale(id);
  const [steps, execs, calls, vals, intents, receipt] = await Promise.all([
    db.select().from(workflowSteps).where(eq(workflowSteps.workflowId, id)).orderBy(asc(workflowSteps.position)),
    db.select().from(executions).where(eq(executions.workflowId, id)).orderBy(asc(executions.startedAt)),
    db.select().from(toolCalls).where(eq(toolCalls.workflowId, id)).orderBy(asc(toolCalls.createdAt)),
    db.select().from(validationResults).where(eq(validationResults.workflowId, id)),
    db.select().from(paymentIntents).where(eq(paymentIntents.workflowId, id)).orderBy(asc(paymentIntents.createdAt)),
    db.select().from(paymentReceipts).where(eq(paymentReceipts.workflowId, id)),
  ]);
  const sets = intents.length ? await db.select().from(settlements).where(inArray(settlements.paymentIntentId, intents.map((i) => i.id))) : [];
  return toJsonSafe({
    workflow: w,
    steps,
    executions: execs.map((e) => ({ ...e, input: undefined })),
    toolCalls: calls.map((c) => ({ ...c, params: c.params })),
    validations: vals,
    payments: intents.map((i) => ({ ...i, requirements: i.requirements, settlement: sets.find((s) => s.paymentIntentId === i.id) ?? null })),
    receipt: receipt[0] ?? null,
  });
}

export async function listWorkflows(userId: string, limit = 50) {
  const db = await getDb();
  return db.select().from(workflows).where(eq(workflows.userId, userId)).orderBy(desc(workflows.createdAt)).limit(limit);
}
