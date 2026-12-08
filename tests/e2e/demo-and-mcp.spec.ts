import { expect, test } from "@playwright/test";

/**
 * Judge-facing paths: the one-click demo (no sign-up form) and the MCP server over real HTTP.
 * Runs on development fixtures, like the other end-to-end tests.
 */

test.describe.serial("Demo access and MCP server", () => {
  test("a visitor can ask a question without signing up", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Try the demo" })).toBeVisible();
    await expect(page.getByText("No account needed")).toBeVisible();
    await page.getByLabel("What do you want to know?").fill("What is the current Bitcoin price and 24-hour volume?");
    await page.getByRole("button", { name: /Get analysis/ }).click();
    await page.waitForURL(/\/runs\//);
    await expect(page.getByText("Answered directly from CoinMarketCap data")).toBeVisible();
    await expect(page.getByText("Development fixture data")).toBeVisible();
    await expect(page.getByRole("button", { name: /Guest [A-Z0-9]{4}/ })).toBeVisible();
  });

  test("the sign-in page offers the demo and returns to the requested page", async ({ page }) => {
    await page.goto("/signin?next=/studio");
    await page.getByRole("button", { name: "Try the demo without an account" }).click();
    await page.waitForURL(/\/studio$/);
    await expect(page.getByRole("button", { name: /Guest [A-Z0-9]{4}/ })).toBeVisible();
  });

  test("MCP clients authenticate with an API key and can call Sandora tools", async ({ request }) => {
    const rpc = (body: object, headers: Record<string, string> = {}) =>
      request.post("/api/mcp", { data: body, headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...headers } });
    const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1.0.0" } } };

    // No key: refused.
    expect((await rpc(init)).status()).toBe(401);

    // A guest session can create an API key; the session cookie alone is still refused by the MCP endpoint.
    expect((await request.post("/api/auth/guest")).ok()).toBe(true);
    expect((await rpc(init)).status()).toBe(401);
    const key = await (await request.post("/api/keys", { data: { name: "e2e MCP client" } })).json();
    expect(key.token).toMatch(/^sd_/);
    const auth = { authorization: `Bearer ${key.token}` };

    const initRes = await rpc(init, auth);
    expect(initRes.status()).toBe(200);
    const initBody = await initRes.json();
    expect(initBody.result.serverInfo.name).toBe("sandora");
    const version = initBody.result.protocolVersion as string;
    const h = { ...auth, "mcp-protocol-version": version };

    expect((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, h)).status()).toBe(202);

    const list = await (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, h)).json();
    expect(list.result.tools.map((t: { name: string }) => t.name).sort()).toEqual(["ask_sandora", "check_numbers", "find_agents", "get_workflow"]);

    const check = await (
      await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "check_numbers", arguments: { statements: [{ metric: "price", symbol: "BTC", value: 20000 }] } } }, h)
    ).json();
    expect(check.result.content[0].text).toMatch(/BTC price = \$20,000: CONTRADICTED/);

    const ask = await (
      await rpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "ask_sandora", arguments: { question: "What is the current Ethereum price?" } } }, h)
    ).json();
    expect(ask.result.content[0].text).toMatch(/: completed \(direct mode\)/);
    expect(ask.result.content[0].text).toMatch(/\/runs\/wf_/);

    // Connector URL (Claude and ChatGPT apps): the key travels in the path and no header is sent.
    const viaUrl = (path: string, body: object) =>
      request.post(path, { data: body, headers: { accept: "application/json, text/event-stream", "content-type": "application/json" } });
    const connector = await viaUrl(`/api/mcp/${key.token}`, init);
    expect(connector.status()).toBe(200);
    expect((await connector.json()).result.serverInfo.name).toBe("sandora");
    const viaUrlList = await (await viaUrl(`/api/mcp/${key.token}`, { jsonrpc: "2.0", id: 5, method: "tools/list" })).json();
    expect(viaUrlList.result.tools).toHaveLength(4);
    expect((await viaUrl("/api/mcp/sd_notARealKey1234567890", init)).status()).toBe(401);
    expect((await request.get(`/api/mcp/${key.token}`)).status()).toBe(405);

    // A key can never approve spending, nor raise its own caps: both need the owner's signed-in session.
    const wfId = /\/runs\/(wf_[A-Za-z0-9]+)/.exec(ask.result.content[0].text)![1];
    expect((await request.post(`/api/workflows/${wfId}/approve`, { data: {}, headers: auth })).status()).toBe(403);
    expect((await request.patch(`/api/keys/${key.id}`, { data: { maxPerRunUsd: "100" }, headers: auth })).status()).toBe(403);

    // Revoking the key disables both the header and the connector URL.
    expect((await request.delete(`/api/keys/${key.id}`)).ok()).toBe(true);
    expect((await viaUrl(`/api/mcp/${key.token}`, init)).status()).toBe(401);
    expect((await rpc(init, auth)).status()).toBe(401);
  });
});
