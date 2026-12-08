import { eq } from "drizzle-orm";
import { z } from "zod";
import { handle, json, parseBody, requireUser } from "@/lib/http";
import { walletOverview } from "@/lib/accounts";
import { getDb } from "@/lib/db/client";
import { spendingPolicies } from "@/lib/db/schema";
import { parseUsdc } from "@/lib/money";
import { audit } from "@/lib/audit";

const usd = z.string().regex(/^\d+(\.\d{1,6})?$/);
const PolicySchema = z.object({ maxPerTaskUsd: usd, maxPerWorkflowUsd: usd, dailyLimitUsd: usd, autoApproveBelowUsd: usd, requireApprovalAlways: z.boolean() });

export const GET = handle(async () => {
  const u = await requireUser();
  return json(await walletOverview(u.id));
});

export const PUT = handle(async (req: Request) => {
  const u = await requireUser();
  const b = await parseBody(req, PolicySchema);
  const values = { maxPerTaskAtomic: parseUsdc(b.maxPerTaskUsd), maxPerWorkflowAtomic: parseUsdc(b.maxPerWorkflowUsd), dailyLimitAtomic: parseUsdc(b.dailyLimitUsd), autoApproveBelowAtomic: parseUsdc(b.autoApproveBelowUsd), requireApprovalAlways: b.requireApprovalAlways, updatedAt: new Date() };
  if (values.maxPerTaskAtomic > values.maxPerWorkflowAtomic) return json({ error: "Per-task limit cannot exceed the per-workflow limit" }, { status: 422 });
  if (values.autoApproveBelowAtomic > values.maxPerWorkflowAtomic) return json({ error: "Auto-approval threshold cannot exceed the per-workflow limit" }, { status: 422 });
  const db = await getDb();
  await db.update(spendingPolicies).set(values).where(eq(spendingPolicies.userId, u.id));
  await audit(db, { actorType: "user", actorId: u.id, action: "policy.update", targetType: "user", targetId: u.id, details: b });
  return json({ ok: true });
});
