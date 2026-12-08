import { handle, json, limit, parseBody, requireUser } from "@/lib/http";
import { createDraft, DraftSchema } from "@/lib/studio/service";

export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  await limit("studio", 30, u.id);
  const body = await parseBody(req, DraftSchema);
  return json(await createDraft(u, body), { status: 201 });
});
