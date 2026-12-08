import { userFromApiKeyToken } from "@/lib/auth/session";
import { mcpMethodNotAllowed, serveMcp } from "@/lib/mcp/http";

/**
 * Connector URL: https://<host>/api/mcp/<Sandora API key>
 *
 * For MCP clients that accept only a server URL with "No authentication", such as Claude and ChatGPT custom connectors.
 * The key in the path identifies the account, so treat the URL like a password; revoking the key disables it.
 * Spending rules are the same as everywhere else: no approval tool, runs above the auto-approval limit wait for the person.
 */

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await userFromApiKeyToken(decodeURIComponent(token)).catch(() => null);
  return serveMcp(req, user, "This connector URL is not valid or its API key was revoked. Create a new key on your Sandora dashboard under Connect your AI.");
}

export const GET = mcpMethodNotAllowed;
export const DELETE = mcpMethodNotAllowed;
