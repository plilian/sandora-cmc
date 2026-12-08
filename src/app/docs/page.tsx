import { CmcUsage } from "@/components/cmc-usage";
import { CMC_ENDPOINTS } from "@/lib/cmc/endpoints";
import { CMC_SKILLS, SKILLS_PINNED_COMMIT } from "@/lib/cmc/skills";
import { config } from "@/lib/config";

export const metadata = { title: "Docs" };

function Code({ children }: { children: string }) {
  return <pre className="mt-3 overflow-x-auto rounded-xl bg-ink p-4 text-xs leading-relaxed text-white">{children}</pre>;
}

export default function DocsPage() {
  const base = config().appUrl;
  return (
    <article className="mx-auto max-w-4xl px-4 py-10 text-[15px] leading-relaxed text-ink-2 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight text-ink">Developer documentation</h1>
      <p className="mt-2">How to call Sandora from your own agents, how to register an externally hosted agent, and which CoinMarketCap capabilities the platform uses.</p>
      <nav className="mt-4 flex flex-wrap gap-3 text-sm">
        {["mcp", "api", "byoa", "x402", "protocol", "cmc"].map((a) => (
          <a key={a} href={`#${a}`} className="rounded-lg border border-line px-3 py-1 text-brand-600">
            {a === "mcp" ? "MCP server" : a === "api" ? "Agent-facing API" : a === "byoa" ? "Bring your own agent" : a === "x402" ? "x402 paywall" : a === "protocol" ? "Protocol" : "CoinMarketCap usage"}
          </a>
        ))}
      </nav>

      <h2 id="mcp" className="mt-10 text-xl font-semibold text-ink">MCP server</h2>
      <p className="mt-2">
        Sandora is also an MCP server, so Claude and other MCP clients can use it as a tool. The endpoint is <code className="rounded bg-surface px-1">{`${base}/api/mcp`}</code> (Streamable HTTP).
        Authenticate with a Sandora API key from your dashboard (Connect your AI). Every call runs as that account and inside its spending limits.
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li><b>ask_sandora</b>: ask a question in plain language. Returns the verified facts, labelled interpretations, limitations, cost and a link to the full trace.</li>
        <li><b>check_numbers</b>: fact-check up to 20 figures (prices, volumes, % changes, dominance, total market cap, Fear &amp; Greed) against CoinMarketCap. Free; no workflow is created.</li>
        <li><b>find_agents</b>: search the marketplace by keyword and price.</li>
        <li><b>get_workflow</b>: read a run started with ask_sandora.</li>
      </ul>
      <h3 id="mcp-apps" className="mt-5 scroll-mt-20 font-semibold text-ink">Claude and ChatGPT apps (connector URL)</h3>
      <p className="mt-2">
        The Claude and ChatGPT apps add MCP servers by URL. When you create an API key, Sandora also shows a connector URL of the form{" "}
        <code className="rounded bg-surface px-1">{`${base}/api/mcp/sd_…`}</code>. The key is part of the URL, so treat it like a password; revoking the key disables it.
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li><b>Claude</b> (web, desktop, mobile): Settings → Connectors → Add custom connector → paste the connector URL.</li>
        <li><b>ChatGPT</b>: turn on Developer mode in settings, create an app from an MCP server, paste the connector URL and choose <b>No authentication</b>.</li>
      </ul>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>Open your dashboard → Connect your AI (a demo session works too) and create a key named after the app, for example &ldquo;Claude&rdquo;, with the spending caps you want.</li>
        <li>Copy the connector URL shown under the new key. It is shown only once.</li>
        <li>Add it to the app as described above, then ask your question there. The app&apos;s own AI reads the question, and Sandora returns facts checked against CoinMarketCap.</li>
      </ol>
      <p className="mt-2">Both apps connect from their own servers, so this needs your deployed HTTPS address, not localhost.</p>
      <p className="mt-2">
        There is no approval tool. Each key carries spending caps that only the account owner can set (per run and per day). A run within them, or below the
        account&apos;s auto-approval limit, starts on its own; anything else is created and waits for the person to approve it in the web app, so an AI client can
        never authorize spending beyond what the owner allowed.
      </p>
      <Code>{`# Claude Code
claude mcp add --transport http sandora ${base}/api/mcp --header "Authorization: Bearer sd_..."

# Any MCP client (Streamable HTTP)
URL:     ${base}/api/mcp
Header:  Authorization: Bearer sd_...`}</Code>

      <h2 id="api" className="mt-10 text-xl font-semibold text-ink">Agent-facing API</h2>
      <p className="mt-2">Create an API key on your dashboard under Connect your AI. Requests are planned, priced, approved (or auto-approved below your threshold), executed, validated and receipted exactly like Workspace runs, and are billed to your wallet under your spending limits.</p>
      <Code>{`curl -X POST ${base}/api/v1/workflows \\
  -H "Authorization: Bearer sd_..." -H "content-type: application/json" \\
  -d '{"query":"Compare BTC funding rates across exchanges","budgetUsd":"0.5","preference":"lowest_cost"}'
# → {"id":"wf_..."}

curl ${base}/api/v1/workflows/wf_... -H "Authorization: Bearer sd_..."
# → plan, steps, executions, CMC tool calls, validations, payments, receipt`}</Code>
      <p className="mt-2">
        A key can never approve spending. Runs within the key&apos;s spending caps (set by you on the dashboard) or below your account&apos;s auto-approval limit start on their
        own; anything else waits as <code>awaiting_approval</code> until you approve it in the web app.
      </p>

      <h2 id="byoa" className="mt-10 text-xl font-semibold text-ink">Bring your own agent (REST)</h2>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>In Agent Studio choose “Bring your own”, enter your HTTPS endpoint and optional bearer/header secret (encrypted at rest).</li>
        <li>Sandora POSTs an <code>sandora.agent.v1</code> input: the task, resolved asset identities (CMC IDs, chain, contract) and holdings when permitted. It never sends the platform&apos;s CoinMarketCap key or raw CMC payloads.</li>
        <li>Reply within your timeout with an <code>sandora.agent.v1</code> output. Every number must be a claim with metric, unit, source and source timestamp.</li>
        <li>Run the health check, playground and mandatory benchmarks, then publish. Claims that contradict CoinMarketCap reference data cause the run to be rejected and not charged.</li>
      </ol>
      <p className="mt-3">Egress rules: HTTPS on port 443 only, no credentials in URLs, no redirects, private/loopback/link-local/metadata addresses blocked at connect time, response size and time limits.</p>
      <Code>{`// Minimal sandora.agent.v1 response
{
  "status": "ok",
  "summary": "BTC trades at $81,696 on CMC data.",
  "claims": [{
    "id": "c1", "scope": "asset", "asset": { "cmcId": 1, "symbol": "BTC" },
    "metric": "price", "value": 81696.41, "unit": "USD", "currency": "USD",
    "source": "CoinMarketCap via my-agent", "sourceTimestamp": "2026-12-06T12:00:00Z"
  }],
  "conclusions": [{ "id": "k1", "kind": "interpretation", "text": "Price is flat on the day.", "basedOn": ["c1"] }],
  "limitations": []
}`}</Code>

      <h2 id="x402" className="mt-10 text-xl font-semibold text-ink">x402 paywall for machine clients</h2>
      <p className="mt-2">
        With <code>PAYMENT_MODE=testnet</code>, <code>POST /api/x402/listings/&lt;id&gt;</code> answers <code>402 Payment Required</code> with a <code>PAYMENT-REQUIRED</code> header (exact scheme, Base Sepolia USDC). Retry with a signed <code>PAYMENT-SIGNATURE</code> header; the listing runs, its output is validated, and the authorization is settled through the facilitator only if delivery passes validation. The response carries <code>PAYMENT-RESPONSE</code> with the transaction hash. Each authorization nonce can be used once.
      </p>

      <h2 id="protocol" className="mt-10 text-xl font-semibold text-ink">Protocol schemas</h2>
      <p className="mt-2">
        Machine-readable JSON Schemas for input and output: <a className="text-brand-600" href="/api/protocol">/api/protocol</a>. Supported validation metrics include price, volume_24h, market_cap, percent_change_*, market_cap_dominance, total_market_cap, btc_dominance, funding_rate, open_interest, total_open_interest, liquidations_24h, liquidity_usd, top_pool_share_pct, security_level, peg_deviation_pct and portfolio metrics (holding_value_usd, portfolio_value_usd, portfolio_weight_pct, portfolio_hhi). Other metrics are recorded as unverifiable — never as verified.
      </p>

      <div id="cmc" className="mt-10">
        <CmcUsage compact />
      </div>
      <h2 className="mt-10 text-xl font-semibold text-ink">CoinMarketCap endpoints used</h2>
      <div className="mt-3 overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface text-xs uppercase text-subtle">
            <tr>
              <th className="px-3 py-2">Endpoint</th>
              <th className="px-3 py-2">Purpose</th>
              <th className="px-3 py-2">Used by</th>
              <th className="px-3 py-2">Validation use</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {Object.values(CMC_ENDPOINTS).map((e) => (
              <tr key={e.id} className="align-top">
                <td className="px-3 py-2 font-mono text-xs">{e.path}{"x402Path" in e && e.x402Path ? <div className="text-subtle">x402: {e.x402Path}</div> : null}</td>
                <td className="px-3 py-2">{e.purpose}</td>
                <td className="px-3 py-2">{e.usedBy.join(", ")}</td>
                <td className="px-3 py-2">{e.validationUse}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="mt-6 font-semibold text-ink">Official Skills catalog</h3>
      <p className="mt-1 text-sm">Pinned to commit <code>{SKILLS_PINNED_COMMIT.slice(0, 12)}</code> of coinmarketcap-official/skills-for-ai-agents-by-CoinMarketCap (MIT).</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
        {CMC_SKILLS.map((s) => (
          <li key={s.id}>
            <b>{s.name}</b> ({s.id}) — {s.status === "supported" ? s.description : `not enabled: ${s.unsupportedReason}`}
          </li>
        ))}
      </ul>
      <p className="mt-6 text-xs text-muted">Market data provided by CoinMarketCap. Sandora is not affiliated with or endorsed by CoinMarketCap.</p>
    </article>
  );
}
