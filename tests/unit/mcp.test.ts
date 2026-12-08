import { beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CurrentUser } from "@/lib/auth/session";
import { handleMcpRequest } from "@/lib/mcp/server";
import { makeUser } from "../support/helpers";

/** Connects the official MCP SDK client to Sandora's MCP handler through an in-process fetch. */
async function connect(user: CurrentUser) {
  const client = new Client({ name: "sandora-test-client", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://sandora.test/api/mcp"), {
    fetch: async (input, init) => handleMcpRequest(new Request(input, init), user),
  });
  await client.connect(transport);
  return client;
}

function textOf(r: unknown): string {
  return ((r as { content: Array<{ type: string; text: string }> }).content ?? []).map((c) => c.text).join("\n");
}

let user: CurrentUser;

beforeAll(async () => {
  const u = await makeUser("MCP Client Owner");
  user = { id: u.id, email: u.email, name: "MCP Client Owner", role: "user", via: "api_key", guest: false };
});

describe("Sandora MCP server", () => {
  it("initializes and lists its tools for a standard MCP client", async () => {
    const client = await connect(user);
    expect(client.getServerVersion()?.name).toBe("sandora");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["ask_sandora", "check_numbers", "find_agents", "get_workflow"]);
    const ask = tools.find((t) => t.name === "ask_sandora")!;
    expect(Object.keys(ask.inputSchema.properties ?? {})).toContain("question");
    await client.close();
  });

  it("answers a direct question with CoinMarketCap data", async () => {
    const client = await connect(user);
    const r = await client.callTool({ name: "ask_sandora", arguments: { question: "What is the current Bitcoin price and 24-hour volume?" } });
    const t = textOf(r);
    expect(r.isError).toBeFalsy();
    expect(t).toMatch(/: completed/);
    expect(t).toMatch(/Bitcoin \(BTC\): price \$/);
    expect(t).toMatch(/DEVELOPMENT FIXTURES/); // honest labelling when no CMC key is configured
    await client.close();
  });

  it("never lets an MCP client approve spending above the user's limit", async () => {
    const client = await connect(user);
    const r = await client.callTool({
      name: "ask_sandora",
      arguments: { question: "Analyze my portfolio containing BTC, ETH, and SOL. Evaluate concentration, current market conditions, derivatives exposure, and liquidity-related risks.", budget_usd: "1" },
    });
    const t = textOf(r);
    expect(t).toMatch(/awaiting approval/);
    expect(t).toMatch(/never lets an MCP client approve spending/);
    expect(t).toMatch(/\/runs\/wf_/);
    const id = /workflow (wf_[a-z0-9]+)/.exec(t)![1];
    const again = textOf(await client.callTool({ name: "get_workflow", arguments: { workflow_id: id } }));
    expect(again).toMatch(/awaiting approval/);
    await client.close();
  });

  it("fact-checks numbers against CoinMarketCap", async () => {
    const client = await connect(user);
    const r = await client.callTool({
      name: "check_numbers",
      arguments: {
        statements: [
          { metric: "price", symbol: "BTC", value: 20000 },
          { metric: "price", symbol: "BTC", value: 81696.41 },
          { metric: "fear_greed_index", value: 52 },
          { metric: "price", symbol: "NOTACOIN", value: 1 },
        ],
      },
    });
    const t = textOf(r);
    expect(t).toMatch(/BTC price = \$20,000: CONTRADICTED/);
    expect(t).toMatch(/BTC price = \$81,696\.41: VERIFIED/);
    expect(t).toMatch(/Fear & Greed index = 52: VERIFIED/);
    expect(t).toMatch(/NOTACOIN.*not checked/);
    await client.close();
  });

  it("searches the marketplace", async () => {
    const client = await connect(user);
    const t = textOf(await client.callTool({ name: "find_agents", arguments: { query: "funding" } }));
    expect(t).toMatch(/FundingPilot \(tool, \$0\.12 per run\)/);
    await client.close();
  });

  it("does not show another user's workflow", async () => {
    const other = await makeUser("Someone Else");
    const otherUser: CurrentUser = { id: other.id, email: other.email, name: "Someone Else", role: "user", via: "api_key", guest: false };
    const mine = await connect(user);
    const created = textOf(await mine.callTool({ name: "ask_sandora", arguments: { question: "What is the current Ethereum price?" } }));
    const id = /workflow (wf_[a-z0-9]+)/.exec(created)![1];
    const theirs = await connect(otherUser);
    const r = await theirs.callTool({ name: "get_workflow", arguments: { workflow_id: id } });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toMatch(/not found/i);
    await mine.close();
    await theirs.close();
  });
});
