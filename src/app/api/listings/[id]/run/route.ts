import { z } from "zod";
import { handle, json, limit, parseBody, requireUser } from "@/lib/http";
import { createWorkflow } from "@/lib/orchestrator/workflows";

const Body = z.object({
  query: z.string().trim().min(3).max(2000),
  budgetUsd: z.string().regex(/^\d+(\.\d{1,6})?$/).default("1"),
  holdings: z.string().max(500).optional(),
});

/** Direct execution of a single listing — still planned, priced, approved, validated and receipted. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const u = await requireUser();
  await limit("workflow", 20, u.id);
  const { id } = await ctx.params;
  const body = await parseBody(req, Body);
  const wid = await createWorkflow(u, { ...body, preference: "balanced", pinnedListingId: id }, "marketplace");
  return json({ id: wid }, { status: 201 });
});
