import { handle, json, requireUser } from "@/lib/http";
import { getWorkflowTrace } from "@/lib/orchestrator/workflows";

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  const { id } = await ctx.params;
  return json(await getWorkflowTrace(u, id));
});
