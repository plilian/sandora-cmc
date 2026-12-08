import { pageUser } from "@/lib/guard";
import { PageHeader } from "@/components/ui";
import { ListingForm } from "@/components/listing-form";

export const metadata = { title: "New listing" };

export default async function NewListingPage({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  await pageUser("/studio/new");
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <PageHeader title="New listing" subtitle="A focused, step-by-step builder. You can change everything until you publish." />
      <ListingForm preset={sp.template} />
    </div>
  );
}
