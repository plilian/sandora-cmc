"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import clsx from "clsx";
import { api, usd, when } from "@/lib/client";
import { ConnectYourAi } from "@/components/connect-ai";
import { Badge, Button, Card, Empty, Input, Label, Notice, Spinner, Stat, StatusPill, Table } from "@/components/ui";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TABS = [
  { id: "workflows", label: "Workflows" },
  { id: "receipts", label: "Receipts" },
  { id: "data", label: "CMC data usage" },
  { id: "wallet", label: "Wallet & limits" },
  { id: "saved", label: "Saved" },
  { id: "developer", label: "Connect your AI" },
];

export function Activity({ userId }: { userId: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState(params.get("tab") ?? "workflows");
  const [wf, setWf] = useState<Any[] | null>(null);
  const [wallet, setWallet] = useState<Any | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadWallet = useCallback(() => api<Any>("/api/wallet").then(setWallet).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => {
    api<{ workflows: Any[] }>("/api/workflows").then((r) => setWf(r.workflows)).catch((e) => setErr((e as Error).message));
    void loadWallet();
  }, [loadWallet]);

  return (
    <div>
      <h1 className="text-3xl font-bold tracking-tight text-ink">Activity &amp; wallet</h1>
      <p className="mt-1 text-sm text-muted">Every workflow, payment receipt and CoinMarketCap request made on your behalf.</p>
      {wallet && (
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <Stat label="Available" value={usd(BigInt(wallet.wallet.balanceAtomic) - BigInt(wallet.wallet.reservedAtomic))} hint={wallet.paymentMode === "simulated" ? "simulated test credit" : `${wallet.network} allowance`} />
          <Stat label="Reserved" value={usd(wallet.wallet.reservedAtomic)} hint="held for running workflows" />
          <Stat label="Spent (settled)" value={usd(String(-Number(wallet.ledgerNetAtomic)))} />
          <Stat label="Payment rail" value={wallet.paymentMode === "simulated" ? "Simulated" : "x402 testnet"} hint={wallet.paymentMode === "simulated" ? "no real funds move" : wallet.network} />
        </div>
      )}
      <div className="mt-6 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              router.replace(`/activity?tab=${t.id}`, { scroll: false });
            }}
            className={clsx("-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium", tab === t.id ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink")}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-6">
        {err && <Notice tone="bad">{err}</Notice>}
        {tab === "workflows" && (wf === null ? <Loading /> : <Workflows rows={wf} />)}
        {tab === "receipts" && (wallet === null ? <Loading /> : <Receipts rows={wallet.receipts} />)}
        {tab === "data" && (wallet === null ? <Loading /> : <DataUsage rows={wallet.cmcUsage} />)}
        {tab === "wallet" && (wallet === null ? <Loading /> : <WalletTab data={wallet} userId={userId} reload={loadWallet} />)}
        {tab === "saved" && <Saved />}
        {tab === "developer" && <Developer />}
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="flex items-center gap-2 py-8 text-muted">
      <Spinner /> Loading…
    </div>
  );
}

function Workflows({ rows }: { rows: Any[] }) {
  if (!rows.length) return <Empty title="No workflows yet" action={<Link className="font-medium text-brand-600" href="/">Ask your first question</Link>} />;
  return (
    <Table
      columns={["Request", "Status", "Mode", "Data", "Estimated", "Charged", "Created"]}
      rows={rows.map((w) => [
        <Link key="q" href={`/runs/${w.id}`} className="line-clamp-2 max-w-md font-medium text-ink hover:text-brand-600">{w.query}</Link>,
        <StatusPill key="s" status={w.status} />,
        w.mode ?? "—",
        w.dataSource === "fixture" ? <Badge key="d" tone="warn">fixtures</Badge> : w.dataSource ?? "—",
        w.estimate ? usd(w.estimate.totalAtomic) : "—",
        w.actual ? usd(w.actual.chargedTotalAtomic) : "—",
        when(w.createdAt),
      ])}
    />
  );
}

function Receipts({ rows }: { rows: Any[] }) {
  if (!rows.length) return <Empty title="No receipts yet">Receipts are issued when a workflow finishes.</Empty>;
  return (
    <div className="space-y-4">
      {rows.map((r) => (
        <Card key={r.id} className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={`/runs/${r.workflowId}`} className="font-medium text-ink hover:text-brand-600">{r.query}</Link>
            <div className="flex items-center gap-2">
              {r.simulated ? <Badge tone="warn">simulated</Badge> : <Badge tone="brand">{r.rail}</Badge>}
              <span className="text-sm text-muted">{when(r.createdAt)}</span>
            </div>
          </div>
          <Table
            className="mt-3"
            columns={["Item", "Category", "Amount", "Status", "Transaction"]}
            rows={(r.lines as Any[]).map((l) => [l.description, l.category.replace(/_/g, " "), usd(l.amount), <StatusPill key="s" status={l.status} />, l.txHash ? <span key="t" className="font-mono text-xs">{l.txHash.slice(0, 12)}…</span> : "—"])}
            empty="No paid operations."
          />
          <p className="mt-2 text-sm text-ink-2">
            Estimated {usd(r.estimatedTotalAtomic)} · charged <b>{usd(r.chargedTotalAtomic)}</b>
            {BigInt(r.refundedTotalAtomic) > 0n && ` · refunded ${usd(r.refundedTotalAtomic)}`}
          </p>
        </Card>
      ))}
    </div>
  );
}

function DataUsage({ rows }: { rows: Any[] }) {
  return (
    <div className="space-y-3">
      <Table
        columns={["Provider", "Endpoint", "Calls", "Cache hits / deduped", "Credits", "Cost"]}
        rows={rows.map((r) => [r.provider, <span key="e" className="font-mono text-xs">{r.endpoint}</span>, r.calls, r.cacheHits, r.credits, usd(r.cost)])}
        empty="No CoinMarketCap requests yet."
      />
      <p className="text-xs text-muted">With a Pro API key, requests consume plan credits (cost shown at the configured per-credit rate). With x402, each uncached request is paid individually and appears on the workflow receipt. Cached and de-duplicated requests cost nothing.</p>
    </div>
  );
}

declare global {
  interface Window {
    ethereum?: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> };
  }
}

