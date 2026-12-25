/**
 * Fixed-window rate limiter held in memory. Suitable for a single server
 * instance; a multi-instance deployment would need a shared store (the
 * limits here then apply per instance, which still bounds abuse).
 *
 * The store is hard-capped: expired windows are swept regularly and, if the
 * cap is reached with live entries, the oldest windows are evicted. That
 * trades a possible early reset of some attacker's window for a guarantee
 * that attacker-controlled keys (e.g. spoofed client identifiers) cannot
 * grow server memory without bound.
 */
export const MAX_RATE_LIMIT_KEYS = 10_000;
const SWEEP_INTERVAL_MS = 60_000;

const windows = new Map<string, { count: number; reset: number }>();
let lastSweep = 0;

function sweep(now: number): void {
  for (const [k, v] of windows) {
    if (v.reset <= now) windows.delete(k);
  }
  lastSweep = now;
}

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfter: number } {
  if (now - lastSweep > SWEEP_INTERVAL_MS) sweep(now);
  const current = windows.get(key);
  if (!current || current.reset <= now) {
    if (!current && windows.size >= MAX_RATE_LIMIT_KEYS) {
      sweep(now);
      // Still full of live windows: evict oldest-inserted until there is room.
      while (windows.size >= MAX_RATE_LIMIT_KEYS) {
        const oldest = windows.keys().next().value;
        if (oldest === undefined) break;
        windows.delete(oldest);
      }
    }
    windows.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  current.count++;
  return current.count <= limit ? { ok: true, retryAfter: 0 } : { ok: false, retryAfter: Math.ceil((current.reset - now) / 1000) };
}

/** Current number of tracked windows (exposed for tests/ops checks). */
export function rateLimitSize(): number {
  return windows.size;
}

/**
 * Best available client identifier for rate-limit keys. Behind a reverse
 * proxy, `x-forwarded-for` is a client-supplied list with each proxy
 * appending the address it actually saw — so the *rightmost* entry is the
 * one written by the outermost trusted proxy, while earlier entries can be
 * forged by the client. When no proxy is in front of the app this header is
 * not trustworthy at all; deployments should terminate at a platform proxy
 * (as typical serverless/edge hosts do) for this to be meaningful.
 */
export function clientKey(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) return last.slice(0, 128);
  }
  return req.headers.get("x-real-ip")?.trim().slice(0, 128) || "local";
}

export function tooMany(retryAfter: number) {
  return Response.json({ error: `Too many requests. Try again in ${retryAfter} seconds.` }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
}
