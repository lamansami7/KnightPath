import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, dummyVerify, getCurrentUser, mergeGuestInto, toSafeUser, verifyPassword } from "@/lib/auth";
import { eq, or, sql } from "drizzle-orm";

export async function POST(req: Request) {
  const limit = rateLimit(`login:${clientKey(req)}`, 10, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const body = await req.json().catch(() => null);
  // Log in with the KnightPath username or the account email.
  const identifier = typeof body?.identifier === "string" ? body.identifier.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const loginId = (identifier || email).toLowerCase();
  const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";
  if (!loginId || !password) {
    return NextResponse.json({ error: "Enter your username or email, and your password." }, { status: 400 });
  }
  const rows = await db
    .select()
    .from(users)
    .where(
      or(
        eq(users.email, loginId),
        sql`lower(${users.username}) = ${loginId}`,
      ),
    )
    .limit(1);
  const user = rows[0];
  // Unknown account, password-less legacy row, or wrong password all take
  // one scrypt verification and return the same message (no user enumeration).
  const passwordOk = user?.passwordHash ? verifyPassword(password, user.passwordHash) : dummyVerify(password);
  if (!user || !passwordOk) {
    return NextResponse.json({ error: "Username or email and password don't match. Check both and try again." }, { status: 401 });
  }
  const guest = await getCurrentUser();
  if (guest?.isAnonymous && guest.id !== user.id) await mergeGuestInto(guest.id, user.id);
  await createSession(user.id);
  return NextResponse.json({ user: toSafeUser(user) });
}
