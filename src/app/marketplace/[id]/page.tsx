import { currentUser } from "@/lib/auth/session";
import { ListingDetail } from "@/components/listing-detail";

export const metadata = { title: "Listing" };

export default async function ListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <ListingDetail id={id} signedIn={!!user} />
    </div>
  );
}
