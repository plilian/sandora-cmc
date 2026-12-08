import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { NavigationProgress } from "@/components/navigation-progress";
import { currentUser } from "@/lib/auth/session";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "Sandora — Crypto intelligence from the right agents", template: "%s · Sandora" },
  description:
    "Ask anything about crypto markets. Sandora finds, executes and validates the right specialized agents and tools, checks market facts against CoinMarketCap and shows the cost before you run.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentUser().catch(() => null);
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <NavigationProgress />
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
          Skip to content
        </a>
        <SiteHeader user={user ? { id: user.id, name: user.name, email: user.email, role: user.role, guest: user.guest } : null} guestEnabled={config().demo.guestEnabled} />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
