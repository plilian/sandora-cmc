"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Bot, Plus, Sparkles } from "lucide-react";
import { api, usd, when } from "@/lib/client";
import { SAMPLE_QUESTIONS } from "@/lib/samples";
import { Button, ButtonLink, Card, Notice, Select, Spinner, Stat, StatusPill, Textarea, TypeBadge } from "@/components/ui";
import { ConnectYourAi } from "@/components/connect-ai";
import { DeleteListing } from "@/components/my-agents";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The signed-in home: ask, see recent runs, manage your agents, connect your AI, and keep an eye on spending. */
export function Dashboard({ name, guest }: { name: string; guest: boolean }) {
  const [runs, setRuns] = useState<Any[] | null>(null);
  const [wallet, setWallet] = useState<Any | null>(null);
  const [agents, setAgents] = useState<Any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadRuns = useCallback(() => api<{ workflows: Any[] }>("/api/workflows").then((r) => setRuns(r.workflows)), []);
  const loadAgents = useCallback(() => api<{ listings: Any[] }>("/api/me/listings").then((r) => setAgents(r.listings)), []);
  useEffect(() => {
    Promise.all([loadRuns(), loadAgents(), api<Any>("/api/wallet").then(setWallet)]).catch((e) => setErr((e as Error).message));
  }, [loadRuns, loadAgents]);

  const first = name.split(/\s+/)[0] || "there";
  const balance = wallet?.wallet ? BigInt(wallet.wallet.balanceAtomic ?? "0") - BigInt(wallet.wallet.reservedAtomic ?? "0") : null;
  const spent = runs?.reduce((t, r) => t + Number(r.actual?.totalAtomic ?? 0), 0) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-ink">Welcome back, {first}</h1>
          <p className="mt-1 text-sm text-muted">Ask a question, follow your runs, manage your agents and connect your own AI, all in one place.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink variant="secondary" href="/marketplace">Browse agents</ButtonLink>
          <ButtonLink href="/studio/new">
            <Plus className="size-4" /> Create an agent
          </ButtonLink>
        </div>
      </div>

      {guest && (
        <Notice title="You are using a demo session">
          Everything works with simulated credit. <Link href="/signup" className="font-medium text-brand-600 hover:underline">Create a full account</Link> to keep your runs, agents and keys.
        </Notice>
      )}
      {err && <Notice tone="bad">{err}</Notice>}

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Credit available" value={balance === null ? "—" : usd(balance)} hint={wallet?.paymentMode === "simulated" ? "simulated payments" : wallet?.network} />
        <Stat label="Runs" value={runs === null ? "—" : runs.length} hint={runs ? `${runs.filter((r) => r.status === "completed").length} completed` : undefined} />
        <Stat label="Spent" value={spent === null ? "—" : usd(spent)} hint="charged only for validated results" />
        <Stat label="Your agents" value={agents === null ? "—" : agents.length} hint={agents ? `${agents.filter((a) => a.listing.status === "approved").length} published` : undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <AskCard />
        <RecentRuns runs={runs} />
      </div>

      <MyAgentsCard agents={agents} reload={() => void loadAgents()} />
      <ConnectYourAi compact />
      <LimitsCard policy={wallet?.policy} />
    </div>
  );
}

