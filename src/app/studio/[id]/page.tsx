import { Suspense } from "react";
import { pageUser } from "@/lib/guard";
import { StudioWorkspace } from "@/components/studio-workspace";

export const metadata = { title: "Studio" };

export default async function StudioListingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await pageUser(`/studio/${id}`);
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Suspense>
        <StudioWorkspace id={id} />
      </Suspense>
    </div>
  );
}
