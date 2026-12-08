import { createUser, SignupSchema } from "@/lib/auth/users";
import { getSession } from "@/lib/auth/session";
import { handle, HttpError, json, limit, parseBody } from "@/lib/http";

export const POST = handle(async (req: Request) => {
  await limit("signup", 10);
  const body = await parseBody(req, SignupSchema);
  const r = await createUser(body);
  if ("error" in r) throw new HttpError(409, r.error!);
  const session = await getSession();
  session.userId = r.id;
  session.issuedAt = Date.now();
  await session.save();
  return json({ id: r.id, role: r.role }, { status: 201 });
});
