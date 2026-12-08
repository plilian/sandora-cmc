import { handle, json } from "@/lib/http";
import { searchListings } from "@/lib/registry/public";
import { parseUsdc } from "@/lib/money";

export const GET = handle(async (req: Request) => {
  const u = new URL(req.url).searchParams;
  const maxPrice = u.get("maxPrice");
  const minScore = u.get("minScore");
  const listings = await searchListings({
    query: u.get("q") ?? undefined,
    category: u.get("category") ?? undefined,
    type: u.get("type") ?? undefined,
    maxPriceAtomic: maxPrice && /^\d+(\.\d{1,6})?$/.test(maxPrice) ? parseUsdc(maxPrice) : undefined,
    minScore: minScore ? Number(minScore) : undefined,
    includeUnavailable: u.get("available") === "all",
  });
  return json({ listings });
});
