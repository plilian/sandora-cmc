"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { api, ms, usd, when } from "@/lib/client";
import { Badge, Button, Card, Input, Label, Notice, Spinner, Stat, StatusPill, Table, Textarea, TypeBadge } from "@/components/ui";
import { Evidence } from "@/components/marketplace";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const PLACEHOLDER: Record<string, string> = {
  marketdna: "How are BTC and SOL trading today? Include liquidations and funding.",
  tokenguard: "Check 0x6982508145454Ce325dDbE47a25d4ec3d2311933 on Ethereum",
  fundingpilot: "Compare ETH funding rates across exchanges",
  "portfolio-analyst": "Analyze my portfolio: 0.5 BTC, 4 ETH, 120 SOL",
  stableshield: "Are USDT and USDC holding their peg? Stress test -2% and -8%.",
};

export function ListingDetail({ id, signedIn }: { id: string; signedIn: boolean }) {
  const router = useRouter();
  const [d, setD] = useState<Any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [budget, setBudget] = useState("1");
  const [busy, setBusy] = useState(false);
  const [runErr, setRunErr] = useState<string | null>(null);

  useEffect(() => {
    api<Any>(`/api/listings/${id}`).then(setD).catch((e) => setError((e as Error).message));
  }, [id]);

  if (error) return <Notice tone="bad" title="Listing unavailable">{error}</Notice>;
  if (!d)
    return (
      <div className="flex items-center gap-2 py-20 text-muted">
        <Spinner /> Loading…
      </div>
    );
  const l = d.listing;
  const bench = d.benchmarks?.[0];
  const checks = bench?.checks as Any | undefined;

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!signedIn) {
      router.push(`/signin?next=/marketplace/${id}`);
      return;
    }
    setBusy(true);
    setRunErr(null);
    try {
      const r = await api<{ id: string }>(`/api/listings/${id}/run`, { method: "POST", json: { query: query || PLACEHOLDER[id] || l.description, budgetUsd: budget } });
      router.push(`/runs/${r.id}`);
    } catch (err) {
      setRunErr((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0 space-y-6">
        <div>
          <Link href="/marketplace" className="text-sm text-brand-600">← Marketplace</Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-bold tracking-tight text-ink">{l.name}</h1>
            <TypeBadge type={l.type} />
            {l.status !== "approved" && <StatusPill status={l.status} />}
          </div>
          <p className="mt-1 text-sm text-muted">
            by {l.creator}
            {l.firstParty && " · first-party"} · v{l.version} · {l.category} · published {when(l.publishedAt)}
          </p>
          {l.statusReason && <Notice tone="warn" className="mt-3">{l.statusReason}</Notice>}
          <p className="mt-4 text-[15px] leading-relaxed text-ink-2">{l.description}</p>
          <div className="mt-3">
            <Evidence l={l} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Price / run" value={usd(l.priceAtomic)} hint="incl. 10% platform fee" />
          <Stat label="Runs (real)" value={l.stats?.total ?? 0} hint={l.stats?.total ? `${l.stats.succeeded} validated` : "no runtime history yet"} />
          <Stat label="Avg latency" value={ms(l.stats?.avgLatencyMs ?? null)} hint={`expected ${ms(l.expectedLatencyMs)}`} />
          <Stat label="Contradicted claims" value={l.stats?.contradicted ?? 0} hint={`${l.stats?.validated ?? 0} validated claims`} />
        </div>

        <Card className="p-5">
          <h2 className="font-semibold text-ink">Capabilities &amp; data</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {l.capabilities.map((c: Any) => (
              <Badge key={c.id} tone="brand">{c.name}</Badge>
            ))}
          </div>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="font-medium text-ink">CoinMarketCap tools (via gateway)</dt>
              <dd className="mt-1 text-ink-2">{l.cmcTools.length ? l.cmcTools.map((t: Any) => t.label).join(", ") : "None — externally hosted agent brings its own data; its claims are still validated against CMC."}</dd>
            </div>
            <div>
              <dt className="font-medium text-ink">CMC Skills (pinned)</dt>
              <dd className="mt-1 text-ink-2">{l.skills.length ? l.skills.map((s: Any) => s.name).join(", ") : "—"}</dd>
            </div>
            <div>
              <dt className="font-medium text-ink">Permissions</dt>
              <dd className="mt-1 space-y-1 text-ink-2">
                {l.permissions.map((p: Any) => (
                  <div key={p.id}>• {p.label}</div>
                ))}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-ink">Execution</dt>
              <dd className="mt-1 text-ink-2">
                {l.executionKind === "builtin" ? "First-party service" : l.executionKind === "template" ? "Approved deterministic template" : l.executionKind === "llm" ? "AI agent on its creator's own model account, with gateway tools" : "Externally hosted (restricted adapter)"} · timeout {ms(l.limits.timeoutMs)} · max {l.limits.maxToolCalls} tool calls
                {l.supportedChains.length > 0 && ` · chains: ${l.supportedChains.join(", ")}`}
              </dd>
            </div>
          </dl>
          <details className="mt-4">
            <summary className="text-sm font-medium text-brand-600">Input &amp; output schemas (sandora.agent.v1)</summary>
            <div className="mt-2 grid gap-3 md:grid-cols-2">
              <pre className="overflow-auto rounded-xl bg-surface p-3 text-xs text-ink-2">{JSON.stringify(l.inputSchema, null, 2)}</pre>
              <pre className="overflow-auto rounded-xl bg-surface p-3 text-xs text-ink-2">{JSON.stringify(l.outputSchema, null, 2)}</pre>
            </div>
            <p className="mt-2 text-xs text-muted">
              Full JSON Schemas: <a className="text-brand-600" href="/api/protocol">/api/protocol</a>
            </p>
          </details>
        </Card>

        <Card className="p-5">
          <h2 className="font-semibold text-ink">Benchmark methodology &amp; results</h2>
          <p className="mt-1 text-sm text-ink-2">
            Each capability has a mandatory suite. Tasks run against the listing and every factual claim is validated against CoinMarketCap reference data fetched at run time — answers are never hardcoded. Listings that fail are not published.
          </p>
          {!bench ? (
            <p className="mt-3 text-sm text-muted">No benchmark run recorded for this version yet.</p>
          ) : (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <StatusPill status={bench.status} />
                <span className="text-ink-2">{bench.accuracy !== null ? `${Math.round(bench.accuracy * 100)}% claim accuracy` : "accuracy n/a"}</span>
                <span className="text-muted">avg {ms(bench.avgLatencyMs)} · {when(bench.finishedAt)}</span>
                {bench.dataSource === "fixture" && <Badge tone="warn">run on development fixtures</Badge>}
              </div>
              {checks?.tasks && (
                <Table
                  columns={["Suite / task", "Result", "Checks"]}
                  rows={checks.tasks.map((t: Any) => [
                    <span key="t"><span className="font-mono text-xs text-subtle">{t.suiteId}</span><br />{t.instruction}</span>,
                    <StatusPill key="s" status={t.status} />,
                    t.checks.map((c: Any) => `${c.passed ? "✓" : "✗"} ${c.detail}`).join(" · "),
                  ])}
                />
              )}
            </div>
          )}
        </Card>

        {d.versions?.length > 0 && (
          <Card className="p-5">
            <h2 className="font-semibold text-ink">Version history</h2>
            <Table
              className="mt-3"
              columns={["Version", "Status", "Published", "Price", "Runs"]}
              rows={d.versions.map((v: Any) => [v.version, <StatusPill key="s" status={v.status} />, when(v.publishedAt), usd(v.priceAtomic), v.stats?.total ?? 0])}
            />
            <p className="mt-2 text-xs text-muted">Reputation is tracked per version; historical runs stay linked to the exact version that produced them.</p>
          </Card>
        )}
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold text-ink">
            <Play className="size-4 text-brand-600" /> Run {l.name}
          </h2>
          {l.status !== "approved" ? (
            <p className="mt-2 text-sm text-muted">This listing is {l.status} and cannot run right now.</p>
          ) : (
            <form onSubmit={run} className="mt-3 space-y-3">
              <div>
                <Label htmlFor="q">Request</Label>
                <Textarea id="q" rows={4} placeholder={PLACEHOLDER[id] ?? "Describe the task"} value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="b" hint="USDC">Maximum budget</Label>
                <Input id="b" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} />
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Spinner />} {signedIn ? "Plan & review cost" : "Sign in to run"}
              </Button>
              <p className="text-xs text-muted">You will see the full cost breakdown and approve it before anything is charged.</p>
              {runErr && <Notice tone="bad">{runErr}</Notice>}
            </form>
          )}
        </Card>
        {l.payoutAddress && <p className="mt-3 break-all px-1 text-xs text-muted">Creator payout address: {l.payoutAddress}</p>}
      </aside>
    </div>
  );
}
