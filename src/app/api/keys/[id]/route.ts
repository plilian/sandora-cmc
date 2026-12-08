import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { handle, json, parseBody, requireUser } from "@/lib/http";
import { getDb } from "@/lib/db/client";
import { apiKeys } from "@/lib/db/schema";
import { audit } from "@/lib/audit";
import { parseUsdc } from "@/lib/money";
import { CapSchema } from "@/lib/key-caps";

/** Change a key's spending caps. Only the signed-in owner can do this: a key can never raise its own caps. */
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  if (u.via !== "session") return json({ error: "Spending caps can only be changed from a signed-in session" }, { status: 403 });
  const { id } = await params;
  const b = await parseBody(req, z.object({ maxPerRunUsd: CapSchema, dailyCapUsd: CapSchema }));
  const maxPerRunAtomic = b.maxPerRunUsd ? parseUsdc(b.maxPerRunUsd) : null;
  const dailyCapAtomic = b.dailyCapUsd ? parseUsdc(b.dailyCapUsd) : null;
  if (maxPerRunAtomic !== null && maxPerRunAtomic > parseUsdc("100")) return json({ error: "A per-run cap can be at most 100 USDC" }, { status: 422 });
  if (dailyCapAtomic !== null && dailyCapAtomic > parseUsdc("1000")) return json({ error: "A daily cap can be at most 1000 USDC" }, { status: 422 });
  const db = await getDb();
  const r = await db.update(apiKeys).set({ maxPerRunAtomic, dailyCapAtomic }).where(and(eq(apiKeys.id, id), eq(apiKeys.userId, u.id), isNull(apiKeys.revokedAt))).returning({ id: apiKeys.id });
  if (!r.length) return json({ error: "Key not found" }, { status: 404 });
  await audit(db, { actorType: "user", actorId: u.id, action: "api_key.caps", targetType: "api_key", targetId: id, details: { maxPerRun: b.maxPerRunUsd || null, daily: b.dailyCapUsd || null } });
  return json({ ok: true });
});

export const DELETE = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  if (u.via !== "session") return json({ error: "API keys can only be revoked from a signed-in session" }, { status: 403 });
  const { id } = await params;
  const db = await getDb();
  const r = await db.update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.id, id), eq(apiKeys.userId, u.id))).returning({ id: apiKeys.id });
  if (!r.length) return json({ error: "Key not found" }, { status: 404 });
  return json({ ok: true });
});
