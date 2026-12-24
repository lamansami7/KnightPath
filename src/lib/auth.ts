import { randomBytes, scryptSync, createHash, timingSafeEqual } from "crypto";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { users, sessions } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

export const SESSION_COOKIE = "kp_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const s = salt ?? randomBytes(16).toString("hex");
  const hash = scryptSync(password, s, 64).toString("hex");
  return { salt: s, hash };
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const { hash: attempt } = hashPassword(password, salt);
  const a = Buffer.from(attempt, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function formatPasswordHash(password: string): string {
  const { salt, hash } = hashPassword(password);
  return `${salt}:${hash}`;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string): Promise<string> {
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
    const err = new Error("Please log in to continue.");
    (err as Error & { status?: number }).status = 401;
    throw err;
  }
  return user;
}

/**
 * Move a legacy guest session's saved data into a real account after login.
 * New visitors no longer get silent guest accounts; this only runs when a
 * pre-existing guest cookie is presented alongside a real login.
 */
export async function mergeGuestInto(guestId: string, userId: string) {
  await db.execute(sql`update games g set user_id = ${userId} where user_id = ${guestId}
    and not exists (select 1 from games x where x.user_id = ${userId} and x.external_id = g.external_id)`);
  await db.execute(sql`update puzzle_attempts set user_id = ${userId} where user_id = ${guestId}`);
  await db.execute(sql`update exercise_progress set user_id = ${userId} where user_id = ${guestId}
    and not exists (select 1 from exercise_progress x where x.user_id = ${userId} and x.kind = exercise_progress.kind and x.item_id = exercise_progress.item_id)`);
  await db.execute(sql`update training_logs set user_id = ${userId} where user_id = ${guestId}`);
  await db.execute(sql`update saved_positions set user_id = ${userId} where user_id = ${guestId}`);
  // The guest identity is retired once its data has moved.
  await db.delete(sessions).where(eq(sessions.userId, guestId));
  await db.delete(users).where(eq(users.id, guestId));
}

export type SafeUser = {
  id: string;
  name: string;
  username: string | null;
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
    username: u.username ?? null,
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
