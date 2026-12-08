import "server-only";
import { cookies, headers } from "next/headers";
import { getIronSession, type SessionOptions } from "iron-session";
import { and, eq, isNull } from "drizzle-orm";
import { config } from "../config";
import { getDb } from "../db/client";
import { apiKeys, users } from "../db/schema";
import { sha256 } from "../security/crypto";
import { GUEST_EMAIL_DOMAIN } from "./users";

export interface SessionData {
  userId?: string;
  issuedAt?: number;
}

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin" | "system";
  via: "session" | "api_key";
  /** The API key used, when via is "api_key". */
  keyId?: string;
  /** One-click demo account (see createGuestUser). */
  guest: boolean;
}

function sessionOptions(): SessionOptions {
  const cfg = config();
  return {
    cookieName: "sandora_session",
    password: cfg.sessionSecret,
    ttl: 60 * 60 * 24 * 7,
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: cfg.appUrl.startsWith("https://"), path: "/" },
  };
}

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}

async function userFromApiKey(): Promise<CurrentUser | null> {
  const h = await headers();
  const auth = h.get("authorization");
  if (!auth?.startsWith("Bearer sd_")) return null;
  return userFromApiKeyToken(auth.slice("Bearer ".length).trim());
}

/** Resolves a Sandora API key (`sd_…`) to its active owner. Also used for MCP connector URLs that carry the key in the path. */
export async function userFromApiKeyToken(token: string): Promise<CurrentUser | null> {
  if (!/^sd_[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const db = await getDb();
  const rows = await db
    .select({ id: users.id, email: users.email, name: users.name, role: users.role, status: users.status, keyId: apiKeys.id })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(and(eq(apiKeys.keyHash, sha256(token)), isNull(apiKeys.revokedAt)));
  const row = rows[0];
  if (!row || row.status !== "active") return null;
  await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.keyId));
  return { id: row.id, email: row.email, name: row.name, role: row.role, via: "api_key", keyId: row.keyId, guest: row.email.endsWith(`@${GUEST_EMAIL_DOMAIN}`) };
}

export async function currentUser(): Promise<CurrentUser | null> {
  const fromKey = await userFromApiKey();
  if (fromKey) return fromKey;
  const session = await getSession();
  if (!session.userId) return null;
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.id, session.userId));
  if (!u || u.status !== "active" || u.role === "system") return null;
  return { id: u.id, email: u.email, name: u.name, role: u.role, via: "session", guest: u.email.endsWith(`@${GUEST_EMAIL_DOMAIN}`) };
}
