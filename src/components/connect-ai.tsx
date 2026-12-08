"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound, Plug } from "lucide-react";
import { api, usd, when } from "@/lib/client";
import { Badge, Button, Card, Input, Label, Notice, Spinner } from "@/components/ui";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const asUsd = (atomic: string | null | undefined) => (atomic === null || atomic === undefined ? "" : (Number(atomic) / 1e6).toString());

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {done ? "Copied" : label}
    </Button>
  );
}

/**
 * Connect an AI app (Claude, ChatGPT, Claude Code, Cursor…) to Sandora over MCP. Each key carries spending caps that only
 * the signed-in owner can set: within them the AI can start paid runs on its own; above them a run waits for the owner.
 */
export function ConnectYourAi({ compact = false }: { compact?: boolean }) {
  const [keys, setKeys] = useState<Any[] | null>(null);
  const [form, setForm] = useState({ name: "", maxPerRunUsd: "0.50", dailyCapUsd: "2" });
  const [created, setCreated] = useState<{ token: string; name: string } | null>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api<{ keys: Any[] }>("/api/keys")
        .then((r) => setKeys(r.keys))
        .catch((e) => setErr((e as Error).message)),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const r = await api<{ token: string }>("/api/keys", { method: "POST", json: form });
      setCreated({ token: r.token, name: form.name });
      setForm({ name: "", maxPerRunUsd: form.maxPerRunUsd, dailyCapUsd: form.dailyCapUsd });
      void load();
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const active = (keys ?? []).filter((k) => !k.revokedAt);
  const revoked = (keys ?? []).filter((k) => k.revokedAt);

  return (
    <Card className="p-5 sm:p-6" id="connect-ai">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-agent-bg text-agent">
          <Plug className="size-5" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-ink">Connect your AI</h2>
          <p className="mt-1 text-sm text-muted">
            Let Claude, ChatGPT, Claude Code, Cursor or your own agent use Sandora over MCP: ask questions, find agents and check numbers against CoinMarketCap.
            Each key has spending caps that only you can change. Within them your AI can start paid runs on its own; anything above waits for your approval.
          </p>
        </div>
      </div>

      <form onSubmit={create} className="mt-5 grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <div>
          <Label htmlFor="key-name">Name it after the app</Label>
          <Input id="key-name" placeholder="Claude" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={60} />
        </div>
        <div>
          <Label htmlFor="key-run" hint="USDC, blank = none">Cap per run</Label>
          <Input id="key-run" inputMode="decimal" value={form.maxPerRunUsd} onChange={(e) => setForm({ ...form, maxPerRunUsd: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="key-day" hint="USDC, blank = none">Cap per day</Label>
          <Input id="key-day" inputMode="decimal" value={form.dailyCapUsd} onChange={(e) => setForm({ ...form, dailyCapUsd: e.target.value })} />
        </div>
        <Button type="submit" disabled={busy || !form.name.trim()}>
          {busy ? <Spinner /> : <KeyRound className="size-4" />} Create key
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted">
        Without a cap, a run your AI starts still runs on its own only below your account&apos;s auto-approval limit (
        <Link href="/activity?tab=wallet" className="text-brand-600 hover:underline">Wallet &amp; limits</Link>).
      </p>

      {created && (
        <Notice tone="ok" className="mt-4" title={`Key "${created.name}" created. Copy it now: it is shown only once.`}>
          <div className="space-y-3 text-xs text-ink-2">
            <div>
              <div className="font-semibold">Connector URL for Claude and ChatGPT (custom connector, No authentication)</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <code className="break-all rounded bg-white px-2 py-1 font-mono">{`${origin}/api/mcp/${created.token}`}</code>
                <CopyButton text={`${origin}/api/mcp/${created.token}`} label="Copy URL" />
              </div>
            </div>
            <div>
              <div className="font-semibold">For Claude Code, Cursor and agents that send a header</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <code className="break-all rounded bg-white px-2 py-1 font-mono">{`claude mcp add --transport http sandora ${origin}/api/mcp --header "Authorization: Bearer ${created.token}"`}</code>
                <CopyButton text={`claude mcp add --transport http sandora ${origin}/api/mcp --header "Authorization: Bearer ${created.token}"`} label="Copy" />
              </div>
            </div>
            <p>The key is part of the connector URL, so keep it private. Revoking the key below disconnects the app.</p>
          </div>
        </Notice>
      )}
      {err && <Notice tone="bad" className="mt-4">{err}</Notice>}

      <div className="mt-5">
        {keys === null ? (
          <div className="flex items-center gap-2 text-sm text-muted">
            <Spinner /> Loading your keys…
          </div>
        ) : active.length === 0 ? (
          <p className="text-sm text-muted">No connected apps yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {active.map((k) => (
              <KeyRow key={k.id} k={k} reload={load} />
            ))}
          </ul>
        )}
        {!compact && revoked.length > 0 && <p className="mt-2 text-xs text-subtle">{revoked.length} revoked key(s) hidden.</p>}
      </div>
      {!compact && (
        <p className="mt-4 text-xs text-muted">
          Tools your AI gets: <code>ask_sandora</code>, <code>get_workflow</code>, <code>check_numbers</code>, <code>find_agents</code> and more. See{" "}
          <Link className="text-brand-600 hover:underline" href="/docs#mcp">the MCP docs</Link>.
        </p>
      )}
    </Card>
  );
}

function KeyRow({ k, reload }: { k: Any; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [caps, setCaps] = useState({ maxPerRunUsd: asUsd(k.maxPerRunAtomic), dailyCapUsd: asUsd(k.dailyCapAtomic) });
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="px-4 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">{k.name}</span>
            <span className="font-mono text-xs text-subtle">{k.prefix}…</span>
            <Badge tone="ok">active</Badge>
          </div>
          <div className="mt-0.5 text-xs text-muted">
            Per run {k.maxPerRunAtomic ? usd(k.maxPerRunAtomic) : "no cap"} · per day {k.dailyCapAtomic ? usd(k.dailyCapAtomic) : "no cap"} · used today {usd(k.usedTodayAtomic)} · last used {k.lastUsedAt ? when(k.lastUsedAt) : "never"}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!confirm && (
            <Button size="sm" variant="secondary" onClick={() => setEditing((x) => !x)}>
              {editing ? "Close" : "Change caps"}
            </Button>
          )}
          {confirm ? (
            <>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => run(() => api(`/api/keys/${k.id}`, { method: "DELETE" }))}>
                Yes, revoke
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button size="sm" variant="danger" onClick={() => setConfirm(true)}>
              Revoke
            </Button>
          )}
        </div>
      </div>
      {confirm && <p className="mt-2 text-xs text-bad">Revoking disconnects every app that uses this key. This cannot be undone.</p>}
      {editing && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api(`/api/keys/${k.id}`, { method: "PATCH", json: caps }).then(() => setEditing(false)));
          }}
        >
          <div>
            <Label htmlFor={`run-${k.id}`} hint="USDC">Cap per run</Label>
            <Input id={`run-${k.id}`} inputMode="decimal" value={caps.maxPerRunUsd} onChange={(e) => setCaps({ ...caps, maxPerRunUsd: e.target.value })} className="w-32" placeholder="no cap" />
          </div>
          <div>
            <Label htmlFor={`day-${k.id}`} hint="USDC">Cap per day</Label>
            <Input id={`day-${k.id}`} inputMode="decimal" value={caps.dailyCapUsd} onChange={(e) => setCaps({ ...caps, dailyCapUsd: e.target.value })} className="w-32" placeholder="no cap" />
          </div>
          <Button type="submit" size="md" disabled={busy}>
            Save caps
          </Button>
        </form>
      )}
      {err && <Notice tone="bad" className="mt-2">{err}</Notice>}
    </li>
  );
}
