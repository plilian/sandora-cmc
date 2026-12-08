import "server-only";
import type { DbOrTx } from "./db/client";
import { auditLogs } from "./db/schema";
import { newId } from "./ids";
import { toJsonSafe } from "./json-safe";

export type ActorType = "user" | "admin" | "system" | "orchestrator" | "agent";

export async function audit(
  db: DbOrTx,
  entry: { actorType: ActorType; actorId?: string | null; action: string; targetType?: string; targetId?: string; details?: unknown },
) {
  await db.insert(auditLogs).values({
    id: newId("aud"),
    actorType: entry.actorType,
    actorId: entry.actorId ?? null,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    details: entry.details === undefined ? null : toJsonSafe(entry.details),
  });
}
