/**
 * One command for the live checks that can only run on a machine that can reach CoinMarketCap:
 *
 *   npm run live:check -- --key YOUR_CMC_KEY   (first run: writes the key into .env.local, which git ignores)
 *   npm run live:check -- --gemini-key YOUR_GEMINI_KEY   (adds the free Google AI Studio key the same way)
 *   npm run live:check                         (later runs: reads CMC_PRO_API_KEY from .env.local)
 *   npm run live:check -- --skip-evidence
 *
 * 1. Runs `npm run evidence`: every integrated CMC endpoint once, written to docs/evidence/ (never the API key).
 * 2. Starts the app on a free port with its own database (./.data/live-check), signs up a throwaway demo user and runs
 *    the portfolio workflow and a claim check through the real UI, saving screenshots and the page facts to
 *    live-check/ (git-ignored). It also calls the MCP `check_numbers` tool over HTTP with a new API key.
 * 3. Stops the app and prints a summary, including whether the app ran on live data or fixtures.
 *
 * The browser is the one already installed: Microsoft Edge, then Google Chrome, then Playwright's own Chromium.
 */
import "./load-env";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { chromium, type Browser, type Page } from "@playwright/test";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "live-check");
const SHOTS = path.join(OUT, "shots");
const PORT = Number(process.env.LIVE_CHECK_PORT ?? 3123);
const BASE = `http://localhost:${PORT}`;
const skipEvidence = process.argv.includes("--skip-evidence");

function argValue(flag: string): string | null {
  const i = process.argv.findIndex((a) => a === flag || a.startsWith(flag + "="));
  if (i < 0) return null;
  return (process.argv[i].includes("=") ? process.argv[i].slice(process.argv[i].indexOf("=") + 1) : process.argv[i + 1] ?? "").trim();
}

/**
 * `--key X` (CoinMarketCap) and `--gemini-key X` (Google AI Studio): store them in .env.local (created from .env.example if
 * missing), never anywhere else, and never print them.
 */
function saveKeysFromArgs() {
  const cmc = argValue("--key");
  const gemini = argValue("--gemini-key");
  if (cmc === null && gemini === null) return;
  if (cmc !== null && !/^[A-Za-z0-9-]{20,64}$/.test(cmc)) throw new Error("--key does not look like a CoinMarketCap API key.");
  if (gemini !== null && !/^[A-Za-z0-9_-]{30,80}$/.test(gemini)) throw new Error("--gemini-key does not look like a Google AI Studio API key.");
  const file = path.join(ROOT, ".env.local");
  let env = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");
  const set = (name: string, value: string) => {
    const re = new RegExp(`^${name}=.*$`, "m");
    env = re.test(env) ? env.replace(re, `${name}=${value}`) : env.trimEnd() + `\n${name}=${value}\n`;
  };
  if (cmc) {
    set("CMC_PRO_API_KEY", cmc);
    process.env.CMC_PRO_API_KEY = cmc;
  }
  if (gemini) {
    set("GEMINI_API_KEY", gemini);
    process.env.GEMINI_API_KEY = gemini;
  }
  if (/^SESSION_SECRET=(replace-with.*)?$/m.test(env)) set("SESSION_SECRET", randomBytes(36).toString("base64url"));
  fs.writeFileSync(file, env);
  console.log(`Saved your ${[cmc && "CoinMarketCap", gemini && "Gemini"].filter(Boolean).join(" and ")} key in .env.local (git ignores this file).`);
}

/** `npm run llm:check`: which Gemini models answer with this key. Output goes to the console and live-check/llm-check.txt. */
function runLlmCheck(): string | null {
  if (!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY) return null;
  step("AI model check (npm run llm:check)");
  const r = spawnSync("npm", ["run", "llm:check"], { shell: true, cwd: ROOT, encoding: "utf8" });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  console.log(out);
  fs.writeFileSync(path.join(OUT, "llm-check.txt"), out);
  return r.status === 0 ? "ok" : "failed";
}

