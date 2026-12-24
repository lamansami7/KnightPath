import { isAccountUsername, isEmail, isHttpsUrl, isUsername } from "@/lib/server/validate";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireUser, toSafeUser } from "@/lib/auth";
import { and, eq, ne, sql } from "drizzle-orm";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function PATCH(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Please log in to continue." }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.name === "string" && body.name.trim()) updates.name = body.name.trim().slice(0, 60);
  if (typeof body.username === "string") {
    const username = body.username.trim();
    if (!isAccountUsername(username)) return bad("Usernames are 3–20 letters, numbers or underscores — no spaces.");
    if (username.toLowerCase() !== (user.username ?? "").toLowerCase()) {
      const [taken] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(sql`lower(${users.username}) = ${username.toLowerCase()}`, ne(users.id, user.id)))
        .limit(1);
      if (taken) return bad("That username is already taken. Try another one.", 409);
    }
    updates.username = username;
  }
  if (typeof body.email === "string") {
    const email = body.email.trim().toLowerCase();
    if (!isEmail(email)) return bad("Enter a valid email address.");
    if (email !== (user.email ?? "").toLowerCase()) {
      const [taken] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, email), ne(users.id, user.id)))
        .limit(1);
      if (taken) return bad("An account with this email already exists.", 409);
    }
    updates.email = email;
  }
  if (typeof body.chesscomUsername === "string") {
    const value = body.chesscomUsername.trim();
    if (value && !isUsername(value)) return bad("Enter a valid Chess.com username (letters, numbers, - or _).");
    updates.chesscomUsername = value || null;
  }
  if (typeof body.lichessUsername === "string") {
    const value = body.lichessUsername.trim();
    if (value && !isUsername(value)) return bad("Enter a valid Lichess username (letters, numbers, - or _).");
    updates.lichessUsername = value || null;
  }
  if (typeof body.password === "string") {
    // Not supported here: password changes need the current password verified in a dedicated flow.
    return bad("Use the change-password form in Settings to update your password.");
  }
  if (typeof body.avatar === "string") {
    if (body.avatar && !isHttpsUrl(body.avatar)) return bad("Profile pictures must be an https:// address.");
    updates.avatar = body.avatar.slice(0, 500) || null;
  }
  if (typeof body.dailyMinutes === "number") updates.dailyMinutes = Math.min(180, Math.max(5, Math.round(body.dailyMinutes)));
  if (["navy", "charcoal", "light"].includes(body.theme)) updates.theme = body.theme;
  try {
    const [updated] = await db.update(users).set(updates as never).where(eq(users.id, user.id)).returning();
    return NextResponse.json({ user: toSafeUser(updated) });
  } catch {
    return bad("That username or email is already in use.", 409);
  }
}
