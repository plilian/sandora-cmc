"use client";

/** Browser-side helpers: JSON fetch with error surfacing, and formatting of atomic USDC strings. */

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init?.json !== undefined ? { "content-type": "application/json" } : {}), ...init?.headers },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const details = (data as { details?: Array<{ path: string; message: string }> }).details;
    const detailText = Array.isArray(details) ? details.map((d) => `${d.path ? `${d.path}: ` : ""}${d.message}`).join("; ") : "";
    throw new ApiError(res.status, `${(data as { error?: string }).error ?? `Request failed (${res.status})`}${detailText ? ` — ${detailText}` : ""}`, details);
  }
  return data as T;
}

export function usd(atomic: string | number | bigint | null | undefined, opts: { min?: number; max?: number } = {}): string {
  if (atomic === null || atomic === undefined || atomic === "") return "—";
  const n = Number(atomic) / 1e6;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: opts.min ?? 2, maximumFractionDigits: opts.max ?? 4 })}`;
}

export function money(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (a >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
  return `$${n.toPrecision(4)}`;
}

export function pct(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(digits)}%`;
}

export function when(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
}

export function ms(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n >= 1000 ? `${(n / 1000).toFixed(1)}s` : `${n}ms`;
}

/** A reference figure with sensible precision: 47,759.84 for prices, 0.000239 for funding rates. */
export function refNumber(v: number): string {
  const a = Math.abs(v);
  return v.toLocaleString("en-US", { maximumFractionDigits: a >= 100 ? 2 : a >= 1 ? 4 : 6 });
}

export function fmtValue(v: unknown, unit?: string): string {
  if (typeof v === "number") {
    if (unit === "USD") return money(v);
    if (unit === "percent") return `${v.toFixed(Math.abs(v) < 1 ? 3 : 2)}%`;
    if (unit === "ratio") return v.toPrecision(4);
    return v.toLocaleString("en-US", { maximumFractionDigits: 6 });
  }
  return String(v ?? "—");
}

/** Starts (or reuses) a one-click demo session with simulated credit. */
export async function startGuestSession(): Promise<void> {
  await api("/api/auth/guest", { method: "POST" });
}
