/** In-process sliding-window rate limiter (single-node MVP; swap for Redis when scaling out). */

const windows = new Map<string, number[]>();

export function rateLimit(key: string, perMinute: number, now = Date.now()): boolean {
  const list = (windows.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= perMinute) {
    windows.set(key, list);
    return false;
  }
  list.push(now);
  windows.set(key, list);
  if (windows.size > 50_000) windows.delete(windows.keys().next().value!);
  return true;
}

export function resetRateLimitsForTests() {
  windows.clear();
}
