import { NextResponse } from "next/server";
import { ensureGuestSession, toSafeUser } from "@/lib/auth";
import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";

/**
 * Creates an anonymous account + session on first visit. Creating rows is
 * a side effect, so it is rate-limited per client IP: without a limit, an
 * unauthenticated flood of distinct requests could fill the users/sessions
 * tables. POST is the preferred method (state-changing); GET is kept for
 * existing clients and goes through the same limiter.
 */
async function guest(req: Request) {
  const limit = rateLimit(`guest:${clientKey(req)}`, 30, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const user = await ensureGuestSession();
  return NextResponse.json({ user: toSafeUser(user) });
}

export const GET = guest;
export const POST = guest;
