/**
 * Fixed-window rate limiter held in memory. Suitable for a single server
 * instance; a multi-instance deployment would need a shared store.
 */
const windows = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfter: number } {
  if (windows.size > 5000) {
    for (const [k, v] of windows) if (v.reset <= now) windows.delete(k);
  }
  const current = windows.get(key);
  if (!current || current.reset <= now) {
    windows.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, retryAfter: 0 };
  }
  current.count++;
  return current.count <= limit ? { ok: true, retryAfter: 0 } : { ok: false, retryAfter: Math.ceil((current.reset - now) / 1000) };
}

export function clientKey(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}

export function tooMany(retryAfter: number) {
  return Response.json({ error: `Too many requests. Try again in ${retryAfter} seconds.` }, { status: 429, headers: { "Retry-After": String(retryAfter) } });
}
