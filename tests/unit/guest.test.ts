import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { users, wallets } from "@/lib/db/schema";
import { createGuestUser, createUser, isGuestEmail, verifyLogin } from "@/lib/auth/users";
import { createDraft, type DraftInput } from "@/lib/studio/service";
import { createWorkflow } from "@/lib/orchestrator/workflows";
import { waitForWorkflow } from "../support/helpers";

describe("one-click demo (guest) sessions", () => {
  it("creates a password-less guest account with simulated credit that can run a workflow", async () => {
    const r = await createGuestUser();
    if ("error" in r) throw new Error(r.error);
    const db = await getDb();
    const [u] = await db.select().from(users).where(eq(users.id, r.id));
    expect(isGuestEmail(u.email)).toBe(true);
    expect(u.role).toBe("user");
    expect(u.passwordHash).toBeNull();
    expect(u.name).toMatch(/^Guest [A-Z0-9]{4}$/);
    const [w] = await db.select().from(wallets).where(eq(wallets.userId, r.id));
    expect(w.rail).toBe("simulated");
    expect(w.balanceAtomic).toBe(5_000_000n);

    // A guest account cannot be signed into with a password.
    expect(await verifyLogin({ email: u.email, password: "anything-at-all" })).toBeNull();

    const id = await createWorkflow({ id: r.id }, { query: "What is the current Bitcoin price and 24-hour volume?", preference: "balanced", budgetUsd: "1" });
    const done = await waitForWorkflow(id, ["completed", "partial", "failed"]);
    expect(done.status).toBe("completed");
  });

  it("reserves the guest email domain", async () => {
    const r = await createUser({ email: "someone@guest.sandora.invalid", name: "Imposter", password: "correct-horse-battery" });
    expect("error" in r).toBe(true);
  });

  it("does not let guests register externally hosted agents", async () => {
    const r = await createGuestUser();
    if ("error" in r) throw new Error(r.error);
    const draft: DraftInput = {
      type: "agent",
      name: "Outside Agent",
      description: "An externally hosted agent that a guest session should not be able to register.",
      category: "Market Intelligence",
      capabilities: ["market.quote"],
      executionKind: "external",
      externalUrl: "https://agent.example.com/run",
      externalAuthType: "none",
      cmcTools: [],
      skills: [],
      priceUsd: "0.05",
      payoutAddress: "",
      expectedLatencyMs: 1500,
      timeoutMs: 10000,
      maxToolCalls: 3,
      supportedChains: [],
    };
    await expect(createDraft({ id: r.id, role: "user", guest: true }, draft)).rejects.toThrow(/full account/);
  });
});
