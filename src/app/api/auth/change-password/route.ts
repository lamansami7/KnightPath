import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { passwordProblem } from "@/lib/server/validate";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { formatPasswordHash, requireUser, verifyPassword } from "@/lib/auth";
import { and, eq, ne } from "drizzle-orm";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Change password after proving knowledge of the current one. Other sessions are revoked. */
export async function POST(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Please log in to continue." }, { status: 401 });
  }
  const limit = rateLimit(`pwchange:${clientKey(req)}:${user.id}`, 5, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const body = await req.json().catch(() => null);
  const currentPassword = typeof body?.currentPassword === "string" ? body.currentPassword.slice(0, 200) : "";
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword.slice(0, 200) : "";
  const confirmPassword = typeof body?.confirmPassword === "string" ? body.confirmPassword.slice(0, 200) : "";
  if (!user.passwordHash || !verifyPassword(currentPassword, user.passwordHash)) {
    return bad("Your current password is incorrect.", 401);
  }
  const problem = passwordProblem(newPassword);
  if (problem) return bad(problem);
  if (confirmPassword !== newPassword) return bad("The two new passwords do not match.");
  await db.update(users).set({ passwordHash: formatPasswordHash(newPassword), updatedAt: new Date() }).where(eq(users.id, user.id));
  // Keep the current browser signed in; sign out everywhere else.
  const { SESSION_COOKIE } = await import("@/lib/auth");
  const { cookies } = await import("next/headers");
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const { createHash } = await import("crypto");
  const tokenHash = token ? createHash("sha256").update(token).digest("hex") : "";
  await db.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.tokenHash, tokenHash)));
  return NextResponse.json({ ok: true });
}
