import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { savedWorkflows } from "@/lib/db/schema";
import { handle, HttpError, json, limit, requireUser } from "@/lib/http";
import { createWorkflow } from "@/lib/orchestrator/workflows";
import { formatUsdc } from "@/lib/money";

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  await limit("workflow", 20, u.id);
  const { id } = await ctx.params;
  const db = await getDb();
  const [s] = await db.select().from(savedWorkflows).where(and(eq(savedWorkflows.id, id), eq(savedWorkflows.userId, u.id)));
  if (!s) throw new HttpError(404, "Saved workflow not found");
  const wid = await createWorkflow(u, { query: s.query, preference: s.preference as "balanced", budgetUsd: formatUsdc(s.budgetAtomic, 0).replace(/,/g, "") }, "rerun");
  return json({ id: wid }, { status: 201 });
});
