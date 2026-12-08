"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import clsx from "clsx";
import { FlaskConical, Rocket, Settings2, TestTube2 } from "lucide-react";
import { api, fmtValue, ms, usd, when } from "@/lib/client";
import { Badge, Button, Card, Input, Label, Notice, Spinner, StatusPill, Table, Textarea, TypeBadge } from "@/components/ui";
import { formFromManifest, ListingForm } from "@/components/listing-form";
import { DeleteListing } from "@/components/my-agents";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const V_TONE: Record<string, "ok" | "warn" | "bad" | "neutral"> = { verified: "ok", partially_verified: "warn", contradicted: "bad", stale: "warn", unverifiable: "neutral", validation_unavailable: "neutral" };

export function StudioWorkspace({ id }: { id: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState(params.get("tab") ?? "configure");
  const [state, setState] = useState<Any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api<Any>(`/api/studio/listings/${id}`)
        .then(setState)
        .catch((e) => setError((e as Error).message)),
    [id],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <Notice tone="bad" title="Cannot open listing">{error}</Notice>;
  if (!state)
    return (
      <div className="flex items-center gap-2 py-16 text-muted">
        <Spinner /> Loading…
      </div>
    );

  const l = state.listing;
  const latest = state.versions[0];
  const isDraft = latest?.status === "draft";
  const tabs = [
    { id: "configure", label: "Configure", icon: Settings2 },
    { id: "playground", label: "Playground", icon: TestTube2 },
    { id: "benchmarks", label: "Benchmarks", icon: FlaskConical },
    { id: "publish", label: "Publish & versions", icon: Rocket },
  ];

  return (
    <div>
      <Link href="/my-agents" className="text-sm text-brand-600">← My agents</Link>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{latest?.manifest?.name ?? l.name}</h1>
        <TypeBadge type={l.type} />
        <StatusPill status={l.status} />
        {latest && <Badge>v{latest.version} · {latest.status}</Badge>}
        <span className="ml-auto">
          <DeleteListing listing={l} onDone={() => router.push("/my-agents")} />
        </span>
      </div>
      <div className="mt-5 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              router.replace(`/studio/${id}?tab=${t.id}`, { scroll: false });
            }}
            className={clsx("-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium", tab === t.id ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink")}
          >
            <t.icon className="size-4" /> {t.label}
          </button>
        ))}
      </div>
      <div className="mt-6">
        {tab === "configure" &&
          (isDraft ? (
            <ListingForm key={latest.id} listingId={id} initial={formFromManifest(latest.manifest, latest.external, latest.modelKey)} onSaved={load} />
          ) : (
            <Notice title="Published versions are immutable">
              v{latest?.version} is live, so its configuration cannot change — historical runs stay tied to it. Create a new version to edit; the current version keeps serving until the new one passes benchmarks and is published.
              <div className="mt-3">
                <NewVersionButton id={id} onDone={load} />
              </div>
            </Notice>
          ))}
        {tab === "playground" && <Playground id={id} history={state.testHistory} />}
        {tab === "benchmarks" && <Benchmarks id={id} version={latest} onDone={load} />}
        {tab === "publish" && <Publish id={id} state={state} onDone={load} />}
      </div>
    </div>
  );
}

function NewVersionButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api(`/api/studio/listings/${id}/version`, { method: "POST" });
            onDone();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Create new version
      </Button>
      {err && <p className="mt-2 text-sm text-bad">{err}</p>}
    </>
  );
}

