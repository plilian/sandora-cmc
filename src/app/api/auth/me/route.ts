import { currentUser } from "@/lib/auth/session";
import { handle, json } from "@/lib/http";

export const GET = handle(async () => {
  const u = await currentUser();
  return json({ user: u });
});
