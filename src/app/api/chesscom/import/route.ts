import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { importGames } from "@/lib/import";
import { errorResponse, fetchMonth } from "@/lib/server/chesscom";
import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { isUsername, readJsonLimited } from "@/lib/server/validate";

/**
 * Import one month, optionally limited to chosen games or time controls. The
 * client calls this month by month so it can show progress and retry.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No session. Reload the page." }, { status: 401 });
  const limit = rateLimit(`chesscom:${clientKey(req)}`, 60, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const parsed = await readJsonLimited(req);
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const username = String(body.username ?? "").trim();
  const month = String(body.month ?? "");
  if (!isUsername(username) || !/^\d{4}\/\d{2}$/.test(month)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const ids = Array.isArray(body.ids) ? new Set<string>(body.ids.filter((x: unknown) => typeof x === "string").slice(0, 2000)) : null;
  const classes = Array.isArray(body.timeClasses) && body.timeClasses.length ? new Set<string>(body.timeClasses) : null;
  try {
    const list = (await fetchMonth(username, month)).filter((g) => (!ids || ids.has(g.url)) && (!classes || classes.has(g.time_class)));
    const result = await importGames(user.id, "chesscom", list.map((g) => ({ pgn: g.pgn!, externalId: g.url, timeClass: g.time_class, url: g.url })), username);
    await db.update(users).set({ chesscomUsername: username, lastSyncAt: new Date() }).where(eq(users.id, user.id));
    return NextResponse.json({ found: list.length, ...result });
  } catch (e) {
    return errorResponse(e);
  }
}
