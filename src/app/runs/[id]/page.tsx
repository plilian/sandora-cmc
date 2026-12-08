import { pageUser } from "@/lib/guard";
import { RunView } from "@/components/run-view";

export const metadata = { title: "Run" };

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await pageUser(`/runs/${id}`);
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <RunView id={id} />
    </div>
  );
}
