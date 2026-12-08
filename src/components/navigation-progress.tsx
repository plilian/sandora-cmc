"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A thin bar at the top of the window from the moment an internal link is clicked until the new page is shown,
 * so a click always answers at once, even when the next page takes a moment on the server.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  // The page the click left from; the bar shows while we are still on it.
  const [leaving, setLeaving] = useState<string | null>(null);
  const active = leaving !== null && leaving === pathname;

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      setLeaving(window.location.pathname);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return (
    <div aria-hidden className={`pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px] transition-opacity duration-300 ${active ? "opacity-100" : "opacity-0"}`}>
      {active && <div className="nav-progress h-full rounded-r-full bg-brand-600 shadow-[0_0_8px_rgba(22,82,240,.5)]" />}
    </div>
  );
}
