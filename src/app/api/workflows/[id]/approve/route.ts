import { z } from "zod";
import { handle, json, parseBody, requireUser } from "@/lib/http";
import { approveWorkflow } from "@/lib/orchestrator/workflows";

/**
 * Approving spending is for the person, in the web app. An API key (an AI app, a script) can never approve a run: within the
 * spending caps its owner set on the key, runs start on their own; above them they wait here.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  if (u.via !== "session")
    return json({ error: "Runs can only be approved by the account owner in the web app. Raise this key's spending caps on the dashboard to let it start more runs on its own." }, { status: 403 });
  const { id } = await ctx.params;
  const body = await parseBody(req, z.object({ acknowledgeOverLimit: z.boolean().default(false) }));
  await approveWorkflow(u, id, body.acknowledgeOverLimit);
  return json({ ok: true });
});
