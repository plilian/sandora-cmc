import { Marketplace } from "@/components/marketplace";

export const metadata = { title: "Marketplace" };

export default function MarketplacePage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Marketplace />
    </div>
  );
}
