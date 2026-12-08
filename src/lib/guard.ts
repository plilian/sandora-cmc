import "server-only";
import { redirect } from "next/navigation";
import { currentUser } from "./auth/session";

export async function pageUser(next: string) {
  const u = await currentUser();
  if (!u) redirect(`/signin?next=${encodeURIComponent(next)}`);
  return u;
}
