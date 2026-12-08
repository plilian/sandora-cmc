import "server-only";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { config } from "../config";
import { getDb } from "../db/client";
import { apiKeys, creatorProfiles, spendingPolicies, users, wallets } from "../db/schema";
import { newId, newSecret } from "../ids";
import { audit } from "../audit";
import { sha256 } from "../security/crypto";
import { parseUsdc } from "../money";

export const SignupSchema = z.object({
  email: z.string().email().max(160).transform((s) => s.toLowerCase().trim()),
  name: z.string().min(1).max(80).trim(),
  password: z.string().min(10, "Use at least 10 characters").max(200),
});

export const LoginSchema = z.object({ email: z.string().email().transform((s) => s.toLowerCase().trim()), password: z.string().min(1).max(200) });

export const DEFAULT_POLICY = {
  maxPerTaskAtomic: parseUsdc("0.50"),
  maxPerWorkflowAtomic: parseUsdc("2.00"),
  dailyLimitAtomic: parseUsdc("10.00"),
  autoApproveBelowAtomic: parseUsdc("0.25"),
};

/** Guest accounts use a reserved, undeliverable domain (RFC 2606 `.invalid`), so they can never collide with a real address. */
export const GUEST_EMAIL_DOMAIN = "guest.sandora.invalid";

export function isGuestEmail(email: string) {
  return email.toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);
}

type NewAccount = { id: string; email: string; name: string; passwordHash: string | null; role: "user" | "admin"; action: "user.signup" | "user.guest_session" };

async function provisionAccount(a: NewAccount) {
  const db = await getDb();
  const cfg = config();
  await db.transaction(async (tx) => {
    await tx.insert(users).values({ id: a.id, email: a.email, name: a.name, passwordHash: a.passwordHash, role: a.role });
    await tx.insert(creatorProfiles).values({ userId: a.id, displayName: a.name });
    await tx.insert(wallets).values({
      id: newId("wal"),
      userId: a.id,
      rail: cfg.payments.mode === "testnet" ? "x402-testnet" : "simulated",
      network: cfg.payments.mode === "testnet" ? cfg.payments.network : "simulated",
      balanceAtomic: cfg.payments.simulatedStartingCreditAtomic,
      reservedAtomic: 0n,
    });
    await tx.insert(spendingPolicies).values({ userId: a.id, ...DEFAULT_POLICY });
    await audit(tx, { actorType: "user", actorId: a.id, action: a.action, targetType: "user", targetId: a.id, details: { role: a.role } });
  });
}

export async function createUser(input: z.infer<typeof SignupSchema>) {
  const db = await getDb();
  const cfg = config();
  if (isGuestEmail(input.email)) return { error: "This email domain is reserved" as const };
  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
  if (existing.length) return { error: "An account with this email already exists" as const };
  const id = newId("usr");
  const passwordHash = await bcrypt.hash(input.password, 11);
  const role = cfg.adminEmails.includes(input.email) ? "admin" : "user";
  await provisionAccount({ id, email: input.email, name: input.name, passwordHash, role, action: "user.signup" });
  return { id, role };
}

/**
 * One-click demo account: a normal user with simulated credit and the default spending policy, but no password
 * (it lives only in the browser session that created it) and an address on a reserved domain. Never an admin.
 */
export async function createGuestUser() {
  if (!config().demo.guestEnabled) return { error: "Guest access is turned off on this instance" as const };
  const id = newId("usr");
  const tag = id.slice(-4).toUpperCase();
  await provisionAccount({ id, email: `guest-${id.slice(4)}@${GUEST_EMAIL_DOMAIN}`, name: `Guest ${tag}`, passwordHash: null, role: "user", action: "user.guest_session" });
  return { id };
}

export async function verifyLogin(input: z.infer<typeof LoginSchema>) {
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.email, input.email));
  // Constant-ish work even when the user does not exist.
  const hash = u?.passwordHash ?? "$2a$11$0000000000000000000000000000000000000000000000000000";
  const ok = await bcrypt.compare(input.password, hash).catch(() => false);
  if (!u || !ok || u.status !== "active" || u.role === "system") return null;
  return u;
}

export async function createApiKey(userId: string, name: string, caps: { maxPerRunAtomic?: bigint | null; dailyCapAtomic?: bigint | null } = {}) {
  const db = await getDb();
  const token = `sd_${newSecret(24)}`;
  const id = newId("key");
  await db.insert(apiKeys).values({ id, userId, name, prefix: token.slice(0, 9), keyHash: sha256(token), maxPerRunAtomic: caps.maxPerRunAtomic ?? null, dailyCapAtomic: caps.dailyCapAtomic ?? null });
  await audit(db, { actorType: "user", actorId: userId, action: "api_key.create", targetType: "api_key", targetId: id });
  return { id, token, prefix: token.slice(0, 9) };
}
