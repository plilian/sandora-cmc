import "server-only";
import dns from "node:dns";
import net from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

/**
 * Egress guard for creator-registered external endpoints.
 * - HTTPS only (plain HTTP only for origins explicitly allow-listed for local development)
 * - no credentials in URLs, no redirects
 * - every resolved IP is checked at connect time (defeats DNS rebinding) against private, loopback,
 *   link-local, CGNAT, multicast and reserved ranges
 * - response size and time limits
 */

export class EgressError extends Error {}

function ipv4ToInt(ip: string) {
  return ip.split(".").reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

const V4_BLOCKS: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

export function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("::ffff:")) return isBlockedIp(lower.slice(7));
    if (/^f[cd]/.test(lower)) return true; // unique local fc00::/7
    if (/^fe[89ab]/.test(lower)) return true; // link-local fe80::/10
    if (lower.startsWith("ff")) return true; // multicast
    if (lower.startsWith("2001:db8")) return true; // documentation
    return false;
  }
  return true;
}

export interface EgressPolicy {
  allowedDevOrigins: string[];
  timeoutMs: number;
  maxResponseBytes: number;
}

export function checkUrl(raw: string, policy: Pick<EgressPolicy, "allowedDevOrigins">): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new EgressError("Invalid URL");
  }
  if (url.username || url.password) throw new EgressError("Credentials in URLs are not allowed");
  const devAllowed = policy.allowedDevOrigins.includes(url.origin);
  if (url.protocol !== "https:" && !devAllowed) throw new EgressError("External endpoints must use HTTPS");
  if (!devAllowed) {
    if (url.port && url.port !== "443") throw new EgressError("Only the default HTTPS port is allowed");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && isBlockedIp(host)) throw new EgressError("Endpoint resolves to a private or reserved address");
    if (/^(localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i.test(host)) throw new EgressError("Internal hostnames are not allowed");
  }
  return url;
}

function guardedLookup(allowPrivate: boolean) {
  return (hostname: string, options: dns.LookupOptions, cb: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err, "", 4);
      const list = addresses as dns.LookupAddress[];
      if (!allowPrivate) {
        const bad = list.find((a) => isBlockedIp(a.address));
        if (bad) return cb(Object.assign(new Error(`Blocked address ${bad.address} for ${hostname}`), { code: "EBLOCKED" }), "", 4);
      }
      if (options.all) return cb(null, list);
      return cb(null, list[0].address, list[0].family);
    });
  };
}

const agents = new Map<boolean, Agent>();
function agentFor(allowPrivate: boolean) {
  if (!agents.has(allowPrivate)) agents.set(allowPrivate, new Agent({ connect: { lookup: guardedLookup(allowPrivate) as never } }));
  return agents.get(allowPrivate)!;
}

export async function safeFetchJson(
  rawUrl: string,
  init: { method: "GET" | "POST"; headers: Record<string, string>; body?: string },
  policy: EgressPolicy,
): Promise<{ status: number; json: unknown; bytes: number; latencyMs: number }> {
  const url = checkUrl(rawUrl, policy);
  const allowPrivate = policy.allowedDevOrigins.includes(url.origin);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), policy.timeoutMs);
  const started = Date.now();
  try {
    const res = await undiciFetch(url, {
      method: init.method,
      headers: { "content-type": "application/json", "user-agent": "Sandora-External-Adapter/1.0", ...init.headers },
      body: init.body,
      redirect: "manual",
      signal: controller.signal,
      dispatcher: agentFor(allowPrivate),
    });
    if (res.status >= 300 && res.status < 400) throw new EgressError("Redirects are not followed for external agents");
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > policy.maxResponseBytes) {
          controller.abort();
          throw new EgressError(`Response exceeded ${policy.maxResponseBytes} bytes`);
        }
        chunks.push(value);
      }
    }
    const text = Buffer.concat(chunks).toString("utf8");
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      throw new EgressError("Response is not valid JSON");
    }
    return { status: res.status, json, bytes, latencyMs: Date.now() - started };
  } catch (err) {
    if (err instanceof EgressError) throw err;
    if ((err as Error).name === "AbortError") throw new EgressError(`Timed out after ${policy.timeoutMs}ms`);
    const cause = (err as { cause?: { code?: string; message?: string } }).cause;
    if (cause?.code === "EBLOCKED") throw new EgressError(cause.message ?? "Blocked address");
    throw new EgressError(`Request failed: ${cause?.message ?? (err as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}
