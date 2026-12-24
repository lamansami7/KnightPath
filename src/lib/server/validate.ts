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

/**
 * True when a state-changing request comes from our own pages. Browsers always
 * send Origin on cross-site writes, so a missing header means a non-browser client.
 */
export function sameOrigin(origin: string | null, hosts: (string | null)[]): boolean {
  if (!origin) return true;
  try {
    const host = new URL(origin).host;
    return hosts.some((h) => h?.split(",")[0].trim() === host);
  } catch {
    return false;
  }
}
