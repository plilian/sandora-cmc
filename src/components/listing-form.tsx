"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Bot, Check, Globe, Wrench } from "lucide-react";
import { api, usd } from "@/lib/client";
import { Badge, Button, Card, Input, Label, Notice, Select, Spinner, Textarea } from "@/components/ui";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface DraftForm {
  type: "agent" | "tool";
  executionKind: "template" | "llm" | "external";
  name: string;
  description: string;
  category: string;
  capabilities: string[];
  template: "metric_screener" | "basket_valuation" | "peg_monitor";
  templateConfig: Any;
  instructions: string;
  model: string;
  /** The creator's own model account (AI agents). The key is sent once and stored encrypted; it is never shown again. */
  modelProvider: string;
  modelApiKey: string;
  /** Last four characters of the saved key, when one is saved. */
  modelKeyHint: string;
  externalUrl: string;
  externalAuthType: "none" | "bearer" | "header";
  externalAuthHeaderName: string;
  externalAuthSecret: string;
  cmcTools: string[];
  skills: string[];
  priceUsd: string;
  payoutAddress: string;
  expectedLatencyMs: number;
  timeoutMs: number;
  maxToolCalls: number;
  supportedChains: string;
  changelog: string;
}

export const EMPTY_FORM: DraftForm = {
  type: "tool",
  executionKind: "template",
  name: "",
  description: "",
  category: "Automation",
  capabilities: [],
  template: "metric_screener",
  templateConfig: { metrics: ["price", "percent_change_24h", "percent_change_7d", "volume_24h"], rules: [{ metric: "percent_change_24h", op: "<", value: -5, label: "24h drawdown beyond 5%" }] },
  instructions: "",
  model: "",
  modelProvider: "gemini",
  modelApiKey: "",
  modelKeyHint: "",
  externalUrl: "",
  externalAuthType: "none",
  externalAuthHeaderName: "",
  externalAuthSecret: "",
  cmcTools: [],
  skills: [],
  priceUsd: "0.05",
  payoutAddress: "",
  expectedLatencyMs: 1500,
  timeoutMs: 15000,
  maxToolCalls: 6,
  supportedChains: "",
  changelog: "",
};

export function formFromManifest(m: Any, external: Any | null, modelKey?: Any | null): DraftForm {
  const ex = m.execution ?? {};
  return {
    ...EMPTY_FORM,
    type: m.type,
    executionKind: ex.kind === "builtin" ? "template" : ex.kind,
    name: m.name,
    description: m.description,
    category: m.category,
    capabilities: m.capabilities,
    template: ex.template ?? "metric_screener",
    templateConfig: ex.config ?? EMPTY_FORM.templateConfig,
    instructions: ex.kind === "llm" ? String(ex.instructions).split("\n\nReviewed skill guidance:")[0] : "",
    model: ex.model ?? "",
    modelProvider: ex.provider ?? "gemini",
    modelApiKey: "",
    modelKeyHint: modelKey && modelKey.provider === (ex.provider ?? "gemini") ? modelKey.keyHint : "",
    externalUrl: ex.url ?? external?.url ?? "",
    externalAuthType: ex.authType ?? "none",
    externalAuthHeaderName: ex.authHeaderName ?? "",
    externalAuthSecret: "",
    cmcTools: ex.kind === "llm" ? m.cmcTools : [],
    skills: m.skills ?? [],
    priceUsd: (Number(m.priceAtomic) / 1e6).toString(),
    payoutAddress: m.payoutAddress ?? "",
    expectedLatencyMs: m.expectedLatencyMs,
    timeoutMs: m.limits?.timeoutMs ?? 15000,
    maxToolCalls: m.limits?.maxToolCalls ?? 6,
    supportedChains: (m.supportedChains ?? []).join(", "),
  };
}

const STEPS = ["Type", "Basics", "Capabilities", "Behaviour", "Data access", "Limits & price", "Review"];
const METRICS = ["price", "volume_24h", "market_cap", "percent_change_1h", "percent_change_24h", "percent_change_7d", "percent_change_30d", "market_cap_dominance"];