function WalletTab({ data, userId, reload }: { data: Any; userId: string; reload: () => void }) {
  const p = data.policy;
  const toUsd = (a: string) => (Number(a) / 1e6).toString();
  const [form, setForm] = useState({ maxPerTaskUsd: toUsd(p.maxPerTaskAtomic), maxPerWorkflowUsd: toUsd(p.maxPerWorkflowAtomic), dailyLimitUsd: toUsd(p.dailyLimitAtomic), autoApproveBelowUsd: toUsd(p.autoApproveBelowAtomic), requireApprovalAlways: p.requireApprovalAlways });
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/wallet", { method: "PUT", json: form });
      setMsg({ tone: "ok", text: "Spending limits saved." });
      reload();
    } catch (x) {
      setMsg({ tone: "bad", text: (x as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    setMsg(null);
    if (!window.ethereum) {
      setMsg({ tone: "bad", text: "No browser wallet found. Install an EVM wallet extension to link an address." });
      return;
    }
    try {
      const accounts = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
      const address = accounts[0];
      const message = `Sandora wallet link\nUser: ${userId}\nIssued: ${new Date().toISOString()}`;
      const signature = (await window.ethereum.request({ method: "personal_sign", params: [message, address] })) as string;
      await api("/api/wallet/link", { method: "POST", json: { address, message, signature } });
      setMsg({ tone: "ok", text: `Linked ${address}. The signature proved you control it.` });
      reload();
    } catch (x) {
      setMsg({ tone: "bad", text: (x as Error).message });
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card className="p-5">
        <h2 className="font-semibold text-ink">Spending limits</h2>
        <p className="mt-1 text-sm text-muted">Enforced server-side before any paid operation — no agent or model can change them.</p>
        <form onSubmit={save} className="mt-4 grid gap-4 sm:grid-cols-2">
          {(
            [
              ["maxPerTaskUsd", "Max per task", "a single agent or tool execution"],
              ["maxPerWorkflowUsd", "Max per workflow", "above this, explicit override needed"],
              ["dailyLimitUsd", "Daily limit", "hard cap across workflows (UTC day)"],
              ["autoApproveBelowUsd", "Auto-approve below", "smaller plans run without a click"],
            ] as const
          ).map(([k, label, hint]) => (
            <div key={k}>
              <Label htmlFor={k} hint="USDC">{label}</Label>
              <Input id={k} inputMode="decimal" value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
              <p className="mt-1 text-xs text-muted">{hint}</p>
            </div>
          ))}
          <label className="flex items-center gap-2 text-sm text-ink-2 sm:col-span-2">
            <input type="checkbox" className="size-4" checked={form.requireApprovalAlways} onChange={(e) => setForm((f) => ({ ...f, requireApprovalAlways: e.target.checked }))} /> Always ask me before any paid run
          </label>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={busy}>Save limits</Button>
          </div>
        </form>
      </Card>
      <Card className="p-5">
        <h2 className="font-semibold text-ink">Wallet</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-4"><dt className="text-muted">Payment rail</dt><dd className="text-ink">{data.paymentMode === "simulated" ? "Simulated ledger (no funds move)" : `x402 · ${data.network} USDC (testnet)`}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-muted">Balance / allowance</dt><dd className="text-ink tabular">{usd(data.wallet.balanceAtomic)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-muted">Linked address</dt><dd className="break-all text-right font-mono text-xs text-ink">{data.wallet.connectedAddress ?? "none"}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-muted">Live commercial payments</dt><dd className="text-ink">{data.commercialMonetizationEnabled ? "enabled" : "disabled pending licensing review"}</dd></div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={connect}>{data.wallet.connectedAddress ? "Re-link wallet" : "Connect wallet"}</Button>
          {data.wallet.connectedAddress && (
            <Button
              variant="ghost"
              onClick={async () => {
                await api("/api/wallet/link", { method: "DELETE" });
                reload();
              }}
            >
              Unlink
            </Button>
          )}
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Linking proves ownership with a signed message; Sandora never asks for private keys. In testnet mode, x402 authorizations are signed server-side by a platform-operated Base Sepolia wallet within your limits, outside any language model.
        </p>
        {msg && <Notice tone={msg.tone} className="mt-3">{msg.text}</Notice>}
      </Card>
      <Card className="p-5 lg:col-span-2">
        <h2 className="font-semibold text-ink">Payment states</h2>
        <Table className="mt-3" columns={["Category", "Status", "Count", "Total"]} rows={data.spending.map((s: Any) => [s.category.replace(/_/g, " "), <StatusPill key="s" status={s.status} />, s.n, usd(s.total)])} empty="No payments yet." />
      </Card>
    </div>
  );
}

function Saved() {
  const router = useRouter();
  const [rows, setRows] = useState<Any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<{ saved: Any[] }>("/api/saved").then((r) => setRows(r.saved)).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!rows) return err ? <Notice tone="bad">{err}</Notice> : <Loading />;
  if (!rows.length) return <Empty title="No saved workflows">Save a finished run to re-run it later with fresh data.</Empty>;
  return (
    <Table
      columns={["Name", "Request", "Budget", "Saved", ""]}
      rows={rows.map((s) => [
        <b key="n">{s.name}</b>,
        <span key="q" className="line-clamp-2 max-w-sm">{s.query}</span>,
        usd(s.budgetAtomic),
        when(s.createdAt),
        <span key="a" className="flex gap-2">
          <Button
            size="sm"
            onClick={async () => {
              try {
                const r = await api<{ id: string }>(`/api/saved/${s.id}/rerun`, { method: "POST" });
                router.push(`/runs/${r.id}`);
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            Re-run
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              await api(`/api/saved/${s.id}`, { method: "DELETE" });
              void load();
            }}
          >
            Delete
          </Button>
        </span>,
      ])}
    />
  );
}

function Developer() {
  return <ConnectYourAi />;
}
