import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { listings } from "@/lib/db/schema";
import { bootstrap } from "@/lib/bootstrap";

describe("start-up benchmarks", () => {
  it("checks a first-party listing paused at an earlier start again, and brings it back when it passes", async () => {
    const db = await getDb();
    await bootstrap(); // the first start benchmarks every first-party listing
    await db.update(listings).set({ status: "paused", statusReason: "Mandatory benchmark failed at start-up — paused until fixed." }).where(eq(listings.id, "marketdna"));
    await db.update(listings).set({ status: "paused", statusReason: "Paused by an admin." }).where(eq(listings.id, "tokenguard"));

    await bootstrap(); // the next start

    const [market] = await db.select().from(listings).where(eq(listings.id, "marketdna"));
    expect(market.status).toBe("approved");
    expect(market.statusReason).toBeNull();
    const [token] = await db.select().from(listings).where(eq(listings.id, "tokenguard"));
    expect(token.status).toBe("paused");
    expect(token.statusReason).toBe("Paused by an admin.");
  });
});
