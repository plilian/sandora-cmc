import { LoginSchema, verifyLogin } from "@/lib/auth/users";
import { getSession } from "@/lib/auth/session";
import { handle, HttpError, json, limit, parseBody } from "@/lib/http";
import { getDb } from "@/lib/db/client";
import { audit } from "@/lib/audit";

export const POST = handle(async (req: Request) => {
  await limit("login", 10);
  const body = await parseBody(req, LoginSchema);
  const u = await verifyLogin(body);
  if (!u) throw new HttpError(401, "Invalid email or password");
  const session = await getSession();
  session.userId = u.id;
  session.issuedAt = Date.now();
  await session.save();
  await audit(await getDb(), { actorType: "user", actorId: u.id, action: "user.login" });
  return json({ id: u.id, role: u.role });
});
