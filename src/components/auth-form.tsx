"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, startGuestSession } from "@/lib/client";
import { Button, Card, Input, Label, Notice } from "@/components/ui";
import { Logo } from "@/components/site-header";

export function AuthForm({ mode, guestEnabled = false }: { mode: "signin" | "signup"; guestEnabled?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await api(mode === "signin" ? "/api/auth/login" : "/api/auth/signup", {
        method: "POST",
        json: mode === "signin" ? { email: fd.get("email"), password: fd.get("password") } : { email: fd.get("email"), name: fd.get("name"), password: fd.get("password") },
      });
      router.push(safeNext);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function tryDemo() {
    setBusy(true);
    setError(null);
    try {
      await startGuestSession();
      router.push(safeNext);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-14">
      <div className="mb-6 text-center">
        <Logo size="lg" />
        <h1 className="mt-4 text-2xl font-bold text-ink">{mode === "signin" ? "Sign in" : "Create your account"}</h1>
        <p className="mt-1 text-sm text-muted">{mode === "signin" ? "Welcome back." : "One account to run agents and to publish your own."}</p>
      </div>
      <Card className="p-6">
        <form onSubmit={onSubmit} className="space-y-4">
          {mode === "signup" && (
            <div>
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" required maxLength={80} autoComplete="name" />
            </div>
          )}
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" required autoComplete="email" />
          </div>
          <div>
            <Label htmlFor="password" hint={mode === "signup" ? "at least 10 characters" : undefined}>Password</Label>
            <Input id="password" name="password" type="password" required minLength={mode === "signup" ? 10 : 1} autoComplete={mode === "signin" ? "current-password" : "new-password"} />
          </div>
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
          </Button>
          {mode === "signup" && (
            <p className="text-xs leading-relaxed text-muted">New accounts start with simulated test credit for trying paid agents. Simulated payments never move real funds and are labelled as such everywhere.</p>
          )}
        </form>
        {guestEnabled && (
          <div className="mt-5 border-t border-line pt-5">
            <Button type="button" variant="secondary" className="w-full" disabled={busy} onClick={tryDemo}>
              Try the demo without an account
            </Button>
            <p className="mt-2 text-center text-xs text-muted">Starts a guest session with simulated credit. No real money is used.</p>
          </div>
        )}
      </Card>
      <p className="mt-4 text-center text-sm text-muted">
        {mode === "signin" ? (
          <>No account? <Link className="font-medium text-brand-600" href={`/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`}>Get started</Link></>
        ) : (
          <>Already have an account? <Link className="font-medium text-brand-600" href={`/signin${next ? `?next=${encodeURIComponent(next)}` : ""}`}>Sign in</Link></>
        )}
      </p>
    </div>
  );
}
