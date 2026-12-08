import clsx from "clsx";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/** Small, accessible UI primitives (Tailwind). */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap";
const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-brand-600 text-white hover:bg-brand-700 shadow-sm",
  secondary: "bg-white text-ink border border-line-2 hover:bg-surface",
  ghost: "text-brand-600 hover:bg-brand-50",
  danger: "bg-white text-bad border border-bad/30 hover:bg-bad-bg",
};
const buttonSizes = { sm: "h-8 px-3 text-sm", md: "h-10 px-4 text-sm", lg: "h-12 px-5 text-base" };

export function Button({ variant = "primary", size = "md", className, ...props }: ComponentProps<"button"> & { variant?: ButtonVariant; size?: keyof typeof buttonSizes }) {
  return <button className={clsx(buttonBase, buttonVariants[variant], buttonSizes[size], className)} {...props} />;
}

export function ButtonLink({ variant = "primary", size = "md", className, ...props }: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: keyof typeof buttonSizes }) {
  return <Link className={clsx(buttonBase, buttonVariants[variant], buttonSizes[size], className)} {...props} />;
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={clsx("rounded-2xl border border-line bg-white", className)} {...props} />;
}

export function Badge({ tone = "neutral", className, children }: { tone?: "neutral" | "brand" | "ok" | "bad" | "warn" | "agent" | "tool"; className?: string; children: ReactNode }) {
  const tones = {
    neutral: "bg-surface-2 text-ink-2 border-line",
    brand: "bg-brand-50 text-brand-700 border-brand-100",
    ok: "bg-ok-bg text-ok border-ok/15",
    bad: "bg-bad-bg text-bad border-bad/15",
    warn: "bg-warn-bg text-warn border-warn/20",
    agent: "bg-agent-bg text-agent border-agent/15",
    tool: "bg-tool-bg text-tool border-tool/15",
  };
  return <span className={clsx("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium", tones[tone], className)}>{children}</span>;
}

export function TypeBadge({ type }: { type: string }) {
  return type === "agent" ? <Badge tone="agent">AI Agent</Badge> : <Badge tone="tool">Tool</Badge>;
}

export function Label({ children, htmlFor, hint }: { children: ReactNode; htmlFor?: string; hint?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-ink-2">
      {children}
      {hint && <span className="ml-2 font-normal text-subtle">{hint}</span>}
    </label>
  );
}

const field = "w-full rounded-xl border border-line-2 bg-white px-3 text-sm text-ink placeholder:text-subtle focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={clsx(field, "h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={clsx(field, "py-2", className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={clsx(field, "h-10 pr-8", className)} {...props} />;
}

export function Notice({ tone = "info", title, children, className }: { tone?: "info" | "warn" | "bad" | "ok"; title?: string; children?: ReactNode; className?: string }) {
  const tones = { info: "border-brand-100 bg-brand-50 text-brand-800", warn: "border-warn/25 bg-warn-bg text-warn", bad: "border-bad/20 bg-bad-bg text-bad", ok: "border-ok/20 bg-ok-bg text-ok" };
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={clsx("rounded-xl border px-4 py-3 text-sm", tones[tone], className)}>
      {title && <div className="font-semibold">{title}</div>}
      {children && <div className={clsx(title && "mt-0.5", "leading-relaxed")}>{children}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={clsx("inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-2 px-6 py-10 text-center">
      <div className="font-semibold text-ink">{title}</div>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-white px-4 py-3">
      <div className="text-xs font-medium uppercase tracking-wide text-subtle">{label}</div>
      <div className="mt-1 text-lg font-semibold text-ink tabular">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

const STATUS_TONES: Record<string, "neutral" | "brand" | "ok" | "bad" | "warn"> = {
  completed: "ok",
  succeeded: "ok",
  settled: "ok",
  approved: "ok",
  passed: "ok",
  verified: "ok",
  accepted: "ok",
  healthy: "ok",
  partial: "warn",
  partially_verified: "warn",
  awaiting_approval: "brand",
  needs_input: "warn",
  planning: "brand",
  running: "brand",
  pending: "neutral",
  authorized: "brand",
  submitted: "brand",
  draft: "neutral",
  paused: "warn",
  stale: "warn",
  error: "warn",
  unverifiable: "neutral",
  validation_unavailable: "neutral",
  voided: "neutral",
  skipped: "neutral",
  superseded: "neutral",
  cancelled: "neutral",
  expired: "neutral",
  failed: "bad",
  rejected: "bad",
  contradicted: "bad",
  suspended: "bad",
  timeout: "bad",
  invalid_output: "bad",
  policy_violation: "bad",
  refund_pending: "warn",
  refunded: "neutral",
  unhealthy: "bad",
};

export function StatusPill({ status }: { status: string }) {
  return <Badge tone={STATUS_TONES[status] ?? "neutral"}>{status.replace(/_/g, " ")}</Badge>;
}

export function Table({ columns, rows, className, empty }: { columns: ReactNode[]; rows: ReactNode[][]; className?: string; empty?: string }) {
  return (
    <div className={clsx("overflow-x-auto rounded-xl border border-line", className)}>
      <table className="w-full text-left text-sm">
        <thead className="bg-surface text-xs uppercase tracking-wide text-subtle">
          <tr>
            {columns.map((c, i) => (
              <th key={i} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-6 text-center text-muted">
                {empty ?? "Nothing to show yet."}
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr key={i} className="align-top">
                {r.map((cell, j) => (
                  <td key={j} className="px-3 py-2 text-ink-2 tabular">
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
