import { handle, json, requireUser } from "@/lib/http";
import { studioCatalog } from "@/lib/studio/service";
import { CAPABILITIES, CATEGORIES } from "@/lib/registry/capabilities";
import { GATEWAY_TOOLS } from "@/lib/cmc/endpoints";
import { APPROVED_MCP_TOOLS } from "@/lib/cmc/mcp";
import { getMcp } from "@/lib/cmc";
import { PERMISSIONS } from "@/lib/agents/contract";

export const GET = handle(async () => {
  await requireUser();
  const mcp = getMcp();
  const discovered = mcp.enabled ? await mcp.discover() : [];
  return json({
    ...studioCatalog(),
    categories: CATEGORIES,
    capabilities: CAPABILITIES.map((c) => ({ id: c.id, name: c.name, description: c.description, category: c.category, factual: c.factual })),
    tools: GATEWAY_TOOLS,
    mcpTools: Object.entries(APPROVED_MCP_TOOLS).map(([name, t]) => ({ id: `mcp.${name}`, ...t, live: discovered.some((d) => d.name === name) })),
    mcpEnabled: mcp.enabled,
    permissions: PERMISSIONS,
  });
});
