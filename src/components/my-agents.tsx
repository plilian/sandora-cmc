"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { api, ms, usd, when } from "@/lib/client";
import { Badge, Button, ButtonLink, Card, Empty, Notice, Spinner, Stat, StatusPill, Table, TypeBadge } from "@/components/ui";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function MyAgents() {
  const [data, setData] = useState<Any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<Any>("/api/me/listings").then(setData).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => {
    void load();
  }, [load]);

  if (err) return <Notice tone="bad">{err}</Notice>;
  if (!data)
    return (
      <div className="flex items-center gap-2 py-10 text-muted">
        <Spinner /> Loading…
      </div>
    );
  const rows: Any[] = data.listings;
  const totals = rows.reduce((t, r) => ({ runs: t.runs + r.executions, revenue: t.revenue + Number(r.revenueAtomic), failures: t.failures + r.validationFailures }), { runs: 0, revenue: 0, failures: 0 });
  const published = rows.filter((r) => r.listing.status === "approved" || r.listing.status === "paused");
  const drafts = rows.filter((r) => r.listing.status === "draft");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-ink">My agents</h1>
          <p className="mt-1 text-sm text-muted">Executions, revenue and validation outcomes — all computed from recorded runs and settlements.</p>
        </div>
        <ButtonLink href="/studio/new">
          <Plus className="size-4" /> New listing
        </ButtonLink>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Published" value={published.length} hint={`${drafts.length} draft(s)`} />
        <Stat label="Paid executions" value={totals.runs} />
        <Stat label="Your revenue" value={usd(totals.revenue)} hint={rows.every((r) => r.simulatedRevenue) ? "simulated payments" : "after 10% platform fee"} />
        <Stat label="Validation failures" value={totals.failures} hint="contradicted claims in runs" />
      </div>
      {rows.length === 0 ? (
        <Empty title="You have not created any listings" action={<ButtonLink href="/studio/new">Open Agent Studio</ButtonLink>}>
          Publish a tool or agent and it becomes discoverable by the Master Orchestrator once it passes its benchmarks.
        </Empty>
      ) : (
        rows.map((r) => <ListingRow key={r.listing.id} r={r} reload={load} />)
      )}
    </div>
  );
}

function ListingRow({ r, reload }: { r: Any; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const l = r.listing;
  async function status(action: "pause" | "resume") {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/studio/listings/${l.id}/status`, { method: "POST", json: { action } });
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const draft = r.versions.find((v: Any) => v.status === "draft");
  return (
    <Card className="p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/studio/${l.id}`} className="text-lg font-semibold text-ink hover:text-brand-600">{l.name}</Link>
            <TypeBadge type={l.type} />
            <StatusPill status={l.status} />
            {r.simulatedRevenue && r.executions > 0 && <Badge tone="warn">simulated revenue</Badge>}
          </div>
          {l.statusReason && <p className="mt-1 text-xs text-warn">{l.statusReason}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink variant="secondary" size="sm" href={`/studio/${l.id}`}>Edit</ButtonLink>
          {draft && <ButtonLink size="sm" href={`/studio/${l.id}?tab=publish`}>Publish v{draft.version}</ButtonLink>}
          {l.status === "approved" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => status("pause")}>Pause</Button>}
          {l.status === "paused" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => status("resume")}>Resume</Button>}
          {(l.status === "approved" || l.status === "paused") && <ButtonLink size="sm" variant="ghost" href={`/marketplace/${l.id}`}>View listing</ButtonLink>}
          <DeleteListing listing={l} onDone={reload} />
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-5">
        <Stat label="Executions" value={r.executions} hint={`${r.succeeded} validated`} />
        <Stat label="Revenue" value={usd(r.revenueAtomic)} hint={`gross ${usd(r.grossAtomic)}`} />
        <Stat label="Avg latency" value={ms(r.avgLatencyMs)} />
        <Stat label="Validation failures" value={r.validationFailures} hint={`${r.validatedClaims} claims validated`} />
        <Stat label="Reputation" value={r.reputation ? r.reputation.score.toFixed(2) : "—"} hint={r.reputation ? `confidence ${Math.round(r.reputation.confidence * 100)}%` : "no evidence yet"} />
      </div>
      <Table
        className="mt-4"
        columns={["Version", "Status", "Created", "Published", "Price", "Benchmark"]}
        rows={r.versions.map((v: Any) => [v.version, <StatusPill key="s" status={v.status} />, when(v.createdAt), when(v.publishedAt), usd(v.priceAtomic), v.benchmark ? `${v.benchmark.status}${v.benchmark.accuracy !== null ? ` · ${Math.round(v.benchmark.accuracy * 100)}%` : ""}` : "—"])}
      />
      {err && <Notice tone="bad" className="mt-3">{err}</Notice>}
    </Card>
  );
}

/** Delete a draft for good, or take a published agent off the marketplace (its past runs keep their record). Asks first. */
export function DeleteListing({ listing, onDone }: { listing: Any; onDone: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const draft = listing.status === "draft";
  if (!confirm)
    return (
      <Button size="sm" variant="danger" onClick={() => setConfirm(true)}>
        {draft ? "Delete" : "Remove"}
      </Button>
    );
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-bad">{draft ? "Delete this draft for good?" : "Take it off the marketplace?"}</span>
      <Button
        size="sm"
        variant="danger"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            await api(`/api/studio/listings/${listing.id}`, { method: "DELETE" });
            onDone();
          } catch (e) {
            setErr((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner /> : null} Yes, {draft ? "delete" : "remove"}
      </Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>
        Cancel
      </Button>
      {err && <span className="text-xs text-bad">{err}</span>}
    </span>
  );
}
