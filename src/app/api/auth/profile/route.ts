import { isHttpsUrl, isUsername, readJsonLimited } from "@/lib/server/validate";
import { rateLimit, tooMany } from "@/lib/server/rate-limit";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { requireUser, toSafeUser } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function PATCH(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limit = rateLimit(`profile:${user.id}`, 60, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const parsed = await readJsonLimited(req);
  const body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.name === "string" && body.name.trim()) updates.name = body.name.trim().slice(0, 60);
  // Chess-site usernames are later interpolated into outbound fetch URLs;
  // enforce the same character/length rules used everywhere else so a
  // crafted value (`../`, `?`, `/`, …) can never alter the request path.
  for (const field of ["chesscomUsername", "lichessUsername"] as const) {
    const value = body[field];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed && !isUsername(trimmed)) {
        return NextResponse.json({ error: "That username contains characters that are not allowed." }, { status: 400 });
      }
      updates[field] = trimmed || null;
    }
  }
  if (typeof body.avatar === "string") {
    if (body.avatar && !isHttpsUrl(body.avatar)) return NextResponse.json({ error: "Profile pictures must be an https:// address." }, { status: 400 });
    updates.avatar = body.avatar.slice(0, 500) || null;
  }
  if (typeof body.dailyMinutes === "number") updates.dailyMinutes = Math.min(180, Math.max(5, Math.round(body.dailyMinutes)));
  if (["navy", "charcoal", "light"].includes(body.theme as string)) updates.theme = body.theme;
  const [updated] = await db.update(users).set(updates as never).where(eq(users.id, user.id)).returning();
  return NextResponse.json({ user: toSafeUser(updated) });
}
