import { pageUser } from "@/lib/guard";
import { Dashboard } from "@/components/dashboard";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const u = await pageUser("/dashboard");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Dashboard name={u.name} guest={u.guest} />
    </div>
  );
}