function step(msg: string) {
  console.log(`\n=== ${msg}`);
}

function runEvidence(): string | null {
  step("1/3 CoinMarketCap evidence (npm run evidence)");
  const r = spawnSync("npm", ["run", "evidence"], { stdio: "inherit", shell: true, cwd: ROOT });
  if (r.status !== 0) {
    console.log("Evidence capture failed (see the output above).");
    return null;
  }
  const dir = path.join(ROOT, "docs", "evidence");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => path.join(dir, f)) : [];
  files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return files[0] ?? null;
}

function startApp(): ChildProcess {
  step(`2/3 Starting Sandora on ${BASE} (first page loads compile, so this takes a minute)`);
  const nextBin = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "dev", "-p", String(PORT)], {
    cwd: ROOT,
    env: { ...process.env, APP_URL: BASE, PGLITE_DATA_DIR: "./.data/live-check", DATABASE_URL: "", PAYMENT_MODE: "simulated" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const log = fs.createWriteStream(path.join(OUT, "server.log"));
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  return child;
}

function stopApp(child: ChildProcess) {
  if (child.exitCode !== null || !child.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

async function waitForApp(timeoutMs = 240_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const r = await fetch(BASE + "/api/cmc/status");
      if (r.ok) return (await r.json()) as Record<string, unknown>;
    } catch {
      /* not up yet */
    }
    await new Promise((res) => setTimeout(res, 1500));
  }
  throw new Error(`The app did not answer on ${BASE} within ${timeoutMs / 1000} s. See live-check/server.log.`);
}

async function launchBrowser(): Promise<Browser> {
  for (const channel of ["msedge", "chrome", undefined]) {
    try {
      return await chromium.launch({ channel });
    } catch {
      /* try the next one */
    }
  }
  throw new Error("No browser found. Install Google Chrome or run `npx playwright install chromium`.");
}

type Box = { x: number; y: number; w: number; h: number } | null;

async function boxOf(page: Page, locator: ReturnType<Page["locator"]>): Promise<Box> {
  const r = await locator.first().boundingBox().catch(() => null);
  if (!r) return null;
  const sy = await page.evaluate(() => window.scrollY);
  return { x: Math.round(r.x), y: Math.round(r.y + sy), w: Math.round(r.width), h: Math.round(r.height) };
}

async function textOf(locator: ReturnType<Page["locator"]>) {
  return (await locator.first().textContent({ timeout: 5000 }).catch(() => null))?.trim() ?? null;
}

async function captureUi(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
  // Hide the Next.js dev-tools badge so the screenshots look like the product.
  await ctx.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const s = document.createElement("style");
      s.textContent = "nextjs-portal{display:none!important}";
      document.head.appendChild(s);
    });
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(180_000);
  try {
    return await runUi(p);
  } catch (e) {
    await p.screenshot({ path: path.join(OUT, "failure.png"), fullPage: true }).catch(() => undefined);
    fs.writeFileSync(path.join(OUT, "failure.txt"), `${p.url()}\n\n${e instanceof Error ? e.message : String(e)}\n\n${await p.locator("body").innerText().catch(() => "")}`);
    throw e;
  } finally {
    await ctx.close();
  }
}

/** If every AI model was unavailable, the run page explains it in a dialog: note that, then close it for the screenshots. */
async function closeModelPopup(p: Page) {
  const dialog = p.getByRole("dialog");
  if (!(await dialog.isVisible().catch(() => false))) return false;
  await dialog.getByRole("button", { name: /Continue with rule-based/ }).click().catch(() => p.keyboard.press("Escape"));
  await p.waitForTimeout(400);
  return true;
}

