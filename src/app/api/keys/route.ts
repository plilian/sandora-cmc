import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { handle, json, limit, parseBody, requireUser } from "@/lib/http";
import { getDb } from "@/lib/db/client";
import { apiKeys } from "@/lib/db/schema";
import { createApiKey } from "@/lib/auth/users";
import { keyAllowance } from "@/lib/orchestrator/workflows";
import { parseUsdc } from "@/lib/money";
import { CapSchema } from "@/lib/key-caps";

export const GET = handle(async () => {
  const u = await requireUser();
  const db = await getDb();
  const rows = await db
    .select({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, createdAt: apiKeys.createdAt, lastUsedAt: apiKeys.lastUsedAt, revokedAt: apiKeys.revokedAt, maxPerRunAtomic: apiKeys.maxPerRunAtomic, dailyCapAtomic: apiKeys.dailyCapAtomic })
    .from(apiKeys)
    .where(eq(apiKeys.userId, u.id))
    .orderBy(desc(apiKeys.createdAt));
  const keys = await Promise.all(
    rows.map(async (r) => ({
      ...r,
      maxPerRunAtomic: r.maxPerRunAtomic?.toString() ?? null,
      dailyCapAtomic: r.dailyCapAtomic?.toString() ?? null,
      usedTodayAtomic: r.revokedAt ? "0" : ((await keyAllowance(r.id))?.usedToday ?? 0n).toString(),
    })),
  );
  return json({ keys });
});

export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  if (u.via !== "session") return json({ error: "API keys can only be created from a signed-in session" }, { status: 403 });
  await limit("keys", 10, u.id);
  const b = await parseBody(req, z.object({ name: z.string().trim().min(1).max(60), maxPerRunUsd: CapSchema, dailyCapUsd: CapSchema }));
  const caps = { maxPerRunAtomic: b.maxPerRunUsd ? parseUsdc(b.maxPerRunUsd) : null, dailyCapAtomic: b.dailyCapUsd ? parseUsdc(b.dailyCapUsd) : null };
  if (caps.maxPerRunAtomic !== null && caps.maxPerRunAtomic > parseUsdc("100")) return json({ error: "A per-run cap can be at most 100 USDC" }, { status: 422 });
  if (caps.dailyCapAtomic !== null && caps.dailyCapAtomic > parseUsdc("1000")) return json({ error: "A daily cap can be at most 1000 USDC" }, { status: 422 });
  return json(await createApiKey(u.id, b.name, caps), { status: 201 });
});
