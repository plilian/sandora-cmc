"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { ChevronDown, Menu, PlayCircle, X } from "lucide-react";
import { api, startGuestSession } from "@/lib/client";

export interface HeaderUser {
  id: string;
  name: string;
  email: string;
  role: string;
  guest: boolean;
}

/** Sandora mark: a sparkle (the oracle) above desert dunes (sand): intelligence hidden beneath the noise. */
export function SandoraMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="currentColor" />
      <path d="M16 4.2q.8 4.8 5.6 5.6-4.8.8-5.6 5.6-.8-4.8-5.6-5.6 4.8-.8 5.6-5.6z" fill="#fff" />
      <path d="M0 21.5c5.5-4.6 10.4-5.6 15.6-4 5.2 1.6 10.4.9 16.4-3.3V24a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8z" fill="#fff" fillOpacity=".5" />
      <path d="M0 26.3c5-3.3 9.8-4.1 14.8-2.6 5.4 1.6 11 1 17.2-2.6V24a8 8 0 0 1-8 8H8a8 8 0 0 1-8-8z" fill="#fff" />
    </svg>
  );
}

export function Logo({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <span className={clsx("inline-flex items-center gap-2 font-bold tracking-tight text-ink", size === "lg" ? "text-2xl" : "text-xl")}>
      <SandoraMark className={clsx("text-brand-600", size === "lg" ? "size-8" : "size-7")} />
      Sandora
    </span>
  );
}

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/", label: "Workspace" },
  { href: "/marketplace", label: "Marketplace" },
  { href: "/studio", label: "Create" },
  { href: "/activity", label: "Activity" },
];

export function SiteHeader({ user, guestEnabled }: { user: HeaderUser | null; guestEnabled: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [startingDemo, setStartingDemo] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
    setMenu(false);
  }

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const nav = user ? NAV : [{ href: "/marketplace", label: "Marketplace" }, { href: "/#how-it-works", label: "How it works" }, { href: "/studio", label: "For builders" }];
  const active = (href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/runs") : pathname.startsWith(href.split("#")[0]) && href !== "/#how-it-works");

  async function tryDemo() {
    setStartingDemo(true);
    try {
      await startGuestSession();
      router.refresh();
    } catch {
      router.push("/signup");
    } finally {
      setStartingDemo(false);
    }
  }

  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    router.push("/");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="Sandora home">
          <Logo />
        </Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className={clsx("rounded-lg px-3 py-2 text-[15px] font-medium transition-colors", active(n.href) ? "text-brand-600" : "text-ink-2 hover:text-ink")}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 md:flex">
          {user ? (
            <div className="relative" ref={menuRef}>
              <button onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu" className="flex items-center gap-2 rounded-xl border border-line px-3 py-1.5 text-sm font-medium text-ink-2 hover:bg-surface">
                <span className="flex size-6 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">{user.name.slice(0, 1).toUpperCase()}</span>
                <span className="max-w-32 truncate">{user.name}</span>
                <ChevronDown className="size-4" aria-hidden />
              </button>
              {menu && (
                <div role="menu" className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-lg">
                  <div className="border-b border-line px-3 py-2 text-xs text-muted">{user.guest ? "Demo session with simulated credit" : user.email}</div>
                  {user.guest && <MenuLink href="/signup">Create a full account</MenuLink>}
                  <MenuLink href="/my-agents">My agents</MenuLink>
                  <MenuLink href="/activity?tab=wallet">Wallet & limits</MenuLink>
                  <MenuLink href="/dashboard#connect-ai">Connect your AI</MenuLink>
                  <MenuLink href="/docs">Docs</MenuLink>
                  {user.role === "admin" && <MenuLink href="/admin">Administration</MenuLink>}
                  <button role="menuitem" onClick={signOut} className="block w-full px-3 py-2 text-left text-sm text-ink-2 hover:bg-surface">
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <Link href="/signin" className="rounded-lg px-3 py-2 text-[15px] font-medium text-ink-2 hover:text-ink">
                Sign in
              </Link>
              {guestEnabled && (
                <button onClick={tryDemo} disabled={startingDemo} className="inline-flex items-center gap-1.5 rounded-xl border border-line-2 px-3.5 py-2 text-[15px] font-medium text-ink-2 hover:bg-surface disabled:opacity-60">
                  <PlayCircle className="size-4 text-brand-600" aria-hidden />
                  Try the demo
                </button>
              )}
              <Link href="/signup" className="rounded-xl bg-brand-600 px-4 py-2 text-[15px] font-semibold text-white shadow-sm hover:bg-brand-700">
                Get started
              </Link>
            </>
          )}
        </div>
        <button className="rounded-lg p-2 md:hidden" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open}>
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>
      {open && (
        <div className="border-t border-line bg-white px-4 py-3 md:hidden">
          <nav className="flex flex-col" aria-label="Mobile">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="rounded-lg px-2 py-2 font-medium text-ink-2">
                {n.label}
              </Link>
            ))}
            {user ? (
              <>
                {user.guest && <Link href="/signup" className="rounded-lg px-2 py-2 text-ink-2">Create a full account</Link>}
                <Link href="/my-agents" className="rounded-lg px-2 py-2 text-ink-2">My agents</Link>
                <Link href="/activity?tab=wallet" className="rounded-lg px-2 py-2 text-ink-2">Wallet & limits</Link>
                <Link href="/docs" className="rounded-lg px-2 py-2 text-ink-2">Docs</Link>
                {user.role === "admin" && <Link href="/admin" className="rounded-lg px-2 py-2 text-ink-2">Administration</Link>}
                <button onClick={signOut} className="rounded-lg px-2 py-2 text-left text-ink-2">Sign out</button>
              </>
            ) : (
              <>
                <Link href="/signin" className="rounded-lg px-2 py-2 text-ink-2">Sign in</Link>
                {guestEnabled && (
                  <button onClick={tryDemo} disabled={startingDemo} className="rounded-lg px-2 py-2 text-left text-ink-2">
                    Try the demo
                  </button>
                )}
                <Link href="/signup" className="rounded-lg px-2 py-2 font-semibold text-brand-600">Get started</Link>
              </>
            )}
          </nav>
        </div>
      )}
    </header>
  );
}

function MenuLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link role="menuitem" href={href} className="block px-3 py-2 text-sm text-ink-2 hover:bg-surface">
      {children}
    </Link>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <Logo />
          <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-2">
            Sand + Oracle: a network of AI agents uncovering the intelligence hidden beneath the noise of the crypto market.
          </p>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-muted">
            Market data provided by CoinMarketCap. Sandora is an independent project and is not affiliated with, certified by, or endorsed by CoinMarketCap. Nothing here is financial advice.
          </p>
        </div>
        <nav className="flex gap-6 text-[15px] text-ink-2" aria-label="Footer">
          <Link href="/marketplace" className="hover:text-ink">Marketplace</Link>
          <Link href="/docs" className="hover:text-ink">Docs</Link>
          <Link href="/terms" className="hover:text-ink">Terms</Link>
        </nav>
      </div>
    </footer>
  );
}
