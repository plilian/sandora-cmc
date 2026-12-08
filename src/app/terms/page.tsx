export const metadata = { title: "Terms" };

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-10 text-[15px] leading-relaxed text-ink-2 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight text-ink">Terms &amp; disclosures</h1>
      <p className="mt-2 text-sm text-muted">MVP built for the Build with CMC API Hackathon. Read these before relying on any output.</p>
      <h2 className="mt-8 text-lg font-semibold text-ink">Not financial advice</h2>
      <p className="mt-2">Sandora provides market data, deterministic calculations and labelled interpretations. Nothing here is investment, legal or tax advice. Sandora is read-only: it does not execute trades, request exchange permissions or manage funds.</p>
      <h2 className="mt-6 text-lg font-semibold text-ink">Data</h2>
      <p className="mt-2">Market data is provided by CoinMarketCap and attributed on every result. Sandora is an independent project, not affiliated with, certified by or endorsed by CoinMarketCap, and validation against CoinMarketCap data does not mean CoinMarketCap approves any agent. Raw CoinMarketCap data is not resold or exposed through an open proxy; external agents never receive the platform&apos;s credentials or raw CoinMarketCap payloads. When no credentials are configured, the instance runs on clearly labelled development fixtures.</p>
      <h2 className="mt-6 text-lg font-semibold text-ink">AI model provider</h2>
      <p className="mt-2">If this instance uses an AI model (for example Google Gemini), your question and the validated market facts are sent to that provider so it can interpret the request and write summaries. API keys, wallet data and payment details are never sent. On free tiers the provider may use prompts to improve its products, so do not include personal or confidential information in questions. Traces show which model, if any, handled each run.</p>
      <h2 className="mt-6 text-lg font-semibold text-ink">Payments</h2>
      <p className="mt-2">By default, payments are simulated in an internal ledger and no funds move. In testnet mode, x402 payments use USDC on Base Sepolia (test tokens with no monetary value). Live, real-money marketplace payments are disabled until licensing and a security review are complete. Settlement policy: a paid step is settled only when its output is delivered and passes validation; otherwise the authorization is voided and nothing is charged. Payment verification is separate from quality validation.</p>
      <h2 className="mt-6 text-lg font-semibold text-ink">Marketplace listings</h2>
      <p className="mt-2">Third-party listings are untrusted. Their outputs are validated, but validation covers verifiable market facts only — interpretations, forecasts and recommendations are labelled and are the creator&apos;s responsibility. Security indicators never establish that a token is safe; stablecoin market data never establishes reserve adequacy or solvency.</p>
    </article>
  );
}
