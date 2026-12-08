import { expect, test, type Page } from "@playwright/test";

/**
 * The six end-to-end scenarios from the hackathon brief, driven through the real UI.
 * Runs against development fixtures (no CMC key in CI); the fixture banner is asserted so the run never
 * pretends to be live data.
 */

const stamp = Date.now();

async function signUp(page: Page, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Name").fill("E2E Tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("e2e-password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("button", { name: /E2E Tester/ })).toBeVisible();
}

async function ask(page: Page, query: string, budget?: string) {
  await page.goto("/");
  await page.getByLabel("What do you want to know?").fill(query);
  if (budget) {
    await page.getByRole("button", { name: "Options" }).click();
    await page.getByLabel("Maximum budget (USDC)").fill(budget);
  }
  await page.getByRole("button", { name: /Get analysis/ }).click();
  await page.waitForURL(/\/runs\//);
}

test.describe.serial("Sandora end-to-end", () => {
  test.beforeEach(async ({ page }, info) => {
    await signUp(page, `e2e-${stamp}-${info.title.replace(/\W+/g, "").slice(0, 20)}@example.com`);
  });

  test("1. direct BTC market query uses CMC tools without marketplace agents", async ({ page }) => {
    await ask(page, "What is the current Bitcoin price and 24-hour volume?");
    await expect(page.getByText("Answered directly from CoinMarketCap data")).toBeVisible();
    await expect(page.getByText("Direct CMC tools").first()).toBeVisible();
    await expect(page.getByText("Development fixture data")).toBeVisible();
    await expect(page.getByRole("cell", { name: /BTC/ }).first()).toBeVisible();
    await expect(page.getByText("No paid operations in this run.")).toBeVisible();
  });

  test("2. specialized paid tool execution (TokenGuard) is validated and settled", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Check a token" }).click();
    await page.getByRole("button", { name: /Get analysis/ }).click();
    await page.waitForURL(/\/runs\//);
    await expect(page.getByRole("link", { name: "TokenGuard" }).first()).toBeVisible();
    await expect(page.getByText("accepted").first()).toBeVisible();
    await expect(page.getByText("Payment receipt")).toBeVisible();
    await expect(page.getByRole("cell", { name: "TokenGuard service" })).toBeVisible();
    await expect(page.getByText("settled").first()).toBeVisible();
  });

  test("3. multi-agent portfolio intelligence workflow", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Portfolio check" }).click();
    await page.getByRole("button", { name: /Get analysis/ }).click();
    await page.waitForURL(/\/runs\//);
    await expect(page.getByText("Approval required")).toBeVisible();
    await expect(page.getByText(/Portfolio Analyst:/)).toBeVisible();
    await expect(page.getByText(/MarketDNA:/)).toBeVisible();
    await expect(page.getByText(/FundingPilot:/)).toBeVisible();
    await page.getByRole("button", { name: /Approve & run/ }).click();
    await expect(page.getByRole("heading", { name: /3 validated results/ })).toBeVisible();
    await expect(page.getByText("Simulated payments — no funds moved")).toBeVisible();
    await expect(page.getByRole("cell", { name: "Portfolio Analyst service" })).toBeVisible();
  });

  test("4. a creator builds, tests, benchmarks and publishes a tool the orchestrator then discovers", async ({ page }) => {
    const name = `Drawdown Radar ${stamp % 100000}`;
    await page.goto("/studio/new?template=metric_screener");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByLabel(/Description/).fill("Screens assets for 24h and 7d drawdowns on CoinMarketCap quotes and flags threshold breaches.");
    await page.getByLabel("Category").selectOption("Automation");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("checkbox", { name: /Screening & thresholds/ })).toBeChecked();
    for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Permission preview")).toBeVisible();
    await page.getByRole("button", { name: "Create draft" }).click();
    await page.waitForURL(/\/studio\/.+tab=playground/);

    await page.getByLabel("Sample request").fill("Screen BTC, ETH and SOL for drawdowns");
    await page.getByRole("button", { name: "Run test" }).click();
    await expect(page.getByText("would be accepted")).toBeVisible();

    await page.getByRole("tab", { name: "Benchmarks" }).click();
    await page.getByRole("button", { name: "Run benchmarks" }).click();
    await expect(page.getByText("passed").first()).toBeVisible();

    await page.getByRole("tab", { name: /Publish/ }).click();
    await page.getByRole("button", { name: /Publish v0.1.0/ }).click();
    await expect(page.getByText(/discoverable by the Master Orchestrator/)).toBeVisible();

    await page.goto("/marketplace");
    await page.getByLabel("Search by name, category or capability").fill("Drawdown Radar");
    await expect(page.getByRole("link", { name }).first()).toBeVisible();

    await page.goto("/");
    await page.getByLabel("What do you want to know?").fill("Screen ETH and SOL against a threshold on 7d change");
    await page.getByRole("button", { name: "Options" }).click();
    await page.getByLabel("Optimize for").selectOption("lowest_cost");
    await page.getByRole("button", { name: /Get analysis/ }).click();
    await page.waitForURL(/\/runs\//);
    await expect(page.getByText(new RegExp(`${name}:`)).first()).toBeVisible();
  });

  test("5. a deliberately incorrect market claim is detected", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Verify a claim" }).click();
    await page.getByRole("button", { name: /Get analysis/ }).click();
    await page.waitForURL(/\/runs\//);
    await expect(page.getByRole("heading", { name: /contradicted by CoinMarketCap data/ })).toBeVisible();
    await expect(page.getByText("contradicted").first()).toBeVisible();
  });

  test("6. an over-budget execution plan is rejected automatically", async ({ page }) => {
    await ask(page, "Analyze my portfolio of BTC, ETH and SOL: concentration, market conditions and derivatives exposure", "0.25");
    await expect(page.getByText("Plan rejected before execution")).toBeVisible();
    await expect(page.getByText(/cannot be covered within the 0.25 USDC budget/)).toBeVisible();
    await expect(page.getByText("No agents ran and nothing was charged.")).toBeVisible();
  });

  test("admin area is restricted to administrators", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByText("Administrators only")).toBeVisible();
  });
});
