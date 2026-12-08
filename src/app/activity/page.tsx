import { Suspense } from "react";
import { pageUser } from "@/lib/guard";
import { Activity } from "@/components/activity";

export const metadata = { title: "Activity" };

export default async function ActivityPage() {
  const u = await pageUser("/activity");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Suspense>
        <Activity userId={u.id} />
      </Suspense>
    </div>
  );
}
