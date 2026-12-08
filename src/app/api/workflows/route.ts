import { handle, json, limit, parseBody, requireUser } from "@/lib/http";
import { CreateWorkflowSchema, createWorkflow, listWorkflows } from "@/lib/orchestrator/workflows";

export const GET = handle(async () => {
  const u = await requireUser();
  const rows = await listWorkflows(u.id, 100);
  return json({ workflows: rows.map((w) => ({ id: w.id, query: w.query, status: w.status, mode: w.mode, createdAt: w.createdAt, finishedAt: w.finishedAt, budgetAtomic: w.budgetAtomic, estimate: w.estimate, actual: w.actual, dataSource: w.dataSource, origin: w.origin })) });
});

export const POST = handle(async (req: Request) => {
  const u = await requireUser();
  await limit("workflow", 20, u.id);
  const body = await parseBody(req, CreateWorkflowSchema);
  const id = await createWorkflow(u, body, u.via === "api_key" ? "api" : body.pinnedListingId ? "marketplace" : "workspace");
  return json({ id }, { status: 201 });
});
