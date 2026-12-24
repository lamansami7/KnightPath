import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, formatPasswordHash, getCurrentUser, toSafeUser } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function POST(req: Request) {
  const limit = rateLimit(`signup:${clientKey(req)}`, 6, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "").slice(0, 200);
  const name = String(body?.name ?? "").trim() || email.split("@")[0] || "Player";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
  }
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing[0]) {
    return NextResponse.json({ error: "An account with this email already exists." }, { status: 409 });
  }
  const account = { email, passwordHash: formatPasswordHash(password), name, isAnonymous: false, updatedAt: new Date() };
  const guest = await getCurrentUser();
  // Upgrading the guest row keeps every imported game and analysis.
  const [user] = guest?.isAnonymous
    ? await db.update(users).set(account).where(eq(users.id, guest.id)).returning()
    : await db.insert(users).values(account).returning();
  await createSession(user.id);
  return NextResponse.json({ user: toSafeUser(user) });
}
