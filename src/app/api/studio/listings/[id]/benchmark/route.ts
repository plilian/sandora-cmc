import { handle, json, limit, requireUser } from "@/lib/http";
import { benchmarkDraft } from "@/lib/studio/service";

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  await limit("studio-bench", 6, u.id);
  return json(await benchmarkDraft(u, (await ctx.params).id));
});