async function runUi(p: Page) {
  const facts: Record<string, unknown> = { capturedAt: new Date().toISOString(), base: BASE };
  const shot = (name: string, fullPage = false) => p.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage });

  await p.goto(BASE + "/signup");
  await p.getByLabel("Name").fill("Parham");
  await p.getByLabel("Email").fill(`live-check-${Date.now()}@example.com`);
  await p.getByLabel("Password").fill(`live-check-${Math.random().toString(36).slice(2)}A1`);
  await p.getByRole("button", { name: "Create account" }).click();
  await p.getByRole("button", { name: /Parham/ }).waitFor();

  await p.goto(BASE + "/");
  await p.waitForLoadState("networkidle");
  facts.chip = await boxOf(p, p.getByRole("button", { name: "Portfolio check" }));
  facts.go = await boxOf(p, p.getByRole("button", { name: /Get analysis/ }));
  await shot("home");
  await p.getByRole("button", { name: "Portfolio check" }).click();
  await p.mouse.move(0, 0);
  await shot("homefill");

  console.log("Running the portfolio workflow…");
  await p.getByRole("button", { name: /Get analysis/ }).click();
  await p.waitForURL(/\/runs\//);
  await p.getByText("Approval required").waitFor();
  await p.waitForTimeout(800);
  facts.orchestratorPlan = await textOf(p.getByText(/^Orchestrator:/));
  facts.modelPopupOnPlan = await closeModelPopup(p);
  facts.fixtureBanner = await p.getByText("Development fixture data").count().then((n) => n > 0);
  facts.estimate = await boxOf(p, p.getByText(/^\$\d+\.\d\d$/).first());
  facts.estimateText = await textOf(p.getByText(/^\$\d+\.\d\d$/).first());
  for (const [k, re] of [["fp", /FundingPilot:/], ["pa", /Portfolio Analyst:/], ["md", /MarketDNA:/]] as const) facts[k] = await boxOf(p, p.getByText(re));
  await shot("plan", true);
  await p.getByRole("button", { name: /Approve & run/ }).click();
  // The headline is written by the AI model when one is configured, so wait for the result block itself.
  await p.locator("#result-h").or(p.getByText("Run failed")).first().waitFor();
  await p.waitForTimeout(1000);
  facts.modelPopupOnResult = await closeModelPopup(p);
  await p.evaluate(() => window.scrollTo(0, 0));
  facts.orchestratorResult = await textOf(p.getByText(/^Orchestrator:/));
  facts.resultHeading = await textOf(p.locator("#result-h"));
  facts.resultHeadingBox = await boxOf(p, p.locator("#result-h"));
  facts.verified = await boxOf(p, p.getByText(/^\d+ verified$/));
  facts.verifiedText = await textOf(p.getByText(/^\d+ verified$/));
  facts.portfolioRun = p.url();
  await shot("result", true);

  console.log("Running a claim check…");
  await p.goto(BASE + "/");
  await p.waitForLoadState("networkidle");
  await p.getByLabel("What do you want to know?").fill("Verify this claim: BTC is trading at $20,000");
  await p.getByRole("button", { name: /Get analysis/ }).click();
  await p.waitForURL(/\/runs\//);
  await p.getByRole("cell", { name: /20,000/ }).first().waitFor();
  await p.waitForTimeout(1000);
  facts.claimHeading = await textOf(p.locator("#result-h"));
  facts.claimRow = await textOf(p.getByRole("row", { name: /BTC price = 20,000/ }));
  facts.claimBadge = await boxOf(p, p.getByRole("row", { name: /BTC price = 20,000/ }).getByRole("cell").nth(1));
  await shot("claim", true);

  console.log("Calling the MCP check_numbers tool…");
  const key = await p.request.post(BASE + "/api/keys", { data: { name: "live-check" }, headers: { origin: BASE } });
  const token = key.ok() ? ((await key.json()) as { token?: string }).token : undefined;
  if (token) {
    const mcp = await p.request.post(BASE + "/api/mcp", {
      headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream", "content-type": "application/json" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "check_numbers", arguments: { statements: [{ metric: "price", symbol: "BTC", value: 20000 }] } } },
    });
    const body = (await mcp.json().catch(() => null)) as { result?: { content?: Array<{ text?: string }> } } | null;
    facts.mcpCheckNumbers = body?.result?.content?.[0]?.text ?? `HTTP ${mcp.status()}`;
  } else facts.mcpCheckNumbers = `Could not create an API key (HTTP ${key.status()})`;
  return facts;
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  saveKeysFromArgs();
  const aiKey = process.env.GEMINI_API_KEY ? "Gemini" : process.env.ANTHROPIC_API_KEY ? "Anthropic" : process.env.OPENAI_API_KEY ? "OpenAI-compatible" : null;
  console.log(`Keys in .env.local: CoinMarketCap ${process.env.CMC_PRO_API_KEY ? "found" : "not found"} · AI model ${aiKey ? `${aiKey} key found` : "no key (the app runs rule-based)"}`);
  if (!process.env.CMC_PRO_API_KEY) console.log("NOTE: CMC_PRO_API_KEY is not set in .env.local, so everything below runs on development fixtures.");

  const evidence = skipEvidence ? null : runEvidence();
  const llm = runLlmCheck();
  const app = startApp();
  let facts: Record<string, unknown> = {};
  let status: Record<string, unknown> = {};
  let failed: unknown = null;
  try {
    status = await waitForApp();
    const browser = await launchBrowser();
    try {
      facts = await captureUi(browser);
    } finally {
      await browser.close();
    }
  } catch (e) {
    failed = e;
  } finally {
    stopApp(app);
  }
  fs.writeFileSync(path.join(OUT, "facts.json"), JSON.stringify({ cmcStatus: status, evidenceFile: evidence && path.relative(ROOT, evidence), llmCheck: llm, ...facts }, null, 2));

  step("3/3 Summary");
  if (evidence) {
    const ev = JSON.parse(fs.readFileSync(evidence, "utf8")) as { mode: string; results: Array<{ ok: boolean; name: string }> };
    const ok = ev.results.filter((r) => r.ok).length;
    console.log(`Evidence: ${ok}/${ev.results.length} endpoints OK in ${ev.mode} mode → ${path.relative(ROOT, evidence)}`);
    for (const r of ev.results.filter((x) => !x.ok)) console.log(`  FAIL ${r.name}`);
  }
  if (failed) {
    console.log("UI check FAILED:", failed instanceof Error ? failed.message : failed);
    process.exitCode = 1;
    return;
  }
  console.log(`App data: ${facts.fixtureBanner ? "DEVELOPMENT FIXTURES (not live)" : "live CoinMarketCap data"} (CMC mode: ${String((status as { cmcMode?: unknown }).cmcMode ?? "?")}, orchestrator: ${String((status as { orchestrator?: unknown }).orchestrator ?? "?")})`);
  if (aiKey && /rule-based/.test(`${String(facts.orchestratorPlan)} ${String(facts.orchestratorResult)}`)) {
    console.log(`NOTE: a ${aiKey} key is saved, but the app still ran rule-based. Check live-check/llm-check.txt and live-check/server.log.`);
  }
  console.log(`AI model check: ${llm ?? "skipped (no AI key in .env.local)"} · plan by ${String(facts.orchestratorPlan)} · result by ${String(facts.orchestratorResult)}${facts.modelPopupOnPlan || facts.modelPopupOnResult ? " (the AI model was unavailable at some point, so that step fell back to rules)" : ""}`);
  console.log(`Portfolio run: ${String(facts.resultHeading)} · ${String(facts.verifiedText)}`);
  console.log(`Claim check: ${String(facts.claimRow)}`);
  console.log(`MCP check_numbers:\n${String(facts.mcpCheckNumbers)}`);
  console.log(`\nScreens and facts saved in live-check/. Tell Claude it's done.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
