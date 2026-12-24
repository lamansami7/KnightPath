import { isHttpsUrl } from "@/lib/server/validate";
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
  const body = await req.json().catch(() => ({}));
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.name === "string" && body.name.trim()) updates.name = body.name.trim().slice(0, 60);
  if (typeof body.chesscomUsername === "string") updates.chesscomUsername = body.chesscomUsername.trim() || null;
  if (typeof body.lichessUsername === "string") updates.lichessUsername = body.lichessUsername.trim() || null;
  if (typeof body.avatar === "string") {
    if (body.avatar && !isHttpsUrl(body.avatar)) return NextResponse.json({ error: "Profile pictures must be an https:// address." }, { status: 400 });
    updates.avatar = body.avatar.slice(0, 500) || null;
  }
  if (typeof body.dailyMinutes === "number") updates.dailyMinutes = Math.min(180, Math.max(5, Math.round(body.dailyMinutes)));
  if (["navy", "charcoal", "light"].includes(body.theme)) updates.theme = body.theme;
  const [updated] = await db.update(users).set(updates as never).where(eq(users.id, user.id)).returning();
  return NextResponse.json({ user: toSafeUser(updated) });
}
