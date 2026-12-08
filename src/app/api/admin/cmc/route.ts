import { handle, json, requireAdmin } from "@/lib/http";
import { getGateway, getMcp } from "@/lib/cmc";

/** Probes the configured key (plan + usage) and re-runs MCP tool discovery. */
export const POST = handle(async () => {
  const admin = await requireAdmin();
  const gw = getGateway();
  const key = gw.mode === "pro" ? await gw.keyInfo({ userId: admin.id }) : null;
  const tools = await getMcp().discover(true);
  return json({ mode: gw.mode, keyInfo: key ? (key.ok ? key.data : { error: key.error }) : null, mcpTools: tools, capabilityMatrix: gw.capabilityMatrix() });
});
