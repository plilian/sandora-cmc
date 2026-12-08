import { handle, json, limit, requireUser } from "@/lib/http";
import { healthCheck } from "@/lib/studio/service";

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  await limit("health", 20, u.id);
  return json(await healthCheck(u, (await ctx.params).id));
});