function AskCard() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [budget, setBudget] = useState("1");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (text.trim().length < 3) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ id: string }>("/api/workflows", { method: "POST", json: { query: text.trim(), preference: "balanced", budgetUsd: budget } });
      router.push(`/runs/${r.id}`);
    } catch (x) {
      setErr((x as Error).message);
      setBusy(false);
    }
  }
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <Sparkles className="size-5 text-brand-600" />
        <h2 className="text-lg font-semibold text-ink">Ask anything about crypto</h2>
      </div>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <Textarea aria-label="Your question" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: compare BTC and ETH funding rates across exchanges" />
        <div className="flex flex-wrap gap-2">
          {SAMPLE_QUESTIONS.map((q) => (
            <button key={q.id} type="button" onClick={() => setText(q.query)} className="rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-brand-500 hover:text-brand-700">
              {q.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            Budget
            <Select aria-label="Budget" value={budget} onChange={(e) => setBudget(e.target.value)} className="w-28">
              {["0.25", "0.5", "1", "2", "5"].map((b) => (
                <option key={b} value={b}>{`$${b}`}</option>
              ))}
            </Select>
          </label>
          <Button type="submit" disabled={busy || text.trim().length < 3}>
            {busy ? <Spinner /> : null} Get analysis <ArrowRight className="size-4" />
          </Button>
        </div>
        <p className="text-xs text-muted">You see the plan and its price before anything runs.</p>
        {err && <Notice tone="bad">{err}</Notice>}
      </form>
    </Card>
  );
}

function RecentRuns({ runs }: { runs: Any[] | null }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-ink">Recent runs</h2>
        <Link href="/activity" className="text-sm font-medium text-brand-600 hover:underline">See all</Link>
      </div>
      {runs === null ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-muted">
          <Spinner /> Loading…
        </div>
      ) : runs.length === 0 ? (
        <p className="mt-4 text-sm text-muted">No runs yet. Ask your first question on the left.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {runs.slice(0, 6).map((r) => (
            <li key={r.id}>
              <Link href={`/runs/${r.id}`} className="flex items-start justify-between gap-3 py-2.5 hover:text-brand-700">
                <span className="min-w-0">
                  <span className="line-clamp-1 text-sm font-medium text-ink">{r.query}</span>
                  <span className="text-xs text-muted">{when(r.createdAt)}{r.origin === "api" ? " · from your AI" : ""}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <StatusPill status={r.status} />
                  <span className="text-xs text-muted tabular">{r.actual?.totalAtomic ? usd(r.actual.totalAtomic) : r.estimate?.totalAtomic ? `est. ${usd(r.estimate.totalAtomic)}` : ""}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function MyAgentsCard({ agents, reload }: { agents: Any[] | null; reload: () => void }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="size-5 text-agent" />
          <h2 className="text-lg font-semibold text-ink">Your agents</h2>
        </div>
        <div className="flex gap-2">
          <ButtonLink size="sm" variant="secondary" href="/my-agents">Earnings &amp; details</ButtonLink>
          <ButtonLink size="sm" href="/studio/new">
            <Plus className="size-4" /> New
          </ButtonLink>
        </div>
      </div>
      {agents === null ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-muted">
          <Spinner /> Loading…
        </div>
      ) : agents.length === 0 ? (
        <p className="mt-4 text-sm text-muted">
          You have not built an agent yet. Build one in Agent Studio: on your own model account, from a template, or by connecting your own endpoint. Users pay per run and you keep 90%.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {agents.map((a) => (
            <li key={a.listing.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/studio/${a.listing.id}`} className="font-medium text-ink hover:text-brand-600">{a.listing.name}</Link>
                  <TypeBadge type={a.listing.type} />
                  <StatusPill status={a.listing.status} />
                </div>
                <div className="text-xs text-muted">
                  {a.executions} paid run(s) · revenue {usd(a.revenueAtomic)}
                  {a.listing.statusReason ? ` · ${a.listing.statusReason}` : ""}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <ButtonLink size="sm" variant="secondary" href={`/studio/${a.listing.id}`}>Edit</ButtonLink>
                {a.listing.status === "draft" && <ButtonLink size="sm" href={`/studio/${a.listing.id}?tab=publish`}>Test &amp; publish</ButtonLink>}
                <DeleteListing listing={a.listing} onDone={reload} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function LimitsCard({ policy }: { policy: Any | null | undefined }) {
  if (!policy) return null;
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink">Spending limits</h2>
        <ButtonLink size="sm" variant="secondary" href="/activity?tab=wallet">Change limits</ButtonLink>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        <Stat label="Runs start on their own below" value={policy.requireApprovalAlways ? "never" : usd(policy.autoApproveBelowAtomic)} hint={policy.requireApprovalAlways ? "you approve every run" : "above this, you approve"} />
        <Stat label="Most per run" value={usd(policy.maxPerWorkflowAtomic)} />
        <Stat label="Most per step" value={usd(policy.maxPerTaskAtomic)} />
        <Stat label="Most per day" value={usd(policy.dailyLimitAtomic)} />
      </div>
    </Card>
  );
}
