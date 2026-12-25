/** Small, dependency-free request validation helpers. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export const isUsername = (value: string) => /^[A-Za-z0-9_-]{2,30}$/.test(value);

export function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** Extracts an HTTP status code from an auth/API error, or null if unexpected. */
export function apiErrorStatus(err: unknown): number | null {
  if (err && typeof err === "object" && "status" in err && typeof (err as { status?: unknown }).status === "number") {
    return (err as { status: number }).status;
  }
  return null;
}

/**
 * True only when the request explicitly originates from our own host.
 * A missing Origin header is NOT treated as same-origin: browsers always
 * send Origin on state-changing fetch/XHR/form requests, so credentialed
 * writes without one are non-browser or forged traffic and are rejected by
 * the proxy. (Non-browser API clients, if ever needed, must send Origin.)
 */
export function sameOrigin(origin: string | null, hosts: (string | null)[]): boolean {
  if (!origin) return false;
  try {
    const host = new URL(origin).host;
    return hosts.some((h) => h?.split(",")[0].trim() === host);
  } catch {
    return false;
  }
}

/**
 * Read and JSON-parse a request body with a hard size cap, streaming the
 * body so an oversized payload is rejected without buffering it all in
 * memory. Returns null for oversized, empty, or invalid JSON bodies —
 * callers map that to their usual 400/empty-object handling.
 */
export async function readJsonLimited(req: Request, maxBytes = 16_384): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!req.body) return null;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  if (total === 0) return null;
  try {
    const all = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      all.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(all));
  } catch {
    return null;
  }
}
