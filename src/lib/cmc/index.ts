import "server-only";
import { getDb } from "../db/client";
import { toolCalls } from "../db/schema";
import { CmcGateway, type ToolCallRecord } from "./gateway";
import { CmcMcpClient } from "./mcp";

const g = globalThis as unknown as { __sandoraGateway?: CmcGateway; __sandoraMcp?: CmcMcpClient };

async function persistToolCall(rec: ToolCallRecord) {
  const db = await getDb();
  await db.insert(toolCalls).values({
    id: rec.id,
    workflowId: rec.workflowId,
    executionId: rec.executionId,
    userId: rec.userId,
    provider: rec.provider,
    endpoint: rec.endpoint,
    params: { ...rec.params, requestId: rec.requestId },
    ok: rec.ok,
    statusCode: rec.statusCode,
    errorCode: rec.errorCode,
    error: rec.error,
    cacheHit: rec.cacheHit,
    deduped: rec.deduped,
    latencyMs: rec.latencyMs,
    creditCount: rec.creditCount,
    costAtomic: rec.costAtomic,
    sourceTimestamp: rec.sourceTimestamp ? new Date(rec.sourceTimestamp) : null,
  });
}

export function getGateway(): CmcGateway {
  if (!g.__sandoraGateway) {
    const gw = new CmcGateway();
    gw.setToolCallSink(persistToolCall);
    g.__sandoraGateway = gw;
  }
  return g.__sandoraGateway;
}

export function getMcp(): CmcMcpClient {
  if (!g.__sandoraMcp) {
    const c = new CmcMcpClient();
    c.setToolCallSink(persistToolCall);
    g.__sandoraMcp = c;
  }
  return g.__sandoraMcp;
}

/** Tests only. */
export function resetGatewayForTests(gw?: CmcGateway) {
  g.__sandoraGateway = gw;
  if (gw) gw.setToolCallSink(persistToolCall);
}
