import { handle, json, requireAdmin } from "@/lib/http";
import { adminOverview } from "@/lib/admin";

export const GET = handle(async () => {
  await requireAdmin();
  return json(await adminOverview());
});
