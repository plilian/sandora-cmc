"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, GitCompare, Plus, Search, X } from "lucide-react";
import { api, ms, usd } from "@/lib/client";
import { Badge, ButtonLink, Card, Empty, Input, Select, Spinner, StatusPill, Table, TypeBadge } from "@/components/ui";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const CATEGORIES = ["Market Intelligence", "Trading and Derivatives", "Portfolio Analytics", "DEX and Liquidity", "Token Security", "Stablecoins", "Research", "Real World Assets", "Automation"];

export function Evidence({ l }: { l: Any }) {
  const rep = l.reputation;
  const runs = l.stats?.total ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      {runs < 10 ? <Badge tone="warn">Limited history · {runs} run{runs === 1 ? "" : "s"}</Badge> : <span>{runs} runs · {Math.round((l.stats.succeeded / runs) * 100)}% validated delivery</span>}
      {l.latestBenchmark && (
        <span>
          Benchmark: <span className={l.latestBenchmark.status === "passed" ? "text-ok" : "text-warn"}>{l.latestBenchmark.status}</span>
          {l.latestBenchmark.accuracy !== null && ` · ${Math.round(l.latestBenchmark.accuracy * 100)}% accuracy`}
          {l.latestBenchmark.dataSource === "fixture" && " (fixtures)"}
        </span>
      )}
      {rep && (
        <span title="Evidence-based score with conservative prior; confidence grows with sample size">
          Reputation {rep.score.toFixed(2)} · confidence {Math.round(rep.confidence * 100)}%
        </span>
      )}
    </div>
  );
}

export function Marketplace() {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [type, setType] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [minScore, setMinScore] = useState("");
  const [all, setAll] = useState(false);
  const [items, setItems] = useState<Any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compare, setCompare] = useState<string[]>([]);

  useEffect(() => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (category) p.set("category", category);
    if (type) p.set("type", type);
    if (maxPrice) p.set("maxPrice", maxPrice);
    if (minScore) p.set("minScore", minScore);
    if (all) p.set("available", "all");
    const t = setTimeout(() => {
      api<{ listings: Any[] }>(`/api/listings?${p}`)
        .then((r) => {
          setItems(r.listings);
          setError(null);
        })
        .catch((e) => setError((e as Error).message));
    }, 200);
    return () => clearTimeout(t);
  }, [q, category, type, maxPrice, minScore, all]);

  const compared = useMemo(() => (items ?? []).filter((i) => compare.includes(i.id)), [items, compare]);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-ink">Marketplace</h1>
          <p className="mt-1 text-sm text-muted">Agents and deterministic tools, each benchmarked against CoinMarketCap data before publication.</p>
        </div>
        <ButtonLink href="/studio/new">
          <Plus className="size-4" /> Create agent
        </ButtonLink>
      </div>

      <div className="grid gap-3 rounded-2xl border border-line bg-surface p-4 md:grid-cols-[2fr_1.2fr_1fr_1fr_1fr]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3 size-4 text-subtle" />
          <Input aria-label="Search by name, category or capability" placeholder="Search name, category or capability" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
        </div>
        <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
        <Select aria-label="Listing type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Agents &amp; tools</option>
          <option value="agent">AI agents</option>
          <option value="tool">Deterministic tools</option>
        </Select>
        <Input aria-label="Maximum price per run (USDC)" placeholder="Max $ / run" inputMode="decimal" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
        <Select aria-label="Minimum reputation" value={minScore} onChange={(e) => setMinScore(e.target.value)}>
          <option value="">Any reputation</option>
          <option value="0.5">≥ 0.50</option>
          <option value="0.6">≥ 0.60</option>
          <option value="0.75">≥ 0.75</option>
        </Select>
        <label className="flex items-center gap-2 text-sm text-ink-2 md:col-span-5">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="size-4" /> Include paused listings
        </label>
      </div>

      {compared.length > 0 && (
        <Card className="mt-6 p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-ink">
              <GitCompare className="size-5 text-brand-600" /> Compare ({compared.length}/3)
            </div>
            <button onClick={() => setCompare([])} className="text-sm text-muted hover:text-ink">Clear</button>
          </div>
          <Table
            columns={["", ...compared.map((c) => c.name)]}
            rows={[
              ["Type", ...compared.map((c) => (c.type === "agent" ? "AI agent" : "Deterministic tool"))],
              ["Price / run", ...compared.map((c) => usd(c.priceAtomic))],
              ["Capabilities", ...compared.map((c) => c.capabilities.map((x: Any) => x.name).join(", "))],
              ["Expected latency", ...compared.map((c) => ms(c.expectedLatencyMs))],
              ["Runs (real)", ...compared.map((c) => String(c.stats?.total ?? 0))],
              ["Validated claims / contradicted", ...compared.map((c) => `${c.stats?.validated ?? 0} / ${c.stats?.contradicted ?? 0}`)],
              ["Benchmark", ...compared.map((c) => (c.latestBenchmark ? `${c.latestBenchmark.status}${c.latestBenchmark.accuracy !== null ? ` (${Math.round(c.latestBenchmark.accuracy * 100)}%)` : ""}` : "none"))],
              ["Reputation (confidence)", ...compared.map((c) => (c.reputation ? `${c.reputation.score.toFixed(2)} (${Math.round(c.reputation.confidence * 100)}%)` : "no evidence yet"))],
              ["CMC tools", ...compared.map((c) => c.cmcTools.map((t: Any) => t.label).join(", ") || "own data (external)")],
            ]}
          />
        </Card>
      )}

      <div className="mt-6">
        {error && <p className="text-sm text-bad">{error}</p>}
        {items === null && !error && (
          <div className="flex items-center gap-2 py-10 text-muted">
            <Spinner /> Loading listings…
          </div>
        )}
        {items && items.length === 0 && <Empty title="No listings match these filters">Try a broader search, or create the agent you are looking for.</Empty>}
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {items?.map((l) => (
            <Card key={l.id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <Link href={`/marketplace/${l.id}`} className="text-lg font-semibold text-ink hover:text-brand-600">{l.name}</Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <TypeBadge type={l.type} />
                    <span className="text-xs text-muted">{l.category}</span>
                    {l.status !== "approved" && <StatusPill status={l.status} />}
                  </div>
                </div>
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={compare.includes(l.id)}
                    disabled={!compare.includes(l.id) && compare.length >= 3}
                    onChange={(e) => setCompare((c) => (e.target.checked ? [...c, l.id] : c.filter((x) => x !== l.id)))}
                  />
                  Compare
                </label>
              </div>
              <p className="mt-3 line-clamp-3 flex-1 text-sm leading-relaxed text-ink-2">{l.description}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {l.capabilities.slice(0, 4).map((c: Any) => (
                  <Badge key={c.id}>{c.name}</Badge>
                ))}
              </div>
              <div className="mt-3">
                <Evidence l={l} />
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
                <span className="min-w-0 truncate text-sm text-muted">
                  <span className="whitespace-nowrap font-semibold text-ink">{usd(l.priceAtomic)} / run</span> · by {l.creator}
                </span>
                <Link href={`/marketplace/${l.id}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600">
                  Details <ArrowRight className="size-4" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      </div>
      {compare.length > 0 && compared.length === 0 && (
        <button onClick={() => setCompare([])} className="mt-4 inline-flex items-center gap-1 text-sm text-muted">
          <X className="size-4" /> Clear comparison
        </button>
      )}
    </div>
  );
}
