"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { AlertTriangle, ArrowRight, Bot, CheckCircle2, CircleDashed, Database, GitBranch, Loader2, Receipt, ShieldCheck, Sparkles, Wrench, XCircle } from "lucide-react";
import { api, fmtValue, ms, refNumber, usd, when } from "@/lib/client";
import { Badge, Button, Card, Input, Notice, Spinner, StatusPill, Table } from "@/components/ui";
import { ModelFallbackNotice, type ModelStatus } from "@/components/model-fallback";

/* Loosely-typed trace shapes (the API is the source of truth). */
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TERMINAL = new Set(["completed", "partial", "failed", "rejected", "cancelled", "needs_input", "awaiting_approval"]);
const MODE_LABEL: Record<string, string> = { direct: "Direct CMC tools", single: "Specialized listing", multi: "Multi-agent workflow" };

export function RunView({ id }: { id: string }) {
  const [trace, setTrace] = useState<Any | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped after an action (approve, cancel): polling stops at "awaiting_approval", so it must start again,
  // or a run that is still executing when the first reload answers would never refresh.
  const [pollRound, setPollRound] = useState(0);

  const load = useCallback(async () => {
    try {
      const t = await api<Any>(`/api/workflows/${id}`);
      setTrace(t);
      setError(null);
      return t;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }, [id]);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const t = await load();
      if (stop) return;
      if (!t || !TERMINAL.has(t.workflow.status)) timer = setTimeout(tick, 1200);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [load, pollRound]);
  const reload = useCallback(async () => {
    await load();
    setPollRound((n) => n + 1);
  }, [load]);

  if (error && !trace) return <Notice tone="bad" title="Could not load this run">{error}</Notice>;
  if (!trace)
    return (
      <div className="flex items-center gap-2 py-20 text-muted">
        <Spinner /> Loading run…
      </div>
    );

  const w = trace.workflow;
  const plan = w.plan as Any | null;
  const result = w.result as Any | null;
  const fixture = result?.dataSource === "fixture" || result?.dataSource === "mixed" || plan?.estimate?.dataAccess?.includes("fixtures");

  return (
    <div className="space-y-6">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
          <StatusPill status={w.status} />
          {w.mode && <Badge tone="brand">{MODE_LABEL[w.mode] ?? w.mode}</Badge>}
          {result?.dataSource === "live" && <Badge tone="ok">Live CoinMarketCap data</Badge>}
          {fixture && <Badge tone="warn">Development fixtures</Badge>}
          <span>{when(w.createdAt)}</span>
          <span aria-hidden>·</span>
          <span>Orchestrator: {w.planner ?? "—"}</span>
        </div>
        <h1 className="mt-2 text-2xl font-bold leading-snug tracking-tight text-ink sm:text-[1.7rem]">{w.query}</h1>
      </div>

      {fixture && (
        <Notice tone="warn" title="Development fixture data">
          No CoinMarketCap credentials are configured on this instance, so market figures are illustrative fixtures — not live market data. Validation, routing and payments run exactly as they would on live data.
        </Notice>
      )}

      {(plan?.modelStatus as ModelStatus | undefined)?.mode === "rules_fallback" && <ModelFallbackNotice key={w.id} workflow={w as { id: string; query: string; preference: string; budgetAtomic: string }} status={plan!.modelStatus as ModelStatus} />}

      <StatusPanel trace={trace} reload={reload} />
      {result && <ResultPanel result={result} />}
      {plan && <PlanPanel trace={trace} />}
      {plan && <CostPanel trace={trace} />}
      <TracePanel trace={trace} />
      <RunActions trace={trace} />
    </div>
  );
}

/* ───────────────────────── status / approval ───────────────────────── */

