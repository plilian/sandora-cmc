import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { savedWorkflows, workflows } from "@/lib/db/schema";
import { handle, HttpError, json, parseBody, requireUser } from "@/lib/http";
import { newId } from "@/lib/ids";

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  const body = await parseBody(req, z.object({ name: z.string().trim().min(1).max(80) }));
  const db = await getDb();
  const [w] = await db.select().from(workflows).where(and(eq(workflows.id, id), eq(workflows.userId, u.id)));
  if (!w) throw new HttpError(404, "Workflow not found");
  const sid = newId("sv");
  await db.insert(savedWorkflows).values({ id: sid, userId: u.id, name: body.name, query: w.query, preference: w.preference, budgetAtomic: w.budgetAtomic, sourceWorkflowId: w.id });
  return json({ id: sid }, { status: 201 });
});
