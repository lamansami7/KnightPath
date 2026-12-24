import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { isAccountUsername, isEmail, passwordProblem } from "@/lib/server/validate";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { createSession, formatPasswordHash, getCurrentUser, toSafeUser } from "@/lib/auth";
import { eq, sql } from "drizzle-orm";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const limit = rateLimit(`signup:${clientKey(req)}`, 6, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const body = await req.json().catch(() => null);
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";
  const confirmPassword = typeof body?.confirmPassword === "string" ? body.confirmPassword.slice(0, 200) : "";
  const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : username;

  if (!isAccountUsername(username)) {
    return bad("Usernames are 3–20 letters, numbers or underscores — no spaces.");
  }
  if (!isEmail(email)) {
    return bad("Enter a valid email address.");
  }
  const problem = passwordProblem(password);
  if (problem) return bad(problem);
  if (confirmPassword !== password) return bad("The two passwords do not match.");

  const [emailTaken] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (emailTaken) return bad("An account with this email already exists. Log in instead.", 409);
  const [nameTaken] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.username}) = ${username.toLowerCase()}`)
    .limit(1);
  if (nameTaken) return bad("That username is already taken. Try another one.", 409);

  const account = {
    username,
    email,
    passwordHash: formatPasswordHash(password),
    name: name || username,
    isAnonymous: false,
    updatedAt: new Date(),
  };
  const guest = await getCurrentUser();
  try {
    // Upgrading a legacy guest row keeps everything that guest already saved.
    const [user] = guest?.isAnonymous
      ? await db.update(users).set(account).where(eq(users.id, guest.id)).returning()
      : await db.insert(users).values(account).returning();
    await createSession(user.id);
    return NextResponse.json({ user: toSafeUser(user) });
  } catch {
    // Unique indexes are the backstop against a signup race.
    return bad("That username or email is already in use. Try logging in instead.", 409);
  }
}
