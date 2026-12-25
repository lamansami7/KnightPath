/**
 * Password hashing/verification via scrypt.
 *
 * Kept in its own module (no Next.js or database imports) so it can be
 * unit-tested directly, and so the proxy/edge-adjacent server helpers do
 * not drag the database pool into every import graph.
 *
 * Stored format `v2:<N>:<r>:<p>:<saltHex>:<hashHex>` records the cost
 * parameters, so the cost can be raised later without invalidating
 * existing hashes. Legacy `salt:hash` values written before this format
 * used Node's defaults (N=16384, r=8, p=1) and are still verified; they
 * are transparently upgraded the next time the password is (re)set.
 * Current target N=32768/r=8/p=1 (~2x the old cost, ~32 MiB, comfortably
 * within interactive-login latency budgets).
 */
import { randomBytes, scryptSync, timingSafeEqual } from "crypto";

const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, keyLen: 64, maxmem: 128 * 1024 * 1024 } as const;
const LEGACY_SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keyLen: 64, maxmem: 64 * 1024 * 1024 } as const;
// Refuse absurd parameters from a (hypothetically tampered) stored value so
// verification can never be turned into a memory/CPU denial of service.
const MAX_SCRYPT_N = 2 ** 20;

type ScryptParams = { N: number; r: number; p: number; keyLen: number; maxmem: number };

function scryptHex(password: string, salt: string, params: ScryptParams): string {
  return scryptSync(password, salt, params.keyLen, { N: params.N, r: params.r, p: params.p, maxmem: params.maxmem }).toString("hex");
}

export function verifyPassword(password: string, stored: string): boolean {
  let salt: string | undefined;
  let hash: string | undefined;
  let params: ScryptParams = LEGACY_SCRYPT_PARAMS;
  if (stored.startsWith("v2:")) {
    const [, nRaw, rRaw, pRaw, sRaw, hRaw] = stored.split(":");
    const N = Number(nRaw);
    const r = Number(rRaw);
    const p = Number(pRaw);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
    if (N < 2 || N > MAX_SCRYPT_N || (N & (N - 1)) !== 0 || r < 1 || r > 64 || p < 1 || p > 64) return false;
    salt = sRaw;
    hash = hRaw;
    params = { N, r, p, keyLen: 64, maxmem: 128 * 1024 * 1024 };
  } else {
    [salt, hash] = stored.split(":");
  }
  if (!salt || !hash) return false;
  let attempt: string;
  try {
    attempt = scryptHex(password, salt, params);
  } catch {
    return false;
  }
  const a = Buffer.from(attempt, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length || b.length === 0) return false;
  return timingSafeEqual(a, b);
}

export function formatPasswordHash(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const { N, r, p } = SCRYPT_PARAMS;
  return `v2:${N}:${r}:${p}:${salt}:${scryptHex(password, salt, SCRYPT_PARAMS)}`;
}

/**
 * Run a throwaway scrypt verification so login/signup attempts against
 * unknown accounts (or guest rows without a password) take the same time
 * as a real password check. Without this, response timing reveals whether
 * an email is registered. Always returns false.
 */
const DUMMY_SALT = "00000000000000000000000000000000";
export function verifyPasswordDummy(password: string): boolean {
  try {
    scryptHex(password, DUMMY_SALT, SCRYPT_PARAMS);
  } catch {
    /* timing only */
  }
  return false;
}
