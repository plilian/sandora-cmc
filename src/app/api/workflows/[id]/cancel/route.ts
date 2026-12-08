import { handle, json, requireUser } from "@/lib/http";
import { cancelWorkflow } from "@/lib/orchestrator/workflows";

export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  await cancelWorkflow(u, id);
  return json({ ok: true });
});
