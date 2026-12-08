import { expect, test } from "@playwright/test";
import { SLOW_CMC_PORT } from "../../playwright.config";

/**
 * Regression: on live CoinMarketCap data a run is still executing when the page refreshes after "Approve & run".
 * The page used to stop polling there and sit on "running" forever. Here every CMC call takes 400 ms, like the live API.
 */

test.use({ baseURL: `http://localhost:${SLOW_CMC_PORT}` });

test("keeps refreshing after approval until a slow run finishes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Portfolio check" }).click();
  await page.getByRole("button", { name: /Get analysis/ }).click();
  await page.waitForURL(/\/runs\//);
  await expect(page.getByText("Approval required")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Approve & run/ }).click();
  await expect(page.getByRole("heading", { name: /3 validated results/ })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("Simulated payments — no funds moved")).toBeVisible();
});
