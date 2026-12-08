import { currentUser } from "@/lib/auth/session";
import { mcpMethodNotAllowed, serveMcp } from "@/lib/mcp/http";

/**
 * Sandora MCP server endpoint (Streamable HTTP, stateless) for clients that can send a header
 * (Claude Code, Codex CLI, Cursor, custom agents):
 *   Authorization: Bearer sd_…
 * Cookies are ignored here, so a browser session can never be used by another site to call these tools.
 * Apps that only take a URL (Claude and ChatGPT custom connectors) use /api/mcp/<key> instead.
 */

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await currentUser().catch(() => null);
  return serveMcp(
    req,
    user,
    "Authentication required: send a Sandora API key as 'Authorization: Bearer sd_…' (create one on your Sandora dashboard under Connect your AI), or use your connector URL.",
  );
}

export const GET = mcpMethodNotAllowed;
export const DELETE = mcpMethodNotAllowed;
