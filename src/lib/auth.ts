import { randomBytes, createHash } from "crypto";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { users, sessions } from "@/db/schema";
import { mergeGuestData } from "@/lib/guest-merge";
import { eq, lt } from "drizzle-orm";

export { MergeGuestError } from "@/lib/guest-merge";
export type { MergeGuestResult } from "@/lib/guest-merge";

export const SESSION_COOKIE = "kp_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

// Password hashing lives in @/lib/server/passwords (pure crypto, unit
// testable without Next.js/database); re-exported here for existing callers.
export { verifyPassword, formatPasswordHash, verifyPasswordDummy } from "@/lib/server/passwords";

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string): Promise<string> {
  // Opportunistic housekeeping: drop expired sessions so the table cannot
  // grow without bound for users who never return. Failure here must never
  // block issuing a session.
  try {
    await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  } catch {
    /* ignore */
  }
  const token = randomBytes(32).toString("hex");
  await db.insert(sessions).values({
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  const store = await cookies();
  // Over HTTPS the app may be shown inside an embedded preview frame, which
  // requires a partitioned SameSite=None cookie for the session to persist.
  const https = (await headers()).get("x-forwarded-proto")?.startsWith("https") ?? false;
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
    secure: https,
    sameSite: https ? "none" : "lax",
    partitioned: https,
  });
  return token;
}

/**
 * Replace whatever session the current cookie points at with a fresh one
 * for `userId`. Used on login/signup so a pre-authentication (e.g. guest,
 * possibly attacker-planted) token can never become an authenticated
 * session — the old token row is deleted before the new one is issued.
 */
export async function rotateSession(userId: string): Promise<string> {
  await destroySession();
  return createSession(userId);
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  }
  store.delete(SESSION_COOKIE);
}

export async function getCurrentUser() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.tokenHash, hashToken(token)))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.session.expiresAt.getTime() < Date.now()) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    return null;
  }
  return row.user;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) {
    const err = new Error("Unauthorized");
    (err as Error & { status?: number }).status = 401;
    throw err;
  }
  return user;
}

/** Ensure a session exists; creates an anonymous account on first visit. */
export async function ensureGuestSession() {
  const existing = await getCurrentUser();
  if (existing) return existing;
  const [user] = await db.insert(users).values({ name: "Guest", isAnonymous: true }).returning();
  await createSession(user.id);
  return user;
}

/** Move a guest's saved data into an existing account after login. */
export async function mergeGuestInto(guestId: string, userId: string) {
  return mergeGuestData(db, guestId, userId);
}

export type SafeUser = {
  id: string;
  name: string;
  email: string | null;
  chesscomUsername: string | null;
  lichessUsername: string | null;
  avatar: string | null;
  isAnonymous: boolean;
  dailyMinutes: number;
  theme: string;
  createdAt: string;
  lastSyncAt: string | null;
};

export function toSafeUser(u: typeof users.$inferSelect): SafeUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    chesscomUsername: u.chesscomUsername,
    lichessUsername: u.lichessUsername,
    avatar: u.avatar,
    isAnonymous: u.isAnonymous ?? true,
    dailyMinutes: u.dailyMinutes ?? 30,
    theme: u.theme ?? "dark",
    createdAt: u.createdAt.toISOString(),
    lastSyncAt: u.lastSyncAt?.toISOString() ?? null,
  };
}
