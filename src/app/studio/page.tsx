import Link from "next/link";
import { Plus } from "lucide-react";
import { desc, eq } from "drizzle-orm";
import { pageUser } from "@/lib/guard";
import { getDb } from "@/lib/db/client";
import { listings } from "@/lib/db/schema";
import { ButtonLink, Empty, PageHeader, StatusPill, TypeBadge } from "@/components/ui";

export const metadata = { title: "Create" };

export default async function StudioPage() {
  const user = await pageUser("/studio");
  const db = await getDb();
  const mine = (await db.select().from(listings).where(eq(listings.creatorId, user.id)).orderBy(desc(listings.updatedAt))).filter((l) => l.status !== "removed");
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <PageHeader
        title="Agent Studio"
        subtitle="Build a deterministic tool from an approved template, an AI agent on your own model account with allow-listed CoinMarketCap tools, or register your own hosted agent. You keep 90% of every run."
        actions={
          <ButtonLink href="/studio/new">
            <Plus className="size-4" /> New listing
          </ButtonLink>
        }
      />
      <div className="mb-8 grid gap-3 text-sm sm:grid-cols-4">
        {["Configure", "Test in playground", "Pass mandatory benchmarks", "Publish & earn"].map((s, i) => (
          <div key={s} className="rounded-xl border border-line bg-surface px-4 py-3">
            <span className="text-xs font-semibold text-brand-600">Step {i + 1}</span>
            <div className="font-medium text-ink">{s}</div>
          </div>
        ))}
      </div>
      {mine.length === 0 ? (
        <Empty title="No listings yet" action={<ButtonLink href="/studio/new">Create your first listing</ButtonLink>}>
          Start from a template — a metric screener takes about two minutes to configure, test and benchmark.
        </Empty>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {mine.map((l) => (
            <li key={l.id}>
              <Link href={`/studio/${l.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-surface">
                <span className="flex items-center gap-2">
                  <span className="font-medium text-ink">{l.name}</span>
                  <TypeBadge type={l.type} />
                </span>
                <StatusPill status={l.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
