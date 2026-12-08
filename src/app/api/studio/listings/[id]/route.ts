import { handle, json, limit, parseBody, requireUser } from "@/lib/http";
import { deleteListing, DraftSchema, studioState, updateDraft } from "@/lib/studio/service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const u = await requireUser();
  return json(await studioState(u, (await ctx.params).id));
});

export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const u = await requireUser();
  await limit("studio", 30, u.id);
  const body = await parseBody(req, DraftSchema);
  return json(await updateDraft(u, (await ctx.params).id, body));
});

/** Deletes a never-published agent, or takes a published one off the marketplace (its past runs keep their record). */
export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const u = await requireUser();
  if (u.via !== "session") return json({ error: "Agents can only be deleted from a signed-in session" }, { status: 403 });
  await limit("studio", 30, u.id);
  return json(await deleteListing(u, (await ctx.params).id));
});
