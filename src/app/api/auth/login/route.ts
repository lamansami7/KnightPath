import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { readJsonLimited } from "@/lib/server/validate";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser, mergeGuestInto, MergeGuestError, rotateSession, toSafeUser, verifyPassword, verifyPasswordDummy } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function POST(req: Request) {
  const limit = rateLimit(`login:${clientKey(req)}`, 10, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const parsed = await readJsonLimited(req);
  const body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "").slice(0, 200);
  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }
  // Per-account throttle as well as per-IP: rotating source IPs must not be
  // able to brute-force one account faster than this.
  const accountLimit = rateLimit(`login-account:${email}`, 10, 60_000);
  if (!accountLimit.ok) return tooMany(accountLimit.retryAfter);
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = rows[0];
  // Unknown email / passwordless guest row: burn one scrypt verification so
  // the response time does not reveal whether the account exists.
  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    if (!user?.passwordHash) verifyPasswordDummy(password);
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }
  const guest = await getCurrentUser();
  if (guest?.isAnonymous) {
    try {
      await mergeGuestInto(guest.id, user.id);
    } catch (err) {
      // A missing guest row means a concurrent login already finished the
      // transfer, so it is safe to continue. Any other failure must not
      // create a session: the guest data was not transferred and the user
      // should retry (the guest session is still valid).
      if (!(err instanceof MergeGuestError && err.code === "GUEST_NOT_FOUND")) {
        console.error("Guest data migration failed", err);
        return NextResponse.json({ error: "Could not transfer your guest progress. Please try again." }, { status: 500 });
      }
    }
  }
  // Issue a brand-new session and kill the pre-login one (guest/anonymous
  // or a previous account's), preventing session fixation.
  await rotateSession(user.id);
  return NextResponse.json({ user: toSafeUser(user) });
}