function StatusPanel({ trace, reload }: { trace: Any; reload: () => Promise<unknown> }) {
  const router = useRouter();
  const w = trace.workflow;
  const plan = w.plan as Any | null;
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [budget, setBudget] = useState("");
  const [refine, setRefine] = useState(w.query);
  const overLimit = /per-workflow/.test(w.statusReason ?? "");

  async function act(path: string, body?: unknown) {
    setBusy(true);
    setErr(null);
    try {
      await api(path, { method: "POST", json: body ?? {} });
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function replan(query: string, budgetUsd: string) {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ id: string }>("/api/workflows", { method: "POST", json: { query, preference: w.preference, budgetUsd } });
      router.push(`/runs/${r.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  if (w.status === "awaiting_approval" && plan) {
    const est = plan.estimate;
    return (
      <Card className="border-brand-200 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold uppercase tracking-wide text-brand-700">Approval required</div>
            <div className="mt-1 text-sm text-ink-2">{w.statusReason}</div>
            <div className="mt-3 flex flex-wrap gap-6 text-sm">
              <span>
                Estimated <span className="ml-1 text-xl font-bold text-ink tabular">{usd(est.totalAtomic)}</span>
              </span>
              {est.maxAtomic !== est.totalAtomic && (
                <span>
                  Maximum with fallbacks <span className="ml-1 font-semibold text-ink tabular">{usd(est.maxAtomic)}</span>
                </span>
              )}
              <span>
                Budget <span className="ml-1 font-semibold text-ink tabular">{usd(w.budgetAtomic)}</span>
              </span>
            </div>
            {overLimit && (
              <label className="mt-3 flex items-center gap-2 text-sm text-ink-2">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="size-4" />
                I approve exceeding my per-workflow spending limit for this run.
              </label>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => act(`/api/workflows/${w.id}/cancel`)}>
              Cancel
            </Button>
            <Button disabled={busy || (overLimit && !ack)} onClick={() => act(`/api/workflows/${w.id}/approve`, { acknowledgeOverLimit: ack })}>
              {busy && <Spinner />} Approve &amp; run
            </Button>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted">Nothing is charged until each step delivers an output that passes validation. Unused budget is released when the run ends.</p>
        {err && <Notice tone="bad" className="mt-3">{err}</Notice>}
      </Card>
    );
  }

  if (w.status === "rejected") {
    const isBudget = /budget|limit/i.test(w.statusReason ?? "");
    return (
      <Card className="border-bad/25 p-5">
        <div className="flex items-start gap-3">
          <XCircle className="mt-0.5 size-5 shrink-0 text-bad" />
          <div className="flex-1">
            <div className="font-semibold text-ink">Plan rejected before execution</div>
            <p className="mt-1 text-sm text-ink-2">{w.statusReason}</p>
            <p className="mt-1 text-xs text-muted">No agents ran and nothing was charged.</p>
            {isBudget && (
              <form
                className="mt-3 flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void replan(w.query, budget);
                }}
              >
                <Input aria-label="New budget in USDC" placeholder="New budget, e.g. 1" value={budget} onChange={(e) => setBudget(e.target.value)} className="w-48" inputMode="decimal" />
                <Button type="submit" variant="secondary" disabled={busy || !budget}>
                  Re-plan with this budget
                </Button>
              </form>
            )}
            {err && <Notice tone="bad" className="mt-3">{err}</Notice>}
          </div>
        </div>
      </Card>
    );
  }

  if (w.status === "needs_input") {
    return (
      <Card className="border-warn/30 p-5">
        <div className="font-semibold text-ink">More information needed</div>
        <p className="mt-1 text-sm text-ink-2">{w.statusReason}</p>
        <form
          className="mt-3 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void replan(refine, (Number(w.budgetAtomic) / 1e6).toString());
          }}
        >
          <Input value={refine} onChange={(e) => setRefine(e.target.value)} aria-label="Refined request" />
          <Button type="submit" disabled={busy}>
            Re-plan
          </Button>
        </form>
        {err && <Notice tone="bad" className="mt-3">{err}</Notice>}
      </Card>
    );
  }

  if (w.status === "approved" || w.status === "running" || w.status === "planning") {
    const elapsed = w.startedAt && w.heartbeatAt ? new Date(w.heartbeatAt).getTime() - new Date(w.startedAt).getTime() : 0;
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 font-semibold text-ink">
          <Loader2 className="size-5 animate-spin text-brand-600" /> {w.status === "planning" ? "Planning…" : "Executing plan"}
          {elapsed > 0 && <span className="text-sm font-normal text-muted">· {ms(elapsed)}</span>}
        </div>
        <ul className="mt-3 space-y-2">
          {trace.steps.map((s: Any) => (
            <li key={s.key} className="flex items-center gap-2 text-sm">
              <StepIcon status={s.status} />
              <span className="text-ink-2">{s.title}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">You can leave this page — the run continues on the server and will be here when you come back.</p>
      </Card>
    );
  }

  if (w.status === "failed") {
    return <Notice tone="bad" title="Run failed">{w.statusReason ?? "No validated result could be produced."} Unused budget was released; failed steps were not charged.</Notice>;
  }
  if (w.status === "cancelled") return <Notice title="Cancelled">This run was cancelled before execution. Nothing was charged.</Notice>;
  return null;
}

function StepIcon({ status }: { status: string }) {
  if (status === "succeeded") return <CheckCircle2 className="size-4 text-ok" aria-label="succeeded" />;
  if (status === "failed") return <XCircle className="size-4 text-bad" aria-label="failed" />;
  if (status === "running") return <Loader2 className="size-4 animate-spin text-brand-600" aria-label="running" />;
  if (status === "skipped") return <CircleDashed className="size-4 text-subtle" aria-label="skipped" />;
  return <CircleDashed className="size-4 text-subtle" aria-label="pending" />;
}

/* ───────────────────────── result ───────────────────────── */

const V_TONE: Record<string, "ok" | "warn" | "bad" | "neutral"> = { verified: "ok", partially_verified: "warn", contradicted: "bad", stale: "warn", unverifiable: "neutral", validation_unavailable: "neutral" };

function ResultPanel({ result }: { result: Any }) {
  return (
    <section aria-labelledby="result-h" className="space-y-4">
      <Card className="p-5 sm:p-6">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-brand-700">
          <Sparkles className="size-4" /> {result.generatedBy}
        </div>
        <h2 id="result-h" className="mt-2 text-xl font-bold text-ink">{result.headline}</h2>
        <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{result.summary}</p>
        {Object.keys(result.validationTotals ?? {}).length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {Object.entries(result.validationTotals).map(([k, v]) => (
              <Badge key={k} tone={V_TONE[k] ?? "neutral"}>
                {String(v)} {k.replace(/_/g, " ")}
              </Badge>
            ))}
          </div>
        )}
        {(result.assumptions?.length > 0 || result.unavailable?.length > 0 || result.limitations?.length > 0) && (
          <div className="mt-4 space-y-2">
            {result.assumptions?.map((a: string) => (
              <Notice key={a} tone="info">Assumption: {a}</Notice>
            ))}
            {result.unavailable?.map((a: string) => (
              <Notice key={a} tone="warn">Unavailable: {a}</Notice>
            ))}
            {result.limitations?.map((a: string) => (
              <Notice key={a} tone="warn">{a}</Notice>
            ))}
          </div>
        )}
        <p className="mt-4 text-xs text-muted">{result.attribution}</p>
      </Card>

      {result.direct && result.direct.rows.length > 0 && (
        <Table
          columns={["Asset", "Price", "24h", "7d", "24h volume", "Market cap", "Updated"]}
          rows={result.direct.rows.map((r: Any) => [
            <span key="a" className="font-semibold text-ink">{r.symbol} <span className="font-normal text-muted">#{r.cmcId}</span></span>,
            fmtValue(r.price, "USD"),
            r.change24h === null ? "—" : `${r.change24h.toFixed(2)}%`,
            r.change7d === null ? "—" : `${r.change7d.toFixed(2)}%`,
            fmtValue(r.volume24h, "USD"),
            fmtValue(r.marketCap, "USD"),
            when(r.lastUpdated),
          ])}
        />
      )}

      {result.claimChecks && (
        <Table
          columns={["Claim", "Verdict", "CoinMarketCap reference", "Reason"]}
          rows={result.claimChecks.map((c: Any) => [
            `${c.symbol} ${c.metric.replace(/_/g, " ")} = ${c.claimed.toLocaleString("en-US")} ${c.unit}`,
            <Badge key="v" tone={V_TONE[c.validation.status]}>{c.validation.status.replace(/_/g, " ")}</Badge>,
            c.validation.referenceValue ? `${refNumber(Number(c.validation.referenceValue))} (${when(c.validation.referenceTimestamp)})` : "—",
            c.validation.reason,
          ])}
        />
      )}

      {result.sections?.map((s: Any) => <SectionCard key={`${s.stepKey}-${s.listingId}-${s.status}`} s={s} />)}
    </section>
  );
}

function SectionCard({ s }: { s: Any }) {
  const facts = s.claims.filter((c: Any) => c.validation);
  const contradicted = facts.filter((c: Any) => c.validation.status === "contradicted");
  return (
    <Card className={clsx("p-5 sm:p-6", s.status === "rejected" && "border-bad/30 bg-bad-bg/20")}>
      <div className="flex flex-wrap items-center gap-2">
        {s.type === "agent" ? <Bot className="size-5 text-agent" /> : <Wrench className="size-5 text-tool" />}
        <Link href={`/marketplace/${s.listingId}`} className="text-lg font-semibold text-ink hover:text-brand-600">{s.name}</Link>
        <StatusPill status={s.status} />
        {s.charged ? <Badge tone="neutral">charged</Badge> : <Badge tone="neutral">not charged</Badge>}
      </div>
      {s.note && <p className="mt-2 text-sm text-bad">{s.note}</p>}
      <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{s.summary}</p>

      {s.tables?.map((t: Any) => (
        <div key={t.title} className="mt-4">
          <div className="mb-2 text-sm font-semibold text-ink">{t.title}</div>
          <Table columns={t.columns} rows={t.rows.map((r: Any[]) => r.map((c) => (c === null ? "—" : String(c))))} />
          {t.note && <p className="mt-1 text-xs text-muted">{t.note}</p>}
        </div>
      ))}

      {s.conclusions?.length > 0 && (
        <div className="mt-5">
          <div className="text-sm font-semibold text-ink">Interpretations, assumptions &amp; forecasts</div>
          <p className="text-xs text-muted">Not facts — reasoning over the verified data below. Each item lists the claims it relies on.</p>
          <ul className="mt-2 space-y-2">
            {s.conclusions.map((c: Any) => (
              <li key={c.id} className={clsx("rounded-xl border px-3 py-2 text-sm", c.flagged ? "border-bad/30 bg-bad-bg/40" : "border-line")}>
                <Badge tone={c.kind === "assumption" ? "warn" : c.kind === "forecast" ? "brand" : "neutral"}>{c.kind}</Badge> <span className="text-ink-2">{c.text}</span>
                {c.basedOn?.length > 0 && <span className="ml-1 text-xs text-subtle">[{c.basedOn.join(", ")}]</span>}
                {c.flagged && <div className="mt-1 text-xs font-medium text-bad">{c.flagged} — excluded from the conclusion</div>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {facts.length > 0 && (
        <details className="mt-5 rounded-xl border border-line" open={contradicted.length > 0}>
          <summary className="flex items-center justify-between px-4 py-3 text-sm font-semibold text-ink">
            <span className="flex items-center gap-2"><ShieldCheck className="size-4 text-ok" /> Factual claims validated against CoinMarketCap ({facts.length})</span>
            {contradicted.length > 0 && <Badge tone="bad">{contradicted.length} contradicted</Badge>}
          </summary>
          <div className="border-t border-line p-3">
            <Table
              columns={["ID", "Claim", "Value", "Verdict", "CMC reference", "Source time", "Detail"]}
              rows={facts.map((c: Any) => [
                c.id,
                c.label ?? `${c.asset?.symbol ?? ""} ${c.metric}`,
                fmtValue(c.value, c.unit),
                <Badge key="v" tone={V_TONE[c.validation.status]}>{c.validation.status.replace(/_/g, " ")}</Badge>,
                c.validation.referenceValue ? fmtValue(Number(c.validation.referenceValue), c.unit) : "—",
                when(c.sourceTimestamp),
                c.validation.reason,
              ])}
            />
          </div>
        </details>
      )}
      {s.limitations?.length > 0 && (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-muted">
          {s.limitations.map((l: string) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ───────────────────────── plan ───────────────────────── */

function PlanPanel({ trace }: { trace: Any }) {
  const plan = trace.workflow.plan;
  const stepRows: Any[] = trace.steps;
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <GitBranch className="size-5 text-brand-600" />
        <h2 className="text-lg font-semibold text-ink">Execution plan</h2>
        <Badge tone="brand">{MODE_LABEL[plan.mode] ?? plan.mode}</Badge>
      </div>
      <ol className="mt-4 space-y-3">
        {plan.steps.map((s: Any) => {
          const row = stepRows.find((r) => r.key === s.key);
          return (
            <li key={s.key} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-xs text-ink-2">{s.key}</span>
                {s.kind === "cmc" ? <Database className="size-4 text-brand-600" /> : s.kind === "listing" ? <Bot className="size-4 text-agent" /> : s.kind === "validation" ? <ShieldCheck className="size-4 text-ok" /> : <Sparkles className="size-4 text-brand-600" />}
                <span className="font-medium text-ink">{s.title}</span>
                {row && <StatusPill status={row.status} />}
                {s.dependsOn.length > 0 && <span className="text-xs text-muted">after {s.dependsOn.join(", ")}</span>}
                {BigInt(s.estimatedCostAtomic) > 0n && <span className="ml-auto text-sm font-semibold tabular text-ink">{usd(s.estimatedCostAtomic)}</span>}
              </div>
              {s.selection && (
                <div className="mt-2 space-y-2 text-sm">
                  <p className="text-ink-2">{s.selection.reason}</p>
                  <ScoreBars scores={s.selection.scores} />
                  {s.selection.alternatives.length > 0 && (
                    <p className="text-xs text-muted">
                      Fallbacks considered: {s.selection.alternatives.map((a: Any) => `${a.name} (score ${a.total.toFixed(2)}, ${usd(a.priceAtomic)})`).join(" · ")}
                    </p>
                  )}
                </div>
              )}
              {row?.error && <p className="mt-2 text-xs text-bad">{row.error}</p>}
            </li>
          );
        })}
      </ol>
      {plan.rejected?.length > 0 && (
        <details className="mt-4">
          <summary className="text-sm font-medium text-brand-600">Candidates rejected by hard constraints ({plan.rejected.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {plan.rejected.map((r: Any) => (
              <li key={r.listingId} className="text-ink-2">
                <span className="font-medium text-ink">{r.name}</span> — {r.reasons.join("; ")}
              </li>
            ))}
          </ul>
        </details>
      )}
      {(plan.warnings?.length > 0 || plan.assumptions?.length > 0) && (
        <div className="mt-4 space-y-2">
          {plan.warnings?.map((x: string) => (
            <div key={x} className="flex gap-2 text-sm text-warn">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {x}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function ScoreBars({ scores }: { scores: Record<string, number> }) {
  const keys = ["relevance", "quality", "cost", "latency", "validation", "freshness"];
  return (
    <div className="grid grid-cols-3 gap-x-4 gap-y-1 sm:grid-cols-6">
      {keys.map((k) => (
        <div key={k}>
          <div className="flex justify-between text-[11px] uppercase tracking-wide text-subtle">
            <span>{k}</span>
            <span className="tabular">{scores[k]?.toFixed(2)}</span>
          </div>
          <div className="mt-0.5 h-1.5 rounded-full bg-surface-2">
            <div className="h-1.5 rounded-full bg-brand-500" style={{ width: `${Math.round((scores[k] ?? 0) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ───────────────────────── cost & receipt ───────────────────────── */

function CostPanel({ trace }: { trace: Any }) {
  const w = trace.workflow;
  const est = w.plan.estimate;
  const actual = w.actual as Any | null;
  const receipt = trace.receipt as Any | null;
  const actualFor = (cat: string) => {
    if (!actual) return null;
    if (cat === "marketplace_service") return (BigInt(actual.serviceAtomic) - BigInt(actual.platformFeeAtomic)).toString();
    if (cat === "platform_fee") return actual.platformFeeAtomic;
    if (cat === "cmc_data") return actual.cmcDataAtomic;
    if (cat === "orchestration") return actual.orchestrationAtomic;
    return "0";
  };
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <Receipt className="size-5 text-brand-600" />
        <h2 className="text-lg font-semibold text-ink">Cost: estimated vs actual</h2>
        {receipt && (receipt.simulated ? <Badge tone="warn">Simulated payments — no funds moved</Badge> : <Badge tone="brand">{receipt.rail} · testnet</Badge>)}
      </div>
      <div className="mt-4">
        <Table
          columns={["Category", "Estimated", "Actual", "Note"]}
          rows={[
            ...est.lines.map((l: Any) => [l.label, usd(l.amountAtomic), actual ? usd(actualFor(l.category)) : "—", l.note ?? ""]),
            [<b key="t">Total</b>, <b key="e">{usd(est.totalAtomic)}</b>, <b key="a">{actual ? usd(actual.chargedTotalAtomic) : "—"}</b>, est.maxAtomic !== est.totalAtomic ? `Reserved up to ${usd(est.maxAtomic)} for fallbacks` : ""],
          ]}
        />
      </div>
      {receipt && (
        <div className="mt-5">
          <div className="mb-2 text-sm font-semibold text-ink">Payment receipt</div>
          <Table
            columns={["Item", "Amount", "Creator / platform", "Status", "Rail", "Transaction"]}
            rows={(receipt.lines as Any[]).map((l) => [
              l.description,
              usd(l.amount),
              l.category === "marketplace_service" ? `${usd(l.creatorShare)} / ${usd(l.platformFee)}` : "—",
              <StatusPill key="s" status={l.status} />,
              l.simulated ? "simulated" : l.rail,
              l.txHash ? (
                <a key="tx" className="font-mono text-xs text-brand-600 underline" href={`https://sepolia.basescan.org/tx/${l.txHash}`} target="_blank" rel="noreferrer">
                  {l.txHash.slice(0, 10)}…{l.onChainVerified ? " ✓" : ""}
                </a>
              ) : (
                <span key="n" className="text-xs text-muted">{l.failureReason ?? "—"}</span>
              ),
            ])}
            empty="No paid operations in this run."
          />
          <p className="mt-2 text-xs text-muted">
            Charged {usd(receipt.chargedTotalAtomic)} of {usd(receipt.estimatedTotalAtomic)} estimated{BigInt(receipt.refundedTotalAtomic) > 0n ? ` · refunded ${usd(receipt.refundedTotalAtomic)}` : ""}. Settlement policy: an authorization is settled only after the step&apos;s output passes validation; otherwise it is voided and nothing is charged.
          </p>
        </div>
      )}
    </Card>
  );
}

/* ───────────────────────── trace ───────────────────────── */

function TracePanel({ trace }: { trace: Any }) {
  const w = trace.workflow;
  const intent = w.intent as Any | null;
  const steps: Any[] = trace.steps;
  const duration = w.finishedAt && w.startedAt ? new Date(w.finishedAt).getTime() - new Date(w.startedAt).getTime() : null;
  const attempts = steps.flatMap((s) => (s.output?.attempts ?? []).map((a: Any, i: number) => ({ ...a, step: s.key, n: i + 1 })));
  return (
    <details className="rounded-2xl border border-line bg-white">
      <summary className="flex items-center justify-between px-5 py-4">
        <span className="text-lg font-semibold text-ink">Execution trace</span>
        <span className="text-sm text-muted">{trace.toolCalls.length} data calls · {trace.validations.length} validations · {duration !== null ? ms(duration) : "—"}</span>
      </summary>
      <div className="space-y-6 border-t border-line px-5 py-5">
        {intent && (
          <div>
            <h3 className="text-sm font-semibold text-ink">Interpreted intent</h3>
            <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-subtle">Kind</dt><dd className="text-ink">{intent.kind}</dd></div>
              <div><dt className="text-subtle">Capabilities</dt><dd className="text-ink">{intent.requiredCapabilities?.join(", ") || "none (direct tools)"}</dd></div>
              <div><dt className="text-subtle">Metrics</dt><dd className="text-ink">{intent.metrics?.join(", ") || "—"}</dd></div>
              <div><dt className="text-subtle">Summary</dt><dd className="text-ink">{intent.summary}</dd></div>
            </dl>
            {intent.resolution?.assets?.length > 0 && (
              <div className="mt-3">
                <Table
                  columns={["Asset", "CMC ID", "Kind", "Chain / contract", "Quantity"]}
                  rows={intent.resolution.assets.map((a: Any) => [a.symbol + (a.name ? ` (${a.name})` : ""), a.cmcId ?? "—", a.kind, a.contractAddress ? `${a.chain} ${a.contractAddress.slice(0, 10)}…` : "—", intent.resolution.holdings.find((h: Any) => h.assetKey === a.key)?.quantity ?? "—"])}
                />
              </div>
            )}
            {intent.resolution?.ambiguities?.map((a: string) => (
              <p key={a} className="mt-2 text-xs text-warn">{a}</p>
            ))}
          </div>
        )}
        <div>
          <h3 className="text-sm font-semibold text-ink">CoinMarketCap & data calls</h3>
          <Table
            className="mt-2"
            columns={["Time", "Provider", "Endpoint", "Result", "Cache", "Credits", "Latency", "Data timestamp"]}
            rows={trace.toolCalls.map((c: Any) => [
              when(c.createdAt),
              c.provider,
              <span key="e" className="font-mono text-xs">{c.endpoint}</span>,
              c.ok ? "ok" : <span key="x" className="text-bad">{c.errorCode ?? "error"}</span>,
              c.cacheHit ? "hit" : c.deduped ? "deduped" : "miss",
              c.creditCount,
              ms(c.latencyMs),
              when(c.sourceTimestamp),
            ])}
          />
        </div>
        {attempts.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-ink">Agent executions &amp; fallbacks</h3>
            <Table
              className="mt-2"
              columns={["Step", "Attempt", "Listing", "Outcome", "Validation", "Charged", "Error"]}
              rows={attempts.map((a: Any) => [a.step, a.n, a.listingId, <StatusPill key="s" status={a.status} />, a.validation ? Object.entries(a.validation.counts).filter(([, v]) => (v as number) > 0).map(([k, v]) => `${v} ${k}`).join(", ") : "—", a.charged ? "yes" : "no", a.error ?? ""])}
            />
          </div>
        )}
        <div>
          <h3 className="text-sm font-semibold text-ink">Payment intents</h3>
          <Table
            className="mt-2"
            columns={["Created", "Category", "Payee", "Amount", "Status", "Idempotency key"]}
            rows={trace.payments.map((p: Any) => [when(p.createdAt), p.category, p.payee, usd(p.amountAtomic), <StatusPill key="s" status={p.status} />, <span key="k" className="font-mono text-[11px]">{p.idempotencyKey}</span>])}
            empty="No payments were needed."
          />
        </div>
        <p className="text-xs text-muted">The trace shows structured decisions and evidence. Model reasoning, credentials and authentication headers are never recorded or displayed.</p>
      </div>
    </details>
  );
}

function RunActions({ trace }: { trace: Any }) {
  const router = useRouter();
  const w = trace.workflow;
  const [msg, setMsg] = useState<string | null>(null);
  const done = useMemo(() => ["completed", "partial", "failed"].includes(w.status), [w.status]);
  if (!done) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        onClick={async () => {
          const name = window.prompt("Name this workflow", w.query.slice(0, 60));
          if (!name) return;
          try {
            await api(`/api/workflows/${w.id}/save`, { method: "POST", json: { name } });
            setMsg("Saved — find it under Activity → Saved.");
          } catch (e) {
            setMsg((e as Error).message);
          }
        }}
      >
        Save workflow
      </Button>
      <Button
        variant="secondary"
        onClick={async () => {
          try {
            const r = await api<{ id: string }>("/api/workflows", { method: "POST", json: { query: w.query, preference: w.preference, budgetUsd: (Number(w.budgetAtomic) / 1e6).toString() } });
            router.push(`/runs/${r.id}`);
          } catch (e) {
            setMsg((e as Error).message);
          }
        }}
      >
        Run again <ArrowRight className="size-4" />
      </Button>
      {msg && <span className="text-sm text-muted">{msg}</span>}
    </div>
  );
}
