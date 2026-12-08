import { currentUser } from "@/lib/auth/session";
import { handle, HttpError, json } from "@/lib/http";
import { listingDetail } from "@/lib/registry/public";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const d = await listingDetail(id, await currentUser());
  if (!d) throw new HttpError(404, "Listing not found");
  return json(d);
});
