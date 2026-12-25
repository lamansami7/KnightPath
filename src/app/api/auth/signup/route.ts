import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { readJsonLimited } from "@/lib/server/validate";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { formatPasswordHash, getCurrentUser, rotateSession, toSafeUser, verifyPasswordDummy } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function POST(req: Request) {
  const limit = rateLimit(`signup:${clientKey(req)}`, 6, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const parsed = await readJsonLimited(req);
  const body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "").slice(0, 200);
  const name = String(body?.name ?? "").trim().slice(0, 60) || email.split("@")[0] || "Player";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
  }
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing[0]) {
    // NOTE: this 409 intentionally reveals that the email is registered so
    // the user can go to the login page — the standard signup UX tradeoff.
    // Timing is equalized with a dummy verification so the response time
    // does not leak the same information on its own. (A fully silent
    // "we emailed you a link" flow would need email infrastructure.)
    verifyPasswordDummy(password);
    return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
  }
  const account = { email, passwordHash: formatPasswordHash(password), name, isAnonymous: false, updatedAt: new Date() };
  const guest = await getCurrentUser();
  let user;
  try {
    // Upgrading the guest row keeps every imported game and analysis.
    [user] = guest?.isAnonymous
      ? await db.update(users).set(account).where(eq(users.id, guest.id)).returning()
      : await db.insert(users).values(account).returning();
  } catch (err) {
    // Concurrent signup with the same email trips the unique constraint.
    if (typeof err === "object" && err !== null && "code" in err && (err as { code?: unknown }).code === "23505") {
      return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
    }
    console.error("Signup failed", err);
    return NextResponse.json({ error: "Could not create your account. Please try again." }, { status: 500 });
  }
  if (!user) {
    return NextResponse.json({ error: "Could not create your account. Please try again." }, { status: 500 });
  }
  // Rotate: for the guest-upgrade path this deletes the pre-signup guest
  // token row, so a token planted before signup cannot ride the upgrade
  // into the real account (session fixation).
  await rotateSession(user.id);
  return NextResponse.json({ user: toSafeUser(user) });
}
