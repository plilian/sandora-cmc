import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { workflows } from "@/lib/db/schema";
import { createUser } from "@/lib/auth/users";

let n = 0;
export async function makeUser(name = "Test User") {
  n++;
  const email = `user${Date.now()}${n}@example.com`;
  const r = await createUser({ email, name, password: "correct-horse-battery" });
  if ("error" in r) throw new Error(r.error);
  return { id: r.id, role: r.role as string, email };
}

const TERMINAL = ["completed", "partial", "failed", "rejected", "cancelled", "awaiting_approval", "needs_input"];

export async function waitForWorkflow(id: string, statuses = TERMINAL, timeoutMs = 30_000) {
  const db = await getDb();
  const started = Date.now();
  for (;;) {
    const [w] = await db.select().from(workflows).where(eq(workflows.id, id));
    if (w && statuses.includes(w.status)) return w;
    if (Date.now() - started > timeoutMs) throw new Error(`Workflow ${id} stuck in ${w?.status}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
