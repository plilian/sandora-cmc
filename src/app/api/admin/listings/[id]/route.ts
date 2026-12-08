import { eq } from "drizzle-orm";
import { z } from "zod";
import { handle, HttpError, json, parseBody, requireAdmin } from "@/lib/http";
import { getDb } from "@/lib/db/client";
import { listings } from "@/lib/db/schema";
import { audit } from "@/lib/audit";

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const admin = await requireAdmin();
  const { id } = await ctx.params;
  const b = await parseBody(req, z.object({ action: z.enum(["suspend", "reinstate", "pause"]), reason: z.string().trim().min(3).max(300) }));
  const db = await getDb();
  const [l] = await db.select().from(listings).where(eq(listings.id, id));
  if (!l) throw new HttpError(404, "Listing not found");
  if (b.action === "reinstate" && !l.currentVersionId) throw new HttpError(409, "Listing has no published version");
  const status = b.action === "suspend" ? "suspended" : b.action === "pause" ? "paused" : "approved";
  await db.update(listings).set({ status, statusReason: b.reason, updatedAt: new Date() }).where(eq(listings.id, id));
  await audit(db, { actorType: "admin", actorId: admin.id, action: `listing.${b.action}`, targetType: "listing", targetId: id, details: { reason: b.reason } });
  return json({ ok: true });
});
