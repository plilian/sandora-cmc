import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3200);
/** Second app instance whose AI model (Gemini) always answers "rate limited", for the rule-based fallback popup test. */
export const LLM_FALLBACK_PORT = Number(process.env.E2E_LLM_PORT ?? 3201);
const MOCK_GEMINI_PORT = Number(process.env.MOCK_GEMINI_PORT ?? 3299);
/** Third app instance whose CMC fixtures answer with live-like latency, so runs are still executing after approval. */
export const SLOW_CMC_PORT = Number(process.env.E2E_SLOW_PORT ?? 3202);

// Cross-platform (Windows cmd has no rm): delete an e2e database with Node, then start the production server.
const startApp = (dir: string, port: number) => `node -e "require('fs').rmSync('${dir}',{recursive:true,force:true})" && npx next start -p ${port}`;

const baseEnv = {
  SESSION_SECRET: "e2e-session-secret-0123456789-abcdefghijklmnop",
  ADMIN_EMAILS: "e2e-admin@example.com",
  CMC_ACCESS_MODE: "fixtures",
  PAYMENT_MODE: "simulated",
};

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.PLAYWRIGHT_CHANNEL ?? undefined,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: startApp("./.data/e2e", PORT),
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { ...baseEnv, PGLITE_DATA_DIR: "./.data/e2e", APP_URL: `http://localhost:${PORT}`, LLM_PROVIDER: "none" },
    },
    {
      command: "node tests/e2e/support/mock-gemini.mjs",
      url: `http://localhost:${MOCK_GEMINI_PORT}`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { MOCK_GEMINI_PORT: String(MOCK_GEMINI_PORT) },
    },
    {
      command: startApp("./.data/e2e-llm", LLM_FALLBACK_PORT),
      url: `http://localhost:${LLM_FALLBACK_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        ...baseEnv,
        PGLITE_DATA_DIR: "./.data/e2e-llm",
        APP_URL: `http://localhost:${LLM_FALLBACK_PORT}`,
        LLM_PROVIDER: "gemini",
        GEMINI_API_KEY: "e2e-placeholder",
        GEMINI_BASE_URL: `http://localhost:${MOCK_GEMINI_PORT}/v1beta`,
      },
    },
    {
      command: startApp("./.data/e2e-slow", SLOW_CMC_PORT),
      url: `http://localhost:${SLOW_CMC_PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: { ...baseEnv, PGLITE_DATA_DIR: "./.data/e2e-slow", APP_URL: `http://localhost:${SLOW_CMC_PORT}`, LLM_PROVIDER: "none", CMC_FIXTURE_LATENCY_MS: "400" },
    },
  ],
});
