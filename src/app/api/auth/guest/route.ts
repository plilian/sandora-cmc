import { createGuestUser } from "@/lib/auth/users";
import { currentUser, getSession } from "@/lib/auth/session";
import { handle, HttpError, json, limit } from "@/lib/http";

/** "Try the demo": starts a session on a fresh guest account with simulated credit. */
export const POST = handle(async () => {
  const existing = await currentUser();
  if (existing && existing.via === "session") return json({ id: existing.id, guest: existing.guest, reused: true });
  await limit("guest", 3);
  await limit("guest-all", 60, "all");
  const r = await createGuestUser();
  if ("error" in r) throw new HttpError(403, r.error!);
  const session = await getSession();
  session.userId = r.id;
  session.issuedAt = Date.now();
  await session.save();
  return json({ id: r.id, guest: true }, { status: 201 });
});
