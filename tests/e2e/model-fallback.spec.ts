import { expect, test } from "@playwright/test";
import { LLM_FALLBACK_PORT } from "../../playwright.config";

/**
 * When every AI model is unavailable (here: a mock Gemini that always answers 429), the run still completes in rule-based
 * mode and the user sees a popup explaining why, with the alternatives: continue, use Claude or ChatGPT over MCP, or retry.
 */

test.use({ baseURL: `http://localhost:${LLM_FALLBACK_PORT}` });

test("explains a rule-based fallback with a popup and offers Claude, ChatGPT and retry", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("What do you want to know?").fill("What is the current Bitcoin price and 24-hour volume?");
  await page.getByRole("button", { name: /Get analysis/ }).click();
  await page.waitForURL(/\/runs\//);

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "The AI model isn't available right now" })).toBeVisible();
  await expect(dialog.getByText(/free Gemini key has reached its usage limit/)).toBeVisible();
  await expect(dialog.getByText("Continue with the rule-based results")).toBeVisible();
  await expect(dialog.getByRole("link", { name: /How to connect Claude/ })).toHaveAttribute("href", "/docs#mcp-apps");
  await expect(dialog.getByRole("link", { name: /How to connect ChatGPT/ })).toHaveAttribute("href", "/docs#mcp-apps");
  await expect(dialog.getByRole("button", { name: /Try again now/ })).toBeVisible();

  // The run itself completed in rule-based mode.
  await expect(page.getByText("Orchestrator: rule-based (LLM fallback)")).toBeVisible();
  await expect(page.getByText("Answered directly from CoinMarketCap data")).toBeVisible();

  // Continue closes it; the inline notice stays and can reopen it; it is not shown again for the same run.
  await dialog.getByRole("button", { name: "Continue with rule-based" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Rule-based mode for this run")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Rule-based mode for this run")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "See your options" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
