import { handle, json } from "@/lib/http";
import { config } from "@/lib/config";
import { llmLabel } from "@/lib/llm/adapter";

export const GET = handle(async () => {
  const cfg = config();
  return json({
    cmcMode: cfg.cmc.mode,
    fixtures: cfg.cmc.mode === "fixtures",
    mcpEnabled: cfg.cmc.mcp.enabled && !!cfg.cmc.mcp.apiKey,
    cmcX402Enabled: cfg.cmc.x402.enabled,
    orchestrator: llmLabel(),
    paymentMode: cfg.payments.mode,
    platformFeeBps: cfg.payments.platformFeeBps,
    attribution: "Market data provided by CoinMarketCap. Sandora is not affiliated with or endorsed by CoinMarketCap.",
  });
});
