import { pageUser } from "@/lib/guard";
import { MyAgents } from "@/components/my-agents";

export const metadata = { title: "My agents" };

export default async function MyAgentsPage() {
  await pageUser("/my-agents");
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <MyAgents />
    </div>
  );
}
