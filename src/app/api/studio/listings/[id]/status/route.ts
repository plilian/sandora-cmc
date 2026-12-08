import { z } from "zod";
import { handle, json, parseBody, requireUser } from "@/lib/http";
import { setListingStatus } from "@/lib/studio/service";

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  const body = await parseBody(req, z.object({ action: z.enum(["pause", "resume", "remove"]) }));
  await setListingStatus(u, (await ctx.params).id, body.action);
  return json({ ok: true });
});
