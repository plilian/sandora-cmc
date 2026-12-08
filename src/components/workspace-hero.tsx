"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, BrainCircuit, CheckCircle2, Gauge, MessageSquareText, Scale, SearchCheck, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { api, pct, startGuestSession, usd, when } from "@/lib/client";
import { Badge, Notice, Spinner } from "@/components/ui";
import { SAMPLE_QUESTIONS } from "@/lib/samples";

const ICONS = { token: SearchCheck, funding: Scale, quote: MessageSquareText, portfolio: BrainCircuit, stablecoins: ShieldCheck, claim: CheckCircle2, market: Gauge } as const;
const EXAMPLES = SAMPLE_QUESTIONS.map((q) => ({ ...q, icon: ICONS[q.id] }));

interface Snapshot {
  ok: boolean;
  fixture?: boolean;
  rows?: Array<{ symbol: string; price: number | null; change24h: number | null }>;
  sourceTimestamp?: string;
  error?: string;
}

export interface ExampleListing {
  id: string;
  name: string;
  type: string;
  priceAtomic: string;
}

export function WorkspaceHero({ signedIn, guestEnabled = false, example }: { signedIn: boolean; guestEnabled?: boolean; example: { portfolio?: ExampleListing; funding?: ExampleListing } }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [preference, setPreference] = useState("balanced");
  const [budget, setBudget] = useState("1");
  const [holdings, setHoldings] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const pending = sessionStorage.getItem("sandora:pendingQuery");
    if (pending && signedIn) {
      sessionStorage.removeItem("sandora:pendingQuery");
      void Promise.resolve().then(() => {
        setQuery(pending);
        inputRef.current?.focus();
      });
    }
    api<Snapshot>("/api/market/snapshot")
      .then(setSnap)
      .catch(() => setSnap({ ok: false, error: "unavailable" }));
  }, [signedIn]);

  async function submit(q = query) {
    const text = q.trim();
    if (text.length < 3) {
      setError("Describe what you need — for example, a token to check or a portfolio to analyze.");
      inputRef.current?.focus();
      return;
    }
    if (!signedIn && !guestEnabled) {
      sessionStorage.setItem("sandora:pendingQuery", text);
      router.push("/signup?next=/");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Signed-out visitors get a one-click demo session, so the first question runs without a sign-up form.
      if (!signedIn) await startGuestSession();
      const r = await api<{ id: string }>("/api/workflows", { method: "POST", json: { query: text, preference, budgetUsd: budget, holdings: holdings || undefined } });
      router.push(`/runs/${r.id}`);
      if (!signedIn) router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const exampleTotal = example.portfolio && example.funding ? BigInt(example.portfolio.priceAtomic) + BigInt(example.funding.priceAtomic) : null;

  return (
    <section className="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-4 pb-14 pt-10 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:pt-14">
      <div className="min-w-0">
        <span className="inline-flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-brand-700">
          <span className="size-1.5 rounded-full bg-brand-600" aria-hidden />
          The crypto AI agent marketplace
        </span>
        <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight text-ink sm:text-5xl lg:text-[3.6rem]">
          Get crypto insights from the right <span className="text-brand-600">AI agents.</span>
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-2">
          Ask a question. Sandora finds the right agents, checks market data against CoinMarketCap, and shows the cost before you run.
        </p>

        <form
          className="mt-7"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label htmlFor="query" className="sr-only">
            What do you want to know?
          </label>
          <div className="flex flex-col gap-2 rounded-2xl border border-line-2 bg-white p-2 shadow-sm focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100 sm:flex-row sm:items-center">
            <input
              id="query"
              size={1}
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Analyze the risks in my BTC and ETH portfolio"
              className="h-12 flex-1 bg-transparent px-3 text-[15px] text-ink placeholder:text-ink-2 focus:outline-none"
              maxLength={2000}
            />
            <button type="submit" disabled={busy} className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-[15px] font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
              {busy ? <Spinner /> : null}
              Get analysis <ArrowRight className="size-4" aria-hidden />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => {
                  setQuery(ex.query);
                  inputRef.current?.focus();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-line-2 bg-white px-3.5 py-2 text-sm font-medium text-ink-2 hover:border-brand-200 hover:bg-brand-50"
              >
                <ex.icon className="size-4 text-brand-600" aria-hidden />
                {ex.label}
              </button>
            ))}
            <button type="button" onClick={() => setShowOptions((s) => !s)} aria-expanded={showOptions} className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-muted hover:text-ink">
              <SlidersHorizontal className="size-4" aria-hidden /> Options
            </button>
          </div>

          {showOptions && (
            <div className="mt-3 grid gap-3 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-3">
              <div>
                <label htmlFor="pref" className="mb-1 block text-xs font-medium text-ink-2">Optimize for</label>
                <select id="pref" value={preference} onChange={(e) => setPreference(e.target.value)} className="h-9 w-full rounded-lg border border-line-2 bg-white px-2 text-sm">
                  <option value="balanced">Balanced</option>
                  <option value="lowest_cost">Lowest cost</option>
                  <option value="highest_quality">Highest quality</option>
                  <option value="fastest">Fastest response</option>
                </select>
              </div>
              <div>
                <label htmlFor="budget" className="mb-1 block text-xs font-medium text-ink-2">Maximum budget (USDC)</label>
                <input id="budget" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} className="h-9 w-full rounded-lg border border-line-2 bg-white px-2 text-sm" />
              </div>
              <div>
                <label htmlFor="holdings" className="mb-1 block text-xs font-medium text-ink-2">Holdings (optional)</label>
                <input id="holdings" placeholder="0.5 BTC, 4 ETH, 120 SOL" value={holdings} onChange={(e) => setHoldings(e.target.value)} className="h-9 w-full rounded-lg border border-line-2 bg-white px-2 text-sm" />
              </div>
            </div>
          )}
          {error && (
            <Notice tone="bad" className="mt-3">
              {error}
            </Notice>
          )}
          {!signedIn && guestEnabled && (
            <p className="mt-3 text-sm text-muted">No account needed: your first question starts a demo session with simulated credit.</p>
          )}
        </form>

        <p className="mt-5 flex flex-wrap items-center gap-2 text-sm text-muted">
          <ShieldCheck className="size-4 text-brand-600" aria-hidden />
          Market data from CoinMarketCap <span aria-hidden>·</span> Pay only for results that pass the checks
        </p>
      </div>

      <div className="min-w-0 rounded-3xl border border-line bg-white p-5 shadow-[0_8px_30px_rgba(16,24,40,0.06)] sm:p-6" aria-label="Example workflow">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-ink">Example workflow</h2>
          {snap?.fixture && <Badge tone="warn">Dev fixtures</Badge>}
        </div>
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-brand-50 px-4 py-3 text-[15px] font-medium text-ink">
          <MessageSquareText className="size-5 text-brand-600" aria-hidden /> Analyze my BTC &amp; ETH portfolio
        </div>
        <ol className="mt-3 space-y-1 border-l-2 border-dashed border-line-2 pl-4">
          <PlanRow icon={<ShieldCheck className="size-5" />} title="CMC market data" desc="Live prices, liquidity, and market metrics" tag="Direct tool" />
          {example.portfolio && <PlanRow icon={<BrainCircuit className="size-5" />} title={example.portfolio.name} desc="Allocation, concentration, and risk indicators" tag={`Agent · ${usd(example.portfolio.priceAtomic)}`} />}
          {example.funding && <PlanRow icon={<Scale className="size-5" />} title={example.funding.name} desc="Funding and open interest for your holdings" tag={`Tool · ${usd(example.funding.priceAtomic)}`} />}
        </ol>
        <div className="mt-4 rounded-xl border border-ok/15 bg-ok-bg/60 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink">
            <CheckCircle2 className="size-5 text-ok" aria-hidden /> Agent claims are checked against CMC
          </div>
          <div className="mt-2 space-y-1.5 text-sm">
            {snap === null && (
              <div className="flex items-center gap-2 text-muted">
                <Spinner /> Loading reference prices…
              </div>
            )}
            {snap && !snap.ok && <div className="text-muted">Reference prices are unavailable right now.</div>}
            {snap?.ok &&
              snap.rows?.map((r) => (
                <div key={r.symbol} className="grid grid-cols-[1fr_auto_auto] gap-4 tabular">
                  <span className="text-ink-2">{r.symbol} price</span>
                  <span className="font-semibold text-ink">{r.price === null ? "—" : `$${r.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</span>
                  <span className={(r.change24h ?? 0) >= 0 ? "text-ok" : "text-bad"}>{pct(r.change24h)}</span>
                </div>
              ))}
            {snap?.ok && <div className="text-xs text-muted">CoinMarketCap · {when(snap.sourceTimestamp)}{snap.fixture ? " · illustrative fixture values" : ""}</div>}
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between rounded-xl border border-line px-4 py-3">
          <div>
            <div className="text-sm text-ink-2">Service fees</div>
            <div className="text-2xl font-bold text-ink tabular">{exampleTotal === null ? "—" : usd(exampleTotal.toString())}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              const q = "Analyze my BTC and ETH portfolio: allocation, concentration and derivatives exposure";
              setQuery(q);
              void submit(q);
            }}
            className="rounded-xl bg-brand-600 px-5 py-2.5 text-[15px] font-semibold text-white hover:bg-brand-700"
          >
            Review plan
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">The orchestrator prices the real plan (including data and platform fees) before anything runs.</p>
      </div>
    </section>
  );
}

function PlanRow({ icon, title, desc, tag }: { icon: React.ReactNode; title: string; desc: string; tag: string }) {
  return (
    <li className="relative -ml-[25px] flex items-center gap-3 py-2">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-ink">{title}</div>
        <div className="truncate text-xs text-muted">{desc}</div>
      </div>
      <span className="shrink-0 rounded-md border border-line px-2 py-0.5 text-xs text-ink-2">{tag}</span>
    </li>
  );
}


