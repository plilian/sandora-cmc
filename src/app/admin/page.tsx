import { pageUser } from "@/lib/guard";
import { Admin } from "@/components/admin";
import { Notice } from "@/components/ui";

export const metadata = { title: "Administration" };

export default async function AdminPage() {
  const u = await pageUser("/admin");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {u.role === "admin" ? (
        <Admin />
      ) : (
        <Notice tone="bad" title="Administrators only">
          This area is restricted. Administrator accounts are designated through the ADMIN_EMAILS server setting.
        </Notice>
      )}
    </div>
  );
}
