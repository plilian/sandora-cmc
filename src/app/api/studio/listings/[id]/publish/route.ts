import { handle, json, requireUser } from "@/lib/http";
import { publishDraft } from "@/lib/studio/service";

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  return json(await publishDraft(u, (await ctx.params).id));
});
