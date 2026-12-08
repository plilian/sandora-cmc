import { handle, json, requireUser } from "@/lib/http";
import { creatorDashboard } from "@/lib/accounts";

export const GET = handle(async () => {
  const u = await requireUser();
  return json(await creatorDashboard(u.id));
});
