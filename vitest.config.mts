import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/support/server-only.ts"),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    pool: "forks",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: "test",
      PGLITE_DATA_DIR: "memory://",
      SANDORA_SKIP_BOOT_TASKS: "true",
      CMC_ACCESS_MODE: "fixtures",
      LLM_PROVIDER: "none",
      PAYMENT_MODE: "simulated",
      CMC_RATE_LIMIT_PER_MINUTE: "0",
    },
  },
});
