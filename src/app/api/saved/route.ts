import { desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { savedWorkflows } from "@/lib/db/schema";
import { handle, json, requireUser } from "@/lib/http";

export const GET = handle(async () => {
  const u = await requireUser();
  const db = await getDb();
  return json({ saved: await db.select().from(savedWorkflows).where(eq(savedWorkflows.userId, u.id)).orderBy(desc(savedWorkflows.createdAt)) });
});
