import "server-only";
import type { CurrentUser } from "../auth/session";
import { rateLimit } from "../security/ratelimit";
import { handleMcpRequest } from "./server";

/** Shared HTTP handling for both MCP endpoints (header-authenticated and connector URL). */

export function rpcError(status: number, code: number, message: string, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

export async function serveMcp(req: Request, user: CurrentUser | null, unauthenticatedMessage: string): Promise<Response> {
  if (!user || user.via !== "api_key") return rpcError(401, -32001, unauthenticatedMessage);
  if (!rateLimit(`mcp:${user.id}`, 60)) return rpcError(429, -32002, "Too many requests. Slow down and retry shortly.", { "retry-after": "10" });
  try {
    return await handleMcpRequest(req, user);
  } catch (err) {
    console.error("[sandora] MCP request failed:", (err as Error).message);
    return rpcError(500, -32603, "Internal error");
  }
}

export const mcpMethodNotAllowed = () => rpcError(405, -32000, "This MCP server is stateless: send JSON-RPC requests with POST.", { allow: "POST" });
