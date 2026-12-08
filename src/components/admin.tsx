"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { api, ms, usd, when } from "@/lib/client";
import { Badge, Button, Card, Notice, Spinner, Stat, StatusPill, Table } from "@/components/ui";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TABS = ["Overview", "Users", "Listings", "Failed executions", "Validation incidents", "API usage", "Payments", "Settings", "Audit log"];

export function Admin() {
  const [d, setD] = useState<Any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState("Overview");
  const [probe, setProbe] = useState<Any | null>(null);
  const load = useCallback(() => api<Any>("/api/admin/overview").then(setD).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => {
    void load();
  }, [load]);

  if (err) return <Notice tone="bad">{err}</Notice>;
  if (!d)
    return (
      <div className="flex items-center gap-2 py-10 text-muted">
        <Spinner /> Loading…
      </div>
    );

  async function moderate(id: string, action: string) {
    const reason = window.prompt(`Reason for ${action}`);
    if (!reason) return;
    try {
      await api(`/api/admin/listings/${id}`, { method: "POST", json: { action, reason } });
      void load();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  const rec = d.payments.reconciliation;
  return (
    <div>
      <h1 className="text-3xl font-bold tracking-tight text-ink">Administration</h1>
      <div className="mt-5 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={clsx("-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium", tab === t ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink")}>
            {t}
          </button>
        ))}
      </div>
      <div className="mt-6 space-y-4">
        {tab === "Overview" && (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              <Stat label="Users" value={d.users.length} />
              <Stat label="Listings" value={d.listings.length} hint={`${d.listings.filter((l: Any) => l.status === "approved").length} live`} />
              <Stat label="Failed executions" value={d.failedExecutions.length} />
              <Stat label="Validation incidents" value={d.validationIncidents.length} />
            </div>
            <Table columns={["Workflow status", "Count"]} rows={d.workflows.map((w: Any) => [<StatusPill key="s" status={w.status} />, w.n])} />
            <Card className="p-5">
              <div className="font-semibold text-ink">Payment reconciliation</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge tone={rec.ledgerBalanced ? "ok" : "bad"}>double-entry ledger {rec.ledgerBalanced ? "balanced" : "UNBALANCED"}</Badge>
                <Badge tone={rec.intentsMatchSettlements ? "ok" : "bad"}>settled intents {rec.intentsMatchSettlements ? "match" : "do not match"} settlement records</Badge>
                <Badge>outstanding reservations {usd(rec.outstandingReservationsAtomic)}</Badge>
              </div>
            </Card>
          </>
        )}
        {tab === "Users" && (
          <Table
            columns={["Name", "Email", "Role", "Status", "Joined", ""]}
            rows={d.users.map((u: Any) => [
              u.name,
              u.email,
              u.role,
              <StatusPill key="s" status={u.status === "active" ? "approved" : "suspended"} />,
              when(u.createdAt),
              u.role !== "admin" && (
                <Button
                  key="b"
                  size="sm"
                  variant={u.status === "active" ? "danger" : "secondary"}
                  onClick={async () => {
                    await api(`/api/admin/users/${u.id}`, { method: "POST", json: { action: u.status === "active" ? "suspend" : "activate" } }).catch((e) => setErr((e as Error).message));
                    void load();
                  }}
                >
                  {u.status === "active" ? "Suspend" : "Activate"}
                </Button>
              ),
            ])}
          />
        )}
        {tab === "Listings" && (
          <Table
            columns={["Listing", "Type", "Status", "Reason", "Updated", "Moderation"]}
            rows={d.listings.map((l: Any) => [
              <Link key="l" href={`/marketplace/${l.id}`} className="font-medium text-brand-600">{l.name}</Link>,
              l.type,
              <StatusPill key="s" status={l.status} />,
              <span key="r" className="text-xs">{l.statusReason ?? ""}</span>,
              when(l.updatedAt),
              <span key="a" className="flex gap-1">
                {l.status !== "suspended" && l.status !== "draft" && <Button size="sm" variant="danger" onClick={() => moderate(l.id, "suspend")}>Suspend</Button>}
                {(l.status === "suspended" || l.status === "paused") && <Button size="sm" variant="secondary" onClick={() => moderate(l.id, "reinstate")}>Reinstate</Button>}
                {l.status === "approved" && <Button size="sm" variant="secondary" onClick={() => moderate(l.id, "pause")}>Pause</Button>}
              </span>,
            ])}
          />
        )}
        {tab === "Failed executions" && (
          <Table
            columns={["When", "Listing", "Context", "Status", "Error", "Workflow"]}
            rows={d.failedExecutions.map((e: Any) => [when(e.startedAt), e.listingId, e.context, <StatusPill key="s" status={e.status} />, <span key="e" className="text-xs">{e.error}</span>, e.workflowId ? <Link key="w" className="text-brand-600" href={`/runs/${e.workflowId}`}>open</Link> : "—"])}
            empty="No failed executions."
          />
        )}
        {tab === "Validation incidents" && (
          <Table
            columns={["When", "Version", "Asset", "Metric", "Claimed", "Reference", "Reason"]}
            rows={d.validationIncidents.map((v: Any) => [when(v.createdAt), <span key="v" className="font-mono text-xs">{v.versionId ?? "user claim"}</span>, v.assetKey, v.metric, v.claimedValue, v.referenceValue ?? "—", <span key="r" className="text-xs">{v.reason}</span>])}
            empty="No contradicted claims recorded."
          />
        )}
        {tab === "API usage" && (
          <>
            <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div className="text-sm text-ink-2">
                Access mode <b>{d.settings.cmcMode}</b> · MCP {d.mcp.enabled ? `enabled (${d.mcp.tools?.length ?? 0} tools discovered${d.mcp.lastError ? `, error: ${d.mcp.lastError}` : ""})` : "disabled"}
              </div>
              <Button
                variant="secondary"
                onClick={async () => {
                  try {
                    setProbe(await api<Any>("/api/admin/cmc", { method: "POST" }));
                    void load();
                  } catch (e) {
                    setErr((e as Error).message);
                  }
                }}
              >
                Probe plan &amp; rediscover MCP tools
              </Button>
            </Card>
            {probe && <pre className="max-h-64 overflow-auto rounded-xl bg-surface p-3 text-xs">{JSON.stringify({ keyInfo: probe.keyInfo, mcpTools: probe.mcpTools }, null, 2)}</pre>}
            <div className="text-sm font-semibold text-ink">Runtime capability matrix</div>
            <Table
              columns={["Endpoint", "Status", "Provider", "Last HTTP", "Calls", "Cache hits", "Credits", "Last error"]}
              rows={d.capabilityMatrix.map((c: Any) => [<span key="p" className="font-mono text-xs">{c.path}</span>, <StatusPill key="s" status={c.status === "available" ? "approved" : c.status === "restricted" ? "suspended" : c.status === "fixture" ? "draft" : c.status} />, c.provider ?? "—", c.lastStatusCode ?? "—", c.calls, c.cacheHits, c.credits, <span key="e" className="text-xs">{c.lastError ?? ""}</span>])}
            />
            <div className="text-sm font-semibold text-ink">Recorded usage (all users)</div>
            <Table columns={["Provider", "Endpoint", "Calls", "Errors", "Cache hits", "Deduped", "Credits", "Avg latency", "Cost"]} rows={d.apiUsage.map((u: Any) => [u.provider, <span key="e" className="font-mono text-xs">{u.endpoint}</span>, u.calls, u.errors, u.cacheHits, u.deduped, u.credits, ms(u.avgLatency), usd(u.cost)])} />
          </>
        )}
        {tab === "Payments" && (
          <>
            <Table columns={["Category", "Status", "Rail", "Count", "Total"]} rows={d.payments.intents.map((i: Any) => [i.category, <StatusPill key="s" status={i.status} />, i.rail, i.n, usd(i.total)])} />
            <Table columns={["Ledger account", "Net"]} rows={d.payments.ledger.map((l: Any) => [<span key="a" className="font-mono text-xs">{l.account}</span>, usd(l.total)])} />
            <Table columns={["Refund", "Amount", "Status", "Reason", "Created"]} rows={d.payments.refunds.map((r: Any) => [r.paymentIntentId, usd(r.amountAtomic), <StatusPill key="s" status={r.status === "completed" ? "refunded" : "refund_pending"} />, r.reason, when(r.createdAt)])} empty="No refunds." />
          </>
        )}
        {tab === "Settings" && (
          <Card className="p-5">
            <p className="text-sm text-muted">Platform settings are read from server environment variables (see .env.example). They are displayed here read-only so that no browser session can change payment or data-access configuration.</p>
            <pre className="mt-3 overflow-auto rounded-xl bg-surface p-3 text-xs">{JSON.stringify(d.settings, null, 2)}</pre>
          </Card>
        )}
        {tab === "Audit log" && (
          <Table columns={["When", "Actor", "Action", "Target", "Details"]} rows={d.audit.map((a: Any) => [when(a.createdAt), `${a.actorType}${a.actorId ? `:${a.actorId.slice(0, 12)}` : ""}`, a.action, a.targetId ?? "—", <span key="d" className="font-mono text-[11px]">{a.details ? JSON.stringify(a.details).slice(0, 140) : ""}</span>])} />
        )}
      </div>
    </div>
  );
}
