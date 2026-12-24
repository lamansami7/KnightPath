import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, getCurrentUser, mergeGuestInto, toSafeUser, verifyPassword } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function POST(req: Request) {
  const limit = rateLimit(`login:${clientKey(req)}`, 10, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "").slice(0, 200);
  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }
  const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = rows[0];
  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }
  const guest = await getCurrentUser();
  if (guest?.isAnonymous) await mergeGuestInto(guest.id, user.id);
  await createSession(user.id);
  return NextResponse.json({ user: toSafeUser(user) });
}
