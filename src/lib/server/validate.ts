/** Small, dependency-free request validation helpers. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

export const isUsername = (value: string) => /^[A-Za-z0-9_-]{2,30}$/.test(value);

/** KnightPath account usernames: 3–20 letters, numbers or underscores, no spaces. */
export const isAccountUsername = (value: string) => /^[A-Za-z0-9_]{3,20}$/.test(value);

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/**
 * KnightPath password policy, shared by the signup form and the server.
 * Returns a human-readable problem, or null when the password is acceptable.
 */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 200) return "That password is too long.";
  if (!/[A-Za-z]/.test(password)) return "Add at least one letter.";
  if (!/\d/.test(password)) return "Add at least one number.";
  return null;
}

/** Coarse strength hint for the signup form: 0 weak … 3 strong. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 {
  if (!password) return 0;
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[A-Za-z]/.test(password) && /\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  if (passwordProblem(password)) return (Math.min(1, score) as 0 | 1);
  return Math.min(3, Math.max(1, score)) as 1 | 2 | 3;
}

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
