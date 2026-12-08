import { eq } from "drizzle-orm";
import { z } from "zod";
import { handle, HttpError, json, parseBody, requireAdmin } from "@/lib/http";
import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { audit } from "@/lib/audit";

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  if (id === admin.id) throw new HttpError(409, "You cannot change your own account here");
  const b = await parseBody(req, z.object({ action: z.enum(["suspend", "activate"]) }));
  const db = await getDb();
  await db.update(users).set({ status: b.action === "suspend" ? "suspended" : "active" }).where(eq(users.id, id));
  await audit(db, { actorType: "admin", actorId: admin.id, action: `user.${b.action}`, targetType: "user", targetId: id });
  return json({ ok: true });
});
