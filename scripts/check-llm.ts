/**
 * One-minute check that the configured language model works with Sandora (structured JSON output).
 *
 *   npm run llm:check
 *
 * Reads GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY and LLM_* settings from .env.local. Tests every model in the
 * router's chain on its own (one small call each), then one intent extraction through the router. Never prints the key.
 */
import "./load-env";

async function main() {
  process.env.SANDORA_SKIP_BOOT_TASKS = "true";
  const { config } = await import("../src/lib/config");
  const cfg = config().llm;
  if (cfg.provider === "none") {
    console.log("No language model is configured. Add GEMINI_API_KEY (free from Google AI Studio) to .env.local, then run this again.");
    process.exit(1);
  }
  const { z } = await import("zod");
  const { structuredCompletion, llmRoutes, usageLabel } = await import("../src/lib/llm/adapter");
  const routes = llmRoutes();
  console.log(`Model router (tried in this order), call cap ${cfg.rateLimitPerMinute || "none"}/min per model:`);
  routes.forEach((r, i) => console.log(`  ${i + 1}. ${r.provider}:${r.model}`));
  console.log("");

  // 1. Each model on its own, so you can see which ones your key can use.
  let working = 0;
  for (const route of routes) {
    try {
      const ping = await structuredCompletion({
        system: "Answer with the requested JSON only.",
        messages: [{ role: "user", content: "Return ok=true and the word 'ready'." }],
        schema: z.object({ ok: z.boolean(), word: z.string().max(20) }),
        schemaName: "ping",
        maxOutputTokens: 100,
        routes: [route],
      });
      working++;
      console.log(`  OK    ${route.provider}:${route.model} (${ping.usage.latencyMs} ms)`);
    } catch (e) {
      const label = `${route.provider}:${route.model}`;
      console.log(`  FAIL  ${label}: ${(e as Error).message.replace(/^No model answered \(|\)$/g, "").replace(`${label}: `, "")}`);
    }
  }
  console.log("");
  if (!working) {
    console.log("No model in the chain answered. Sandora will use its rule-based path. Check the key, or set LLM_MODEL / LLM_FALLBACK_MODELS to models your key can use (Google AI Studio lists them).");
    process.exit(1);
  }

  // 2. A real intent extraction through the router.
  const { extractIntent } = await import("../src/lib/orchestrator/intent");
  const r = await extractIntent("Compare the funding rates of BTC and ETH perpetuals and tell me how leveraged the market looks");
  if (r.fallbackReason) {
    console.log(`Intent extraction through the router: FAILED, Sandora would fall back to rules. Reason: ${r.fallbackReason}`);
    process.exit(1);
  }
  console.log(`Intent extraction through the router: OK with ${r.usage ? usageLabel(r.usage) : "?"} (${r.usage?.latencyMs} ms)`);
  console.log(`  kind=${r.intent.kind}, capabilities=${r.intent.requiredCapabilities.join(", ")}, assets=${r.intent.assets.map((a) => a.symbol).join(", ")}`);
  console.log(`\n${working} of ${routes.length} models work with your key. Sandora uses the first available one and moves down the list when a model is rate-limited or fails.`);
}

main().catch((e) => {
  const err = e as Error & { cause?: { message?: string } };
  const cause = err.cause?.message ? ` (${err.cause.message})` : "";
  console.error(`Check failed: ${err.message}${cause}`);
  if (/fetch failed/i.test(err.message)) console.error("The model provider could not be reached. Check your internet connection or proxy.");
  if (/HTTP 400|API key not valid|HTTP 403/i.test(err.message)) console.error("Check that the API key in .env.local is correct and that the model name is available to your key.");
  if (/HTTP 429/i.test(err.message)) console.error("The free-tier limit was reached. Wait a minute (or until the daily quota resets) and try again.");
  process.exit(1);
});
