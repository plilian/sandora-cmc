import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { savedWorkflows } from "@/lib/db/schema";
import { handle, json, requireUser } from "@/lib/http";

export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  const db = await getDb();
  await db.delete(savedWorkflows).where(and(eq(savedWorkflows.id, id), eq(savedWorkflows.userId, u.id)));
  return json({ ok: true });
});
