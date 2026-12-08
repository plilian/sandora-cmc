import { handle, json, limit, parseBody, requireUser } from "@/lib/http";
import { testDraft, TestSchema } from "@/lib/studio/service";

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  await limit("studio-test", 15, u.id);
  const body = await parseBody(req, TestSchema);
  return json(await testDraft(u, (await ctx.params).id, body));
});