function Playground({ id, history }: { id: string; history: Any[] }) {
  const [query, setQuery] = useState("");
  const [holdings, setHoldings] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Any | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      setRes(await api<Any>(`/api/studio/listings/${id}/test`, { method: "POST", json: { query, holdings: holdings || undefined } }));
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card className="p-5">
          <form onSubmit={run} className="space-y-3">
            <div>
              <Label htmlFor="pq">Sample request</Label>
              <Textarea id="pq" rows={4} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Screen BTC, ETH and SOL for drawdowns" required minLength={3} />
            </div>
            <div>
              <Label htmlFor="ph" hint="optional">Holdings</Label>
              <Input id="ph" value={holdings} onChange={(e) => setHoldings(e.target.value)} placeholder="0.5 BTC, 4 ETH" />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy && <Spinner />} Run test
            </Button>
            <p className="text-xs text-muted">Playground runs execute the real version with real validation. They are free, are never charged to anyone, and do not count toward reputation.</p>
          </form>
        </Card>
        <Card className="p-5">
          <div className="text-sm font-semibold text-ink">Test history</div>
          <ul className="mt-2 space-y-1 text-sm">
            {history.length === 0 && <li className="text-muted">No tests yet.</li>}
            {history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2">
                <span className="text-muted">{when(h.startedAt)}</span>
                <span className="flex items-center gap-2">
                  {h.validationSummary?.counts && <span className="text-xs text-muted">{h.validationSummary.counts.verified} verified</span>}
                  <StatusPill status={h.status} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <div className="space-y-4">
        {err && <Notice tone="bad">{err}</Notice>}
        {!res && !err && <Card className="p-8 text-center text-sm text-muted">Run a test to see the structured output, validation report and live tool trace.</Card>}
        {res && (
          <>
            <Card className="p-5">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={res.status} />
                <span className="text-sm text-muted">{ms(res.latencyMs)} · {res.cost.toolCalls} tool calls</span>
                {res.usedFixtures && <Badge tone="warn">development fixtures</Badge>}
              </div>
              {res.error && <Notice tone="bad" className="mt-3">{res.error}</Notice>}
              {res.output && <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{res.output.summary}</p>}
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-line px-3 py-2 text-sm"><div className="text-xs text-subtle">Estimated (price)</div>{usd(res.cost.estimatedServiceAtomic)}</div>
                <div className="rounded-xl border border-line px-3 py-2 text-sm"><div className="text-xs text-subtle">Actual data cost</div>{usd(res.cost.actualDataAtomic)}</div>
                <div className="rounded-xl border border-line px-3 py-2 text-sm"><div className="text-xs text-subtle">Sandora model cost</div>{usd(res.cost.actualLlmAtomic)}</div>
              </div>
            </Card>
            {res.validation && (
              <Card className="p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">Validation report</span>
                  {res.validation.passed ? <Badge tone="ok">would be accepted</Badge> : <Badge tone="bad">would be rejected</Badge>}
                  {Object.entries(res.validation.counts).filter(([, v]) => (v as number) > 0).map(([k, v]) => (
                    <Badge key={k} tone={V_TONE[k]}>{String(v)} {k.replace(/_/g, " ")}</Badge>
                  ))}
                  <span className="text-xs text-muted">completeness {Math.round(res.validation.completeness * 100)}%</span>
                </div>
                {res.validation.policyViolations.length > 0 && <Notice tone="bad" className="mt-3">Policy: {res.validation.policyViolations.join(", ")}</Notice>}
                <Table
                  className="mt-3"
                  columns={["Claim", "Value", "Verdict", "Reference", "Reason"]}
                  rows={res.validation.claims.map((v: Any) => {
                    const c = res.output.claims.find((x: Any) => x.id === v.claimId);
                    return [c?.label ?? v.metric, fmtValue(c?.value, c?.unit), <Badge key="b" tone={V_TONE[v.status]}>{v.status.replace(/_/g, " ")}</Badge>, v.referenceValue ? fmtValue(Number(v.referenceValue), c?.unit) : "—", v.reason];
                  })}
                />
              </Card>
            )}
            {res.output?.tables?.map((t: Any) => (
              <Card key={t.title} className="p-5">
                <div className="mb-2 text-sm font-semibold text-ink">{t.title}</div>
                <Table columns={t.columns} rows={t.rows.map((r: Any[]) => r.map((c) => (c === null ? "—" : String(c))))} />
              </Card>
            ))}
            <Card className="p-5">
              <div className="text-sm font-semibold text-ink">Tool trace</div>
              <Table className="mt-2" columns={["Tool", "Endpoint", "Result", "Cache", "Data time"]} rows={res.trace.map((t: Any) => [t.tool, <span key="e" className="font-mono text-xs">{t.endpoint}</span>, t.ok ? "ok" : "error", t.cacheHit ? "hit" : "miss", when(t.sourceTimestamp)])} empty="No tool calls." />
              <details className="mt-3">
                <summary className="text-sm font-medium text-brand-600">Structured output (JSON)</summary>
                <pre className="mt-2 max-h-96 overflow-auto rounded-xl bg-surface p-3 text-xs">{JSON.stringify(res.output, null, 2)}</pre>
              </details>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

function Benchmarks({ id, version, onDone }: { id: string; version: Any; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const runs: Any[] = version?.benchmarks ?? [];
  const canRun = version?.status === "draft" || version?.status === "rejected";
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="font-semibold text-ink">Mandatory benchmarks for v{version?.version}</div>
            <p className="mt-1 text-sm text-muted">Static checks (manifest schema, tool allowlist, capabilities, permissions) plus capability-specific tasks whose claims are validated against CoinMarketCap data at run time.</p>
          </div>
          <Button
            disabled={busy || !canRun}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await api(`/api/studio/listings/${id}/benchmark`, { method: "POST" });
                onDone();
              } catch (e) {
                setErr((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy && <Spinner />} Run benchmarks
          </Button>
        </div>
        {!canRun && <p className="mt-2 text-xs text-muted">This version is published; benchmarks run on draft versions.</p>}
        {err && <Notice tone="bad" className="mt-3">{err}</Notice>}
      </Card>
      {runs.length === 0 && <Card className="p-8 text-center text-sm text-muted">No benchmark runs for this version yet.</Card>}
      {runs.map((r) => (
        <Card key={r.id} className="p-5">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <StatusPill status={r.status} />
            <span className="text-ink-2">{r.accuracy !== null ? `${Math.round(r.accuracy * 100)}% claim accuracy` : "no verifiable claims"}</span>
            {r.completeness !== null && <span className="text-muted">completeness {Math.round(r.completeness * 100)}%</span>}
            <span className="text-muted">avg {ms(r.avgLatencyMs)} · {when(r.startedAt)}</span>
            {r.dataSource === "fixture" && <Badge tone="warn">development fixtures</Badge>}
          </div>
          {r.checks?.static && (
            <ul className="mt-3 space-y-1 text-sm">
              {r.checks.static.map((c: Any) => (
                <li key={c.id} className={c.passed ? "text-ink-2" : "text-bad"}>{c.passed ? "✓" : "✗"} {c.id}: {c.detail}</li>
              ))}
            </ul>
          )}
          {r.checks?.tasks?.length > 0 && (
            <Table
              className="mt-3"
              columns={["Task", "Result", "Checks", "Latency"]}
              rows={r.checks.tasks.map((t: Any) => [t.instruction, <StatusPill key="s" status={t.status} />, t.checks.map((c: Any) => `${c.passed ? "✓" : "✗"} ${c.detail}`).join(" · "), ms(t.latencyMs)])}
            />
          )}
        </Card>
      ))}
    </div>
  );
}

function Publish({ id, state, onDone }: { id: string; state: Any; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const l = state.listing;
  const latest = state.versions[0];
  const lastBench = latest?.benchmarks?.[0];
  const external = latest?.external;

  async function act(name: string, path: string, body?: unknown) {
    setBusy(name);
    setErr(null);
    setMsg(null);
    try {
      const r = await api<Any>(path, { method: "POST", json: body ?? {} });
      if (name === "health") setMsg(`Health: ${r.status} — ${r.detail}`);
      if (name === "publish") setMsg(`Published v${r.version}. It is now discoverable by the Master Orchestrator.`);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="font-semibold text-ink">Publication checklist — v{latest?.version}</div>
        <ul className="mt-3 space-y-2 text-sm">
          <li className={latest?.manifest ? "text-ink-2" : "text-bad"}>{latest?.manifest ? "✓" : "✗"} Manifest saved (content hash {String(latest?.contentHash ?? "").slice(0, 12)}…)</li>
          <li className={lastBench?.status === "passed" ? "text-ink-2" : "text-warn"}>
            {lastBench?.status === "passed" ? "✓" : "✗"} Mandatory benchmarks {lastBench ? lastBench.status : "not run yet"}
          </li>
          {external && (
            <li className={external.healthStatus === "healthy" ? "text-ink-2" : "text-warn"}>
              {external.healthStatus === "healthy" ? "✓" : "•"} Endpoint health: {external.healthStatus}
              {external.lastHealthDetail ? ` (${external.lastHealthDetail})` : ""}
            </li>
          )}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          {latest?.status === "draft" && (
            <Button disabled={!!busy || lastBench?.status !== "passed"} onClick={() => act("publish", `/api/studio/listings/${id}/publish`)}>
              {busy === "publish" && <Spinner />} Publish v{latest.version}
            </Button>
          )}
          {latest?.status !== "draft" && <NewVersionButton id={id} onDone={onDone} />}
          {external && (
            <Button variant="secondary" disabled={!!busy} onClick={() => act("health", `/api/studio/listings/${id}/health`)}>
              Check endpoint health
            </Button>
          )}
          {l.status === "approved" && (
            <Button variant="secondary" disabled={!!busy} onClick={() => act("pause", `/api/studio/listings/${id}/status`, { action: "pause" })}>
              Pause listing
            </Button>
          )}
          {l.status === "paused" && (
            <Button variant="secondary" disabled={!!busy} onClick={() => act("resume", `/api/studio/listings/${id}/status`, { action: "resume" })}>
              Resume listing
            </Button>
          )}
          {l.status !== "removed" && (
            <Button
              variant="danger"
              disabled={!!busy}
              onClick={() => {
                if (window.confirm("Remove this listing from the marketplace? Historical runs and receipts are kept.")) void act("remove", `/api/studio/listings/${id}/status`, { action: "remove" });
              }}
            >
              Remove
            </Button>
          )}
        </div>
        {msg && <Notice tone="ok" className="mt-3">{msg}</Notice>}
        {err && <Notice tone="bad" className="mt-3">{err}</Notice>}
      </Card>
      <Card className="p-5">
        <div className="font-semibold text-ink">Version history</div>
        <Table
          className="mt-3"
          columns={["Version", "Status", "Created", "Published", "Price", "Latest benchmark", "Hash"]}
          rows={state.versions.map((v: Any) => [v.version, <StatusPill key="s" status={v.status} />, when(v.createdAt), when(v.publishedAt), usd(v.priceAtomic), v.benchmarks?.[0] ? v.benchmarks[0].status : "—", <span key="h" className="font-mono text-xs">{String(v.contentHash ?? "").slice(0, 10)}</span>])}
        />
      </Card>
    </div>
  );
}
