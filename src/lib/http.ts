import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser, type CurrentUser } from "./auth/session";
import { rateLimit } from "./security/ratelimit";
import { headers } from "next/headers";
import { toJsonSafe } from "./json-safe";

/** Shared helpers for JSON route handlers: auth guards, validation, rate limits and bigint-safe JSON. */

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export { toJsonSafe };

export function json(data: unknown, init?: ResponseInit) {
  return NextResponse.json(toJsonSafe(data), init);
}

export async function requireUser(): Promise<CurrentUser> {
  const u = await currentUser();
  if (!u) throw new HttpError(401, "Sign in required");
  return u;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const u = await requireUser();
  if (u.role !== "admin") throw new HttpError(403, "Administrator access required");
  return u;
}

export async function parseBody<T extends z.ZodTypeAny>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "Request body must be JSON");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(422, "Invalid request", parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  }
  return parsed.data;
}

export async function clientKey(scope: string, userId?: string) {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  return `${scope}:${userId ?? ip}`;
}

export async function limit(scope: string, perMinute: number, userId?: string) {
  const key = await clientKey(scope, userId);
  if (!rateLimit(key, perMinute)) throw new HttpError(429, "Too many requests — slow down and retry shortly");
}

export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message, details: err.details }, { status: err.status });
      console.error("[sandora] unhandled route error", err);
      return json({ error: "Internal error" }, { status: 500 });
    }
  };
}