function toPayload(f: DraftForm) {
  return {
    type: f.type,
    name: f.name,
    description: f.description,
    category: f.category,
    capabilities: f.capabilities,
    executionKind: f.executionKind,
    template: f.executionKind === "template" ? f.template : undefined,
    templateConfig: f.executionKind === "template" ? f.templateConfig : undefined,
    instructions: f.executionKind === "llm" ? f.instructions : undefined,
    model: f.executionKind === "llm" && f.model ? f.model : undefined,
    modelProvider: f.executionKind === "llm" ? f.modelProvider : undefined,
    modelApiKey: f.executionKind === "llm" && f.modelApiKey ? f.modelApiKey.trim() : undefined,
    externalUrl: f.executionKind === "external" ? f.externalUrl : undefined,
    externalAuthType: f.executionKind === "external" ? f.externalAuthType : undefined,
    externalAuthHeaderName: f.executionKind === "external" && f.externalAuthHeaderName ? f.externalAuthHeaderName : undefined,
    externalAuthSecret: f.executionKind === "external" && f.externalAuthSecret ? f.externalAuthSecret : undefined,
    cmcTools: f.executionKind === "llm" ? f.cmcTools : [],
    skills: f.skills,
    priceUsd: f.priceUsd,
    payoutAddress: f.payoutAddress,
    expectedLatencyMs: Number(f.expectedLatencyMs),
    timeoutMs: Number(f.timeoutMs),
    maxToolCalls: Number(f.maxToolCalls),
    supportedChains: f.supportedChains.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
    changelog: f.changelog || undefined,
  };
}

