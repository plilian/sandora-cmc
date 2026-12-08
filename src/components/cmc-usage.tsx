import { Activity, BadgeCheck, Bot, Coins, Gauge, Layers, Plug, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { CMC_ENDPOINTS } from "@/lib/cmc/endpoints";
import { CMC_SKILLS } from "@/lib/cmc/skills";

type Status = "live" | "built";

/** What Sandora uses from CoinMarketCap, stated plainly: what each part is for, and whether it ran on live data. */
const PARTS: Array<{ icon: React.ReactNode; title: string; short: string; text: string; status: Status; note?: string }> = [
  {
    icon: <Coins className="size-5" />,
    title: "Market data API",
    short: "Market data",
    text: "Prices, volume, market caps, rankings and global market metrics (v1 and v3 quotes, listings, map, global metrics) answer questions and resolve each asset to its CoinMarketCap ID.",
    status: "live",
  },
  {
    icon: <Gauge className="size-5" />,
    title: "CMC Fear & Greed index",
    short: "Fear & Greed",
    text: "Market sentiment for MarketDNA and for checking any sentiment number an agent reports.",
    status: "live",
  },
  {
    icon: <Activity className="size-5" />,
    title: "Derivatives and liquidations (v5)",
    short: "Derivatives",
    text: "Perpetual funding rates, open interest and liquidations by exchange and by coin, for FundingPilot and MarketDNA.",
    status: "live",
  },
  {
    icon: <ShieldCheck className="size-5" />,
    title: "DEX API",
    short: "DEX data",
    text: "Token search, liquidity pools and contract security checks for TokenGuard, across chains.",
    status: "live",
    note: "The liquidity-history endpoint rejected every documented parameter form, so TokenGuard reports that part as unavailable.",
  },
  {
    icon: <BadgeCheck className="size-5" />,
    title: "CoinMarketCap as the reference",
    short: "Reference for every number",
    text: "Every number an agent returns is checked against CoinMarketCap before anyone pays: verified, close, contradicted or stale, with the source time.",
    status: "live",
  },
  {
    icon: <Sparkles className="size-5" />,
    title: "Official CMC Skills for AI agents",
    short: "Official Skills",
    text: `Creators equip their agents with CoinMarketCap's official Skills (${CMC_SKILLS.filter((s) => s.status === "supported").length} enabled), pinned to a reviewed commit: each grants data tools and guidance, and no downloaded code runs.`,
    status: "built",
  },
  {
    icon: <Plug className="size-5" />,
    title: "CoinMarketCap MCP server",
    short: "CMC MCP server",
    text: "A client for CoinMarketCap's own MCP server, so AI agents built here can use its tools alongside the REST API.",
    status: "built",
  },
  {
    icon: <Layers className="size-5" />,
    title: "x402 pay-per-request data",
    short: "x402 data payments",
    text: "Pay CoinMarketCap per call in USDC with x402 instead of a subscription, with spending checks before every payment. Off by default because it spends real USDC.",
    status: "built",
  },
  {
    icon: <Bot className="size-5" />,
    title: "The free Basic plan",
    short: "Free Basic plan",
    text: "Everything marked as run on live data ran on CoinMarketCap's free Basic plan. With no key at all, the keyless public API powers a zero-setup mode.",
    status: "live",
  },
];

/** The landing-page version: one short strip, with the details on the Docs page. */
export function CmcStrip() {
  return (
    <section className="border-y border-line bg-surface/60" aria-labelledby="built-on-cmc-strip">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 id="built-on-cmc-strip" className="text-lg font-bold tracking-tight text-ink">
            Built on CoinMarketCap <span className="ml-1 text-sm font-normal text-muted">data, checks and AI-agent features</span>
          </h2>
          <Link href="/docs#cmc" className="text-sm font-semibold text-brand-600 hover:underline">What we use, and what for →</Link>
        </div>
        <ul className="mt-3 flex flex-wrap gap-2">
          {PARTS.map((p) => (
            <li key={p.title} title={`${p.title}: ${p.text}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white py-1 pl-1.5 pr-2.5 text-[13px] text-ink-2">
              <span className="flex size-5 items-center justify-center rounded-full bg-brand-50 text-brand-600 [&>svg]:size-3">{p.icon}</span>
              {p.short}
              <span className={`size-2 rounded-full ${p.status === "live" ? "bg-ok" : "border border-line-2 bg-white"}`} aria-label={p.status === "live" ? "ran on live data" : "built in, not run live yet"} />
            </li>
          ))}
        </ul>
        <p className="mt-2 flex items-center gap-3 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-ok" /> ran on live data</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full border border-line-2 bg-white" /> built in, not run live yet</span>
        </p>
      </div>
    </section>
  );
}

export function CmcUsage({ compact = false }: { compact?: boolean }) {
  const endpoints = Object.values(CMC_ENDPOINTS).length;
  return (
    <section className={compact ? "" : "mx-auto max-w-6xl px-4 py-14 sm:px-6"} aria-labelledby="built-on-cmc">
      <div className="max-w-3xl">
        <h2 id="built-on-cmc" className={compact ? "text-xl font-semibold text-ink" : "text-3xl font-bold tracking-tight text-ink"}>
          Built on CoinMarketCap
        </h2>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
          Sandora runs on CoinMarketCap&apos;s platform: {endpoints} API endpoints for data, CoinMarketCap as the reference every answer is checked against, and its
          AI-agent features (official Skills, its MCP server and x402 payments). Here is each part and what it is for.
        </p>
      </div>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PARTS.map((p) => (
          <li key={p.title} className="flex flex-col rounded-2xl border border-line bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">{p.icon}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${p.status === "live" ? "bg-ok-bg text-ok" : "bg-surface-2 text-muted"}`}>
                {p.status === "live" ? "Ran on live data" : "Built in, not run live yet"}
              </span>
            </div>
            <h3 className="mt-3 font-semibold text-ink">{p.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-2">{p.text}</p>
            {p.note && <p className="mt-2 text-xs text-muted">{p.note}</p>}
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-muted">Market data provided by CoinMarketCap. Sandora is an independent project and is not affiliated with or endorsed by CoinMarketCap.</p>
    </section>
  );
}
