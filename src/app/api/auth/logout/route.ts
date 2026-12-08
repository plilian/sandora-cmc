import { getSession } from "@/lib/auth/session";
import { handle, json } from "@/lib/http";

export const POST = handle(async () => {
  const session = await getSession();
  session.destroy();
  return json({ ok: true });
});