export function ListingForm({ initial, listingId, onSaved, preset }: { initial?: DraftForm; listingId?: string; onSaved?: () => void; preset?: string }) {
  const router = useRouter();
  const [f, setF] = useState<DraftForm>(
    initial ?? (preset === "metric_screener" ? { ...EMPTY_FORM, category: "Automation", capabilities: ["automation.screen"], priceUsd: "0.03", expectedLatencyMs: 800 } : EMPTY_FORM),
  );
  const [step, setStep] = useState(listingId ? 1 : 0);
  // A new listing starts with nothing chosen: the first step is done once the creator picks what they are building.
  const [chosen, setChosen] = useState(!!listingId || !!preset);
  const [catalog, setCatalog] = useState<Any | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api<Any>("/api/studio/catalog").then(setCatalog).catch((e) => setError((e as Error).message));
  }, []);

  const set = <K extends keyof DraftForm>(k: K, v: DraftForm[K]) => {
    setSaved(false);
    setF((x) => ({ ...x, [k]: v }));
  };

  const permissions = useMemo(() => {
    const p = ["cmc.read"];
    if (f.capabilities.some((c) => c.startsWith("portfolio.") || c === "stablecoin.stress")) p.push("portfolio.holdings");
    if (f.executionKind === "llm") p.push("llm.creator_key");
    if (f.executionKind === "external") p.push("network.egress");
    return p;
  }, [f.capabilities, f.executionKind]);

  const priceAtomic = /^\d+(\.\d{1,6})?$/.test(f.priceUsd) ? Math.round(Number(f.priceUsd) * 1e6) : null;

  function stepError(i: number): string | null {
    if (i === 0 && !listingId && !chosen) return "Choose what you are building.";
    if (i === 1) {
      if (f.name.trim().length < 3) return "Name must be at least 3 characters.";
      if (f.description.trim().length < 20) return "Description must be at least 20 characters.";
    }
    if (i === 2 && f.capabilities.length === 0) return "Select at least one capability.";
    if (i === 3) {
      if (f.executionKind === "llm" && f.instructions.trim().length < 20) return "Instructions must be at least 20 characters.";
      if (f.executionKind === "llm") {
        const provider = catalog?.modelProviders?.find((p: Any) => p.id === f.modelProvider);
        if (!provider) return "Choose the model provider your agent runs on.";
        if (!f.model) return "Choose a model.";
        if (provider.customModels && !/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,79}$/.test(f.model)) return "Enter the model ID exactly as your provider lists it.";
        if (!f.modelApiKey && !f.modelKeyHint) return `Add your ${provider.name} API key: your agent runs on your own model account.`;
        if (f.modelApiKey && !new RegExp(provider.keyPattern).test(f.modelApiKey.trim())) return `That does not look like a ${provider.name} key (${provider.keyHint}).`;
      }
      if (f.executionKind === "external" && !/^https?:\/\//.test(f.externalUrl)) return "Enter the endpoint URL (HTTPS).";
    }
    if (i === 4 && f.executionKind === "llm" && f.cmcTools.length === 0 && f.skills.length === 0) return "Choose at least one CoinMarketCap tool or Skill, so your agent has data to work with.";
    if (i === 5) {
      if (priceAtomic === null) return "Price must be a USDC amount with at most 6 decimals.";
      if (f.payoutAddress && !/^0x[0-9a-fA-F]{40}$/.test(f.payoutAddress)) return "Payout address must be a 0x EVM address.";
    }
    return null;
  }

  // A step can be opened only when every step before it is complete.
  const reachable = (i: number) => Array.from({ length: i }, (_, k) => k).every((k) => !stepError(k));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (listingId) {
        await api(`/api/studio/listings/${listingId}`, { method: "PUT", json: toPayload(f) });
        setSaved(true);
        onSaved?.();
      } else {
        const r = await api<{ listingId: string }>("/api/studio/listings", { method: "POST", json: toPayload(f) });
        router.push(`/studio/${r.listingId}?tab=playground`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!catalog)
    return error ? (
      <Notice tone="bad">{error}</Notice>
    ) : (
      <div className="flex items-center gap-2 py-10 text-muted">
        <Spinner /> Loading builder…
      </div>
    );

  const err = stepError(step);
  const caps: Any[] = catalog.capabilities;

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[200px_minmax(0,1fr)]">
      <nav aria-label="Builder steps" className="md:sticky md:top-24 md:self-start">
        <ol className="flex gap-1 overflow-x-auto md:flex-col">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                onClick={() => setStep(i)}
                disabled={(!!listingId && i === 0) || !reachable(i)}
                title={!reachable(i) ? "Finish the steps before this one first" : undefined}
                className={clsx(
                  "flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm",
                  i === step ? "bg-brand-50 font-semibold text-brand-700" : "text-ink-2 hover:bg-surface",
                  ((listingId && i === 0) || !reachable(i)) && "opacity-40 hover:bg-transparent",
                )}
              >
                <span className={clsx("flex size-5 items-center justify-center rounded-full text-[11px]", i < step ? "bg-brand-600 text-white" : "border border-line-2")}>{i < step ? <Check className="size-3" /> : i + 1}</span>
                {s}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <Card className="p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-ink">{STEPS[step]}</h2>

        {step === 0 && (
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Choice active={chosen && f.type === "tool" && f.executionKind === "template"} onClick={() => { setChosen(true); setF((x) => ({ ...x, type: "tool", executionKind: "template", category: x.category || "Automation" })); }} icon={<Wrench className="size-5" />} title="Deterministic tool" text="Configure an approved template. No language model, fully reproducible." />
            <Choice active={chosen && f.type === "agent" && f.executionKind === "llm"} onClick={() => { setChosen(true); setF((x) => ({ ...x, type: "agent", executionKind: "llm" })); }} icon={<Bot className="size-5" />} title="AI agent" text="Your instructions, on your own model account (Gemini, Claude, OpenAI or OpenRouter), with allow-listed CMC tools." />
            <Choice active={chosen && f.executionKind === "external"} onClick={() => { setChosen(true); setF((x) => ({ ...x, executionKind: "external" })); }} icon={<Globe className="size-5" />} title="Bring your own" text="Register an HTTPS endpoint that speaks sandora.agent.v1." />
            {f.executionKind === "external" && (
              <div className="sm:col-span-3">
                <Label>Listing type</Label>
                <Select value={f.type} onChange={(e) => set("type", e.target.value as "agent" | "tool")} className="max-w-xs">
                  <option value="agent">AI agent (hosted by you)</option>
                  <option value="tool">Deterministic tool (hosted by you)</option>
                </Select>
              </div>
            )}
          </div>
        )}

        {step === 1 && (
          <div className="mt-4 space-y-4">
            <div>
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={f.name} maxLength={60} onChange={(e) => set("name", e.target.value)} placeholder="Drawdown Radar" />
            </div>
            <div>
              <Label htmlFor="desc" hint={`${f.description.length}/600`}>Description</Label>
              <Textarea id="desc" rows={4} value={f.description} maxLength={600} onChange={(e) => set("description", e.target.value)} placeholder="What does it do, with which data, and what are its limits?" />
            </div>
            <div>
              <Label htmlFor="cat">Category</Label>
              <Select id="cat" value={f.category} onChange={(e) => set("category", e.target.value)}>
                {catalog.categories.map((c: string) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="mt-4">
            <p className="text-sm text-muted">The orchestrator routes requests to you by capability, and mandatory benchmarks are chosen per capability. Declare only what you can deliver.</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {caps.map((c) => (
                <label key={c.id} className={clsx("flex cursor-pointer gap-3 rounded-xl border p-3", f.capabilities.includes(c.id) ? "border-brand-500 bg-brand-50" : "border-line")}>
                  <input type="checkbox" className="mt-0.5 size-4" checked={f.capabilities.includes(c.id)} onChange={(e) => set("capabilities", e.target.checked ? [...f.capabilities, c.id].slice(0, 8) : f.capabilities.filter((x) => x !== c.id))} />
                  <span>
                    <span className="block text-sm font-medium text-ink">{c.name}</span>
                    <span className="block text-xs text-muted">{c.category} · {c.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {step === 3 && f.executionKind === "template" && (
          <div className="mt-4 space-y-4">
            <div>
              <Label htmlFor="tpl">Template</Label>
              <Select
                id="tpl"
                value={f.template}
                onChange={(e) => {
                  const t = catalog.templates.find((x: Any) => x.id === e.target.value);
                  setF((x) => ({ ...x, template: e.target.value as DraftForm["template"], templateConfig: t?.defaultConfig ?? {} }));
                }}
              >
                {catalog.templates.map((t: Any) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </Select>
              <p className="mt-1 text-xs text-muted">{catalog.templates.find((t: Any) => t.id === f.template)?.description} Suited to: {catalog.templates.find((t: Any) => t.id === f.template)?.capabilities.join(", ")}.</p>
            </div>
            {f.template === "metric_screener" && <ScreenerConfig value={f.templateConfig} onChange={(v) => set("templateConfig", v)} />}
            {f.template === "peg_monitor" && (
              <div>
                <Label htmlFor="thr" hint="%">Depeg alert threshold</Label>
                <Input id="thr" type="number" step="0.01" min={0.01} max={20} value={f.templateConfig.depegThresholdPct ?? 0.5} onChange={(e) => set("templateConfig", { depegThresholdPct: Number(e.target.value) })} className="max-w-40" />
              </div>
            )}
            {f.template === "basket_valuation" && (
              <label className="flex items-center gap-2 text-sm text-ink-2">
                <input type="checkbox" className="size-4" checked={f.templateConfig.reportWeights !== false} onChange={(e) => set("templateConfig", { reportWeights: e.target.checked })} /> Report portfolio weights
              </label>
            )}
          </div>
        )}

        {step === 3 && f.executionKind === "llm" && (
          <div className="mt-4 space-y-4">
            <div>
              <Label htmlFor="ins" hint="treated as untrusted data by the platform">Instructions</Label>
              <Textarea id="ins" rows={8} value={f.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="You analyze… Always report figures as claims with metric names and timestamps…" />
            </div>
            <ModelAccount f={f} set={set} providers={catalog.modelProviders} editing={!!listingId} />
          </div>
        )}

        {step === 3 && f.executionKind === "external" && (
          <div className="mt-4 space-y-4">
            <Notice>
              Your endpoint receives a POST with the sandora.agent.v1 input (task, resolved asset identities, holdings when permitted) and must reply with the v1 output JSON. It never receives Sandora&apos;s CoinMarketCap key or raw CMC payloads. HTTPS only; private networks, redirects and oversized responses are blocked.
            </Notice>
            <div>
              <Label htmlFor="url">Endpoint URL</Label>
              <Input id="url" value={f.externalUrl} onChange={(e) => set("externalUrl", e.target.value)} placeholder="https://agents.example.com/sandora" />
              {catalog.allowedDevOrigins?.length > 0 && <p className="mt-1 text-xs text-muted">Development origins allowed over HTTP: {catalog.allowedDevOrigins.join(", ")}</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor="auth">Authentication</Label>
                <Select id="auth" value={f.externalAuthType} onChange={(e) => set("externalAuthType", e.target.value as DraftForm["externalAuthType"])}>
                  <option value="none">None</option>
                  <option value="bearer">Bearer token</option>
                  <option value="header">Custom header</option>
                </Select>
              </div>
              {f.externalAuthType === "header" && (
                <div>
                  <Label htmlFor="hn">Header name</Label>
                  <Input id="hn" value={f.externalAuthHeaderName} onChange={(e) => set("externalAuthHeaderName", e.target.value)} placeholder="x-api-key" />
                </div>
              )}
              {f.externalAuthType !== "none" && (
                <div>
                  <Label htmlFor="sec" hint={listingId ? "leave blank to keep" : "encrypted at rest"}>Secret</Label>
                  <Input id="sec" type="password" value={f.externalAuthSecret} onChange={(e) => set("externalAuthSecret", e.target.value)} autoComplete="off" />
                </div>
              )}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="mt-4 space-y-5">
            {f.executionKind === "template" && (
              <Notice>Templates use a fixed, reviewed tool set: {catalog.templates.find((t: Any) => t.id === f.template)?.tools.join(", ")}. All data flows through the Sandora gateway with caching and attribution.</Notice>
            )}
            {f.executionKind === "external" && <Notice>External agents bring their own data. Their factual claims are still validated against CoinMarketCap reference data before anyone is charged.</Notice>}
            {f.executionKind === "llm" && (
              <div>
                <div className="text-sm font-medium text-ink">CoinMarketCap tools (gateway)</div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {[...catalog.tools.map((t: Any) => ({ id: t.id, label: t.label, live: true })), ...catalog.mcpTools.map((t: Any) => ({ id: t.id, label: `${t.label} (MCP)`, live: t.live }))].map((t: Any) => (
                    <label key={t.id} className="flex items-center gap-2 text-sm text-ink-2">
                      <input type="checkbox" className="size-4" checked={f.cmcTools.includes(t.id)} onChange={(e) => set("cmcTools", e.target.checked ? [...f.cmcTools, t.id] : f.cmcTools.filter((x) => x !== t.id))} />
                      {t.label} {!t.live && <Badge tone="neutral">not discovered</Badge>}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div>
              <div className="text-sm font-medium text-ink">Official CoinMarketCap Skills</div>
              <p className="text-xs text-muted">Pinned to commit {String(catalog.skillsCommit).slice(0, 10)} of the official repository. Skills grant gateway tools and reviewed guidance; no downloaded scripts are executed.</p>
              <div className="mt-2 space-y-2">
                {catalog.skills.map((s: Any) => (
                  <label key={s.id} className={clsx("flex gap-3 rounded-xl border p-3", s.status !== "supported" ? "border-line bg-surface opacity-70" : f.skills.includes(s.id) ? "border-brand-500 bg-brand-50" : "border-line")}>
                    <input type="checkbox" className="mt-0.5 size-4" disabled={s.status !== "supported"} checked={f.skills.includes(s.id)} onChange={(e) => set("skills", e.target.checked ? [...f.skills, s.id] : f.skills.filter((x) => x !== s.id))} />
                    <span>
                      <span className="block text-sm font-medium text-ink">{s.name} <span className="font-mono text-xs text-subtle">{s.id}</span></span>
                      <span className="block text-xs text-muted">{s.status === "supported" ? s.description : s.unsupportedReason}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="price" hint="USDC per execution">Price per run</Label>
              <Input id="price" inputMode="decimal" value={f.priceUsd} onChange={(e) => set("priceUsd", e.target.value)} />
              {priceAtomic !== null && <p className="mt-1 text-xs text-muted">You receive {usd(Math.round(priceAtomic * 0.9))} · platform fee {usd(Math.round(priceAtomic * 0.1))} (10%)</p>}
            </div>
            <div>
              <Label htmlFor="payout" hint="optional">Creator payout address</Label>
              <Input id="payout" value={f.payoutAddress} onChange={(e) => set("payoutAddress", e.target.value)} placeholder="0x…" />
            </div>
            <div>
              <Label htmlFor="lat" hint="ms">Expected latency</Label>
              <Input id="lat" type="number" min={50} max={60000} value={f.expectedLatencyMs} onChange={(e) => set("expectedLatencyMs", Number(e.target.value))} />
            </div>
            <div>
              <Label htmlFor="to" hint="ms">Timeout</Label>
              <Input id="to" type="number" min={1000} max={60000} value={f.timeoutMs} onChange={(e) => set("timeoutMs", Number(e.target.value))} />
            </div>
            <div>
              <Label htmlFor="mtc">Max tool calls per run</Label>
              <Input id="mtc" type="number" min={0} max={20} value={f.maxToolCalls} onChange={(e) => set("maxToolCalls", Number(e.target.value))} />
            </div>
            <div>
              <Label htmlFor="chains" hint="comma separated, optional">Supported chains</Label>
              <Input id="chains" value={f.supportedChains} onChange={(e) => set("supportedChains", e.target.value)} placeholder="ethereum, base" />
            </div>
            {listingId && (
              <div className="sm:col-span-2">
                <Label htmlFor="cl">Changelog for this version</Label>
                <Input id="cl" value={f.changelog} onChange={(e) => set("changelog", e.target.value)} />
              </div>
            )}
          </div>
        )}

        {step === 6 && (
          <div className="mt-4 space-y-4">
            <div>
              <div className="text-sm font-medium text-ink">Permission preview</div>
              <ul className="mt-2 space-y-1 text-sm text-ink-2">
                {permissions.map((p) => (
                  <li key={p}>• {catalog.permissions.find((x: Any) => x.id === p)?.label ?? p}</li>
                ))}
              </ul>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Mini label="Type" value={`${f.type === "agent" ? "AI agent" : "Tool"} · ${f.executionKind}`} />
              <Mini label="Price / run" value={priceAtomic !== null ? usd(priceAtomic) : "invalid"} />
              <Mini label="Estimated cost per run to users" value={priceAtomic !== null ? `${usd(priceAtomic)} + CMC data` : "—"} />
            </div>
            <details>
              <summary className="text-sm font-medium text-brand-600">Request payload</summary>
              <pre className="mt-2 max-h-80 overflow-auto rounded-xl bg-surface p-3 text-xs">{JSON.stringify({ ...toPayload(f), externalAuthSecret: f.externalAuthSecret ? "••••" : undefined, modelApiKey: f.modelApiKey ? "••••" : undefined }, null, 2)}</pre>
            </details>
            <p className="text-sm text-muted">Saving creates a draft. Next you test it in the playground, run the mandatory benchmarks, and publish once they pass.</p>
          </div>
        )}

        {err && step !== 6 && <p className="mt-4 text-sm text-warn">{err}</p>}
        {error && <Notice tone="bad" className="mt-4">{error}</Notice>}
        {saved && <Notice tone="ok" className="mt-4">Draft saved.</Notice>}

        <div className="mt-6 flex items-center justify-between border-t border-line pt-4">
          <Button variant="secondary" disabled={step === 0 || (!!listingId && step === 1)} onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
          <div className="flex gap-2">
            {listingId && step !== 6 && (
              <Button variant="secondary" disabled={busy} onClick={save}>
                Save draft
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              <Button disabled={!!err} onClick={() => setStep((s) => s + 1)}>
                Continue
              </Button>
            ) : (
              <Button disabled={busy || [0, 1, 2, 3, 4, 5].some((i) => stepError(i))} onClick={save}>
                {busy && <Spinner />} {listingId ? "Save draft" : "Create draft"}
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

/** The creator's own model account: provider, model and API key. Sandora never runs a creator's agent on its own model. */
function ModelAccount({ f, set, providers, editing }: { f: DraftForm; set: <K extends keyof DraftForm>(k: K, v: DraftForm[K]) => void; providers: Any[]; editing: boolean }) {
  const provider = providers.find((p) => p.id === f.modelProvider) ?? providers[0];
  const custom = provider.customModels || (f.model !== "" && !provider.models.includes(f.model));
  return (
    <div className="space-y-4 rounded-2xl border border-line bg-surface p-4">
      <div>
        <div className="text-sm font-semibold text-ink">Your model account</div>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Your agent runs on your own model provider account, with your key: you pay your provider for what your agent uses, and you keep what users pay
          for your agent (minus the 10% platform fee). Sandora never runs your agent on its own model. Your key is stored encrypted and is only used to run this agent.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="mprov">Provider</Label>
          <Select
            id="mprov"
            value={provider.id}
            onChange={(e) => {
              const next = providers.find((p) => p.id === e.target.value);
              set("modelProvider", e.target.value);
              set("model", next?.models?.[0] ?? "");
              set("modelApiKey", "");
            }}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="model">Model</Label>
          {provider.customModels ? (
            <Input id="model" value={f.model} onChange={(e) => set("model", e.target.value.trim())} placeholder={provider.id === "openrouter" ? "for example meta-llama/llama-4-maverick" : "the model ID from your provider"} />
          ) : (
            <Select id="model" value={custom ? "" : f.model} onChange={(e) => set("model", e.target.value)}>
              <option value="" disabled>Choose a model</option>
              {provider.models.map((m: string) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </Select>
          )}
        </div>
      </div>
      <div>
        <Label htmlFor="mkey" hint={f.modelKeyHint ? `saved key ends in …${f.modelKeyHint}; leave blank to keep it` : "stored encrypted"}>Your {provider.name} API key</Label>
        <Input id="mkey" type="password" autoComplete="off" value={f.modelApiKey} onChange={(e) => set("modelApiKey", e.target.value)} placeholder={editing && f.modelKeyHint ? "••••••••" + f.modelKeyHint : provider.keyHint} className="max-w-md" />
        <p className="mt-1 text-xs text-muted">{provider.keyHint}.</p>
      </div>
    </div>
  );
}

function Choice({ active, onClick, icon, title, text, disabled, note }: { active: boolean; onClick: () => void; icon: React.ReactNode; title: string; text: string; disabled?: boolean; note?: string }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={clsx("rounded-2xl border p-4 text-left transition-colors disabled:opacity-50", active ? "border-brand-500 bg-brand-50" : "border-line hover:border-line-2")}>
      <span className="flex size-9 items-center justify-center rounded-xl bg-white text-brand-600 shadow-sm">{icon}</span>
      <span className="mt-3 block font-semibold text-ink">{title}</span>
      <span className="mt-1 block text-xs leading-relaxed text-muted">{text}</span>
      {note && <span className="mt-2 block text-xs text-warn">{note}</span>}
    </button>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line px-3 py-2">
      <div className="text-xs text-subtle">{label}</div>
      <div className="text-sm font-medium text-ink">{value}</div>
    </div>
  );
}

function ScreenerConfig({ value, onChange }: { value: Any; onChange: (v: Any) => void }) {
  const metrics: string[] = value.metrics ?? [];
  const rules: Any[] = value.rules ?? [];
  return (
    <div className="space-y-4">
      <div>
        <div className="text-sm font-medium text-ink">Reported metrics</div>
        <div className="mt-2 flex flex-wrap gap-2">
          {METRICS.map((m) => (
            <label key={m} className={clsx("flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs", metrics.includes(m) ? "border-brand-500 bg-brand-50" : "border-line")}>
              <input type="checkbox" className="size-3.5" checked={metrics.includes(m)} onChange={(e) => onChange({ ...value, metrics: e.target.checked ? [...metrics, m].slice(0, 6) : metrics.filter((x) => x !== m) })} />
              {m}
            </label>
          ))}
        </div>
      </div>
      <div>
        <div className="text-sm font-medium text-ink">Threshold rules</div>
        <div className="mt-2 space-y-2">
          {rules.map((r, i) => (
            <div key={i} className="grid grid-cols-[1.3fr_70px_100px_1.5fr_auto] items-center gap-2">
              <Select aria-label="Metric" value={r.metric} onChange={(e) => onChange({ ...value, rules: rules.map((x, j) => (j === i ? { ...x, metric: e.target.value } : x)) })}>
                {METRICS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
              <Select aria-label="Operator" value={r.op} onChange={(e) => onChange({ ...value, rules: rules.map((x, j) => (j === i ? { ...x, op: e.target.value } : x)) })}>
                <option>{"<"}</option>
                <option>{">"}</option>
              </Select>
              <Input aria-label="Threshold" type="number" value={r.value} onChange={(e) => onChange({ ...value, rules: rules.map((x, j) => (j === i ? { ...x, value: Number(e.target.value) } : x)) })} />
              <Input aria-label="Label" value={r.label ?? ""} placeholder="Label" onChange={(e) => onChange({ ...value, rules: rules.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
              <button type="button" className="text-sm text-muted hover:text-bad" onClick={() => onChange({ ...value, rules: rules.filter((_, j) => j !== i) })}>
                Remove
              </button>
            </div>
          ))}
          {rules.length < 6 && (
            <button type="button" className="text-sm font-medium text-brand-600" onClick={() => onChange({ ...value, rules: [...rules, { metric: "percent_change_24h", op: "<", value: -5, label: "" }] })}>
              + Add rule
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
