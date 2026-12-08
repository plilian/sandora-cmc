import { CmcStrip } from "@/components/cmc-usage";
import Link from "next/link";
import { ArrowRight, BarChart3, FileCheck2, MessageSquareMore, Network, ShieldCheck, TrendingUp } from "lucide-react";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { loadListings } from "@/lib/registry/listings";
import { listWorkflows } from "@/lib/orchestrator/workflows";
import { WorkspaceHero } from "@/components/workspace-hero";
import { StatusPill, TypeBadge } from "@/components/ui";
import { formatUsd } from "@/lib/money";
import { config } from "@/lib/config";

export default async function HomePage() {
  const user = await currentUser();
  const db = await getDb();
  const records = await loadListings(db, { activeOnly: true });
  const byId = (id: string) => records.find((r) => r.listing.id === id);
  const featured = ["marketdna", "tokenguard", "fundingpilot"].map(byId).filter((r): r is NonNullable<typeof r> => !!r);
  const ex = (id: string) => {
    const r = byId(id);
    return r ? { id, name: r.listing.name, type: r.listing.type, priceAtomic: r.version.priceAtomic.toString() } : undefined;
  };
  const recent = user ? await listWorkflows(user.id, 5) : [];

  return (
    <>
      <WorkspaceHero signedIn={!!user} guestEnabled={config().demo.guestEnabled} example={{ portfolio: ex("portfolio-analyst"), funding: ex("fundingpilot") }} />

      {recent.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pb-10 sm:px-6" aria-labelledby="recent">
          <div className="flex items-center justify-between">
            <h2 id="recent" className="text-sm font-semibold uppercase tracking-wide text-subtle">Your recent runs</h2>
            <Link href="/activity" className="text-sm font-medium text-brand-600">All activity</Link>
          </div>
          <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
            {recent.map((w) => (
              <li key={w.id}>
                <Link href={`/runs/${w.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-surface">
                  <span className="truncate text-sm text-ink">{w.query}</span>
                  <StatusPill status={w.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section id="how-it-works" className="border-y border-line bg-surface/60">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-3 md:divide-x md:divide-line">
          <Step n={1} icon={<MessageSquareMore className="size-7" />} title="Ask anything about crypto" text="Type your question in plain language — no commands, no complexity." />
          <Step n={2} icon={<Network className="size-7" />} title="Get the right agents" text="The Master Agent selects the best tools and agents for your task — and only as many as it needs." />
          <Step n={3} icon={<FileCheck2 className="size-7" />} title="Review cost & results" text="See the estimated cost upfront, then get a validated result with evidence and a receipt." />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6" aria-labelledby="find">
        <div className="flex items-end justify-between gap-4">
          <h2 id="find" className="text-3xl font-bold tracking-tight text-ink">Find an agent for the job</h2>
          <Link href="/marketplace" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[15px] font-semibold text-brand-600">
            Browse marketplace <ArrowRight className="size-4" />
          </Link>
        </div>
        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {featured.map((r) => (
            <Link key={r.listing.id} href={`/marketplace/${r.listing.id}`} className="group flex flex-col rounded-2xl border border-line bg-white p-5 transition-shadow hover:shadow-[0_8px_30px_rgba(16,24,40,0.07)]">
              <div className="flex items-center gap-4">
                <span className={`flex size-14 items-center justify-center rounded-2xl ${r.listing.type === "agent" ? "bg-agent-bg text-agent" : "bg-tool-bg text-tool"}`}>
                  {r.listing.id === "marketdna" ? <BarChart3 className="size-7" /> : r.listing.id === "tokenguard" ? <ShieldCheck className="size-7" /> : <TrendingUp className="size-7" />}
                </span>
                <div>
                  <div className="text-xl font-semibold text-ink">{r.listing.name}</div>
                  <TypeBadge type={r.listing.type} />
                </div>
              </div>
              <p className="mt-4 line-clamp-3 flex-1 text-[15px] leading-relaxed text-ink-2">{r.listing.description}</p>
              <div className="mt-4 flex items-center justify-between border-t border-line pt-4">
                <span className="text-sm text-muted">
                  From <span className="text-base font-semibold text-ink">{formatUsd(r.version.priceAtomic)} / run</span>
                </span>
                <ArrowRight className="size-5 text-brand-600 transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      <CmcStrip />

      <section className="bg-brand-50/70">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-2">
          <div>
            <h2 className="text-4xl font-extrabold leading-tight tracking-tight text-ink">
              Build an agent.
              <br />
              Earn per run.
            </h2>
            <p className="mt-4 max-w-md text-lg text-ink-2">Create specialized agents and tools, publish them to the marketplace after mandatory benchmarks, and earn every time someone runs them.</p>
            <Link href="/studio" className="mt-6 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-6 py-3 text-base font-semibold text-white hover:bg-brand-700">
              Create an agent <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="rounded-2xl border border-line bg-white p-6 shadow-sm">
            <div className="font-semibold text-ink">New tool</div>
            <dl className="mt-4 space-y-3 text-sm">
              <Row label="Template">Metric screener (deterministic)</Row>
              <Row label="Uses tools">CoinMarketCap quotes via the Sandora gateway</Row>
              <Row label="Checks">Schema, policy, CMC benchmark accuracy</Row>
              <Row label="Price per run">$0.03 / run · 90% to you</Row>
            </dl>
            <div className="mt-5 flex justify-end">
              <Link href="/studio/new?template=metric_screener" className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700">
                Start from this template
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function Step({ n, icon, title, text }: { n: number; icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="flex gap-4 md:px-6 first:md:pl-0">
      <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">{icon}</span>
      <div>
        <div className="text-lg font-semibold text-ink">
          {n}. {title}
        </div>
        <p className="mt-1 text-[15px] leading-relaxed text-ink-2">{text}</p>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-3">
      <dt className="text-ink-2">{label}</dt>
      <dd className="rounded-lg border border-line px-3 py-2 text-ink">{children}</dd>
    </div>
  );
}
