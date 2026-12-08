import { eq } from "drizzle-orm";
import { z } from "zod";
import { verifyMessage } from "viem";
import { handle, HttpError, json, parseBody, requireUser } from "@/lib/http";
import { getDb } from "@/lib/db/client";
import { wallets } from "@/lib/db/schema";
import { audit } from "@/lib/audit";

const Body = z.object({ address: z.string().regex(/^0x[0-9a-fA-F]{40}$/), message: z.string().max(300), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) });

/** Links an EVM address only after verifying a signature over a user- and time-bound message. */
export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  const b = await parseBody(req, Body);
  const m = b.message.match(/^Sandora wallet link\nUser: (\S+)\nIssued: (\S+)$/);
  if (!m || m[1] !== u.id) throw new HttpError(422, "Message is not bound to this account");
  if (Math.abs(Date.now() - Date.parse(m[2])) > 10 * 60_000) throw new HttpError(422, "Message expired — try again");
  const ok = await verifyMessage({ address: b.address as `0x${string}`, message: b.message, signature: b.signature as `0x${string}` }).catch(() => false);
  if (!ok) throw new HttpError(422, "Signature does not match the address");
  const db = await getDb();
  await db.update(wallets).set({ connectedAddress: b.address.toLowerCase(), updatedAt: new Date() }).where(eq(wallets.userId, u.id));
  await audit(db, { actorType: "user", actorId: u.id, action: "wallet.link", targetType: "user", targetId: u.id, details: { address: b.address } });
  return json({ ok: true });
});

export const DELETE = handle(async () => {
  const u = await requireUser();
  const db = await getDb();
  await db.update(wallets).set({ connectedAddress: null, updatedAt: new Date() }).where(eq(wallets.userId, u.id));
  return json({ ok: true });
});
