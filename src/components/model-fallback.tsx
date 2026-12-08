"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, CheckCircle2, MessageSquare, RotateCcw, X } from "lucide-react";
import { api } from "@/lib/client";
import { Button, Notice } from "@/components/ui";

/**
 * Shown when every configured AI model failed and the run was planned in rule-based mode (the Gemini free tier being
 * busy is the usual cause). A popup explains it once per run; an inline notice stays on the page and can reopen it.
 */

export interface ModelStatus {
  mode: "model" | "fallback_model" | "rules_fallback" | "rules";
  provider: string | null;
  model: string | null;
  reason?: "rate_limited" | "unauthorized" | "unreachable" | "unavailable" | "invalid_output";
}

function reasonText(s: ModelStatus): string {
  const gemini = s.provider === "gemini";
  const name = gemini ? "Gemini" : s.provider === "anthropic" ? "Claude" : s.provider === "openai" ? "the OpenAI model" : "the AI model";
  switch (s.reason) {
    case "rate_limited":
      return gemini
        ? "This site's free Gemini key has reached its usage limit for the moment. Sandora tried every free Gemini model it can use, and all of them are busy."
        : `${name[0].toUpperCase()}${name.slice(1)} has reached its usage limit for the moment.`;
    case "unauthorized":
      return `The ${gemini ? "Gemini " : ""}API key on this site isn't working right now.`;
    case "unreachable":
      return `${name[0].toUpperCase()}${name.slice(1)} couldn't be reached just now.`;
    default:
      return `None of the ${gemini ? "free Gemini " : ""}models gave a usable answer just now.`;
  }
}

const seenKey = (id: string) => `sandora:model-notice:${id}`;

function alreadySeen(id: string) {
  try {
    return sessionStorage.getItem(seenKey(id)) === "1";
  } catch {
    return false;
  }
}

function markSeen(id: string) {
  try {
    sessionStorage.setItem(seenKey(id), "1");
  } catch {
    // Storage can be unavailable (private mode, embedded views); the popup then simply shows again on reload.
  }
}

export function ModelFallbackNotice({ workflow, status }: { workflow: { id: string; query: string; preference: string; budgetAtomic: string | number }; status: ModelStatus }) {
  const [open, setOpen] = useState(() => !alreadySeen(workflow.id));

  function close() {
    markSeen(workflow.id);
    setOpen(false);
  }

  return (
    <>
      <Notice tone="warn" title="Rule-based mode for this run">
        <span>{reasonText(status)} Every number is still checked against CoinMarketCap. </span>
        <button type="button" onClick={() => setOpen(true)} className="font-medium text-brand-600 underline-offset-2 hover:underline">
          See your options
        </button>
      </Notice>
      {/* Portal to <body>: the run page's spacing rules (and any future transformed ancestor) must not affect a full-screen overlay. */}
      {open && typeof document !== "undefined" && createPortal(<ModelFallbackDialog workflow={workflow} status={status} onClose={close} />, document.body)}
    </>
  );
}

function ModelFallbackDialog({
  workflow,
  status,
  onClose,
}: {
  workflow: { id: string; query: string; preference: string; budgetAtomic: string | number };
  status: ModelStatus;
  onClose: () => void;
}) {
  const router = useRouter();
  const primary = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const canRetry = status.reason === "rate_limited" || status.reason === "unreachable";

  useEffect(() => {
    primary.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    // Keep the page behind the dialog from scrolling while it is open.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  async function retry() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ id: string }>("/api/workflows", {
        method: "POST",
        json: { query: workflow.query, preference: workflow.preference, budgetUsd: (Number(workflow.budgetAtomic) / 1e6).toString() },
      });
      onClose();
      router.push(`/runs/${r.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="model-fallback-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <h2 id="model-fallback-title" className="text-lg font-semibold text-ink">
            The AI model isn&apos;t available right now
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-muted hover:bg-surface hover:text-ink">
            <X className="size-5" />
          </button>
        </div>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{reasonText(status)}</p>
        <p className="mt-2 text-[15px] leading-relaxed text-ink-2">
          So Sandora read your question with its built-in rules instead. The results are complete and every number is still checked against CoinMarketCap.
          Unusual wording may be understood less well than with AI.
        </p>

        <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-subtle">What you can do</h3>
        <ul className="mt-2 space-y-3">
          <Option icon={<CheckCircle2 className="size-5 text-ok" />} title="Continue with the rule-based results" text="Nothing else to do. This run carries on as normal." />
          <Option
            icon={<Bot className="size-5 text-brand-600" />}
            title="Ask through Claude"
            text="Add Sandora to Claude as a connector. Claude does the AI part with your own Claude account, and Sandora supplies the checked CoinMarketCap data."
            link={{ href: "/docs#mcp-apps", label: "How to connect Claude" }}
          />
          <Option
            icon={<MessageSquare className="size-5 text-brand-600" />}
            title="Ask through ChatGPT"
            text="Add Sandora to ChatGPT in developer mode. ChatGPT does the AI part, and Sandora supplies the checked data."
            link={{ href: "/docs#mcp-apps", label: "How to connect ChatGPT" }}
          />
          {canRetry && (
            <Option
              icon={<RotateCcw className="size-5 text-muted" />}
              title="Try again in a minute"
              text={status.reason === "rate_limited" ? "Free per-minute limits reset quickly. A new run uses AI again as soon as a model is free." : "The connection problem may be temporary."}
            />
          )}
        </ul>

        {err && (
          <Notice tone="bad" className="mt-4">
            {err}
          </Notice>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {canRetry && (
            <Button variant="secondary" onClick={retry} disabled={busy}>
              <RotateCcw className="size-4" /> Try again now
            </Button>
          )}
          <Button ref={primary} onClick={onClose}>
            Continue with rule-based
          </Button>
        </div>
      </div>
    </div>
  );
}

function Option({ icon, title, text, link }: { icon: React.ReactNode; title: string; text: string; link?: { href: string; label: string } }) {
  return (
    <li className="flex gap-3 rounded-xl border border-line p-3">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block font-medium text-ink">{title}</span>
        <span className="block text-sm text-ink-2">{text}</span>
        {link && (
          <Link href={link.href} className="mt-1 inline-block text-sm font-medium text-brand-600 hover:underline">
            {link.label} →
          </Link>
        )}
      </span>
    </li>
  );
}
