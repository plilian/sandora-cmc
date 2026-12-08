/** Shown at once while the next page loads on the server. */
export default function Loading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="animate-pulse space-y-4">
        <div className="h-4 w-40 rounded bg-surface-2" />
        <div className="h-8 w-2/3 rounded-lg bg-surface-2" />
        <div className="h-4 w-1/2 rounded bg-surface-2" />
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          <div className="h-28 rounded-2xl bg-surface-2" />
          <div className="h-28 rounded-2xl bg-surface-2" />
          <div className="h-28 rounded-2xl bg-surface-2" />
        </div>
        <div className="h-64 rounded-2xl bg-surface-2" />
      </div>
    </div>
  );
}
