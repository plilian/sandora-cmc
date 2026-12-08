import { handle, json } from "@/lib/http";
import { protocolJsonSchemas, PROTOCOL_VERSION } from "@/lib/agents/contract";

export const GET = handle(async () => json({ protocol: PROTOCOL_VERSION, ...protocolJsonSchemas() }));
