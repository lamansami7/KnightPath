import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { importGames } from "@/lib/import";
import { chessCom, errorResponse, fetchArchives, fetchMonth, monthOf, playerUrl } from "@/lib/server/chesscom";
import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { isUsername, readJsonLimited } from "@/lib/server/validate";

/** One-click import of recent months. months = how many monthly archives (0 = all). */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No session. Reload the page." }, { status: 401 });
  const limit = rateLimit(`sync:${clientKey(req)}`, 20, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const parsed = await readJsonLimited(req);
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const username = String(body.username ?? "").trim();
  const months = Number.isInteger(body.months) ? Number(body.months) : 3;
  if (!isUsername(username)) return NextResponse.json({ error: "Enter a valid Chess.com username." }, { status: 400 });
  try {
    const profile = await chessCom<{ url: string; avatar?: string }>(playerUrl(username));
    const stats = await chessCom<Record<string, { last?: { rating: number } }>>(`${playerUrl(username)}/stats`);
    const archives = await fetchArchives(username);
    const wanted = (months > 0 ? archives.slice(-months) : archives).map(monthOf).reverse();
    const name = profile.url.split("/").pop() ?? username;
    let imported = 0;
    let found = 0;
    let warning: string | undefined;
    let monthFailed = false;
    for (const month of wanted) {
      try {
        const games = await fetchMonth(username, month);
        found += games.length;
        imported += (await importGames(user.id, "chesscom", games.map((g) => ({ pgn: g.pgn!, externalId: g.url, timeClass: g.time_class, url: g.url })), name)).imported;
      } catch (e) {
        monthFailed = true;
        warning = `Some months could not be loaded: ${e instanceof Error ? e.message : "unknown error"}`;
        break;
      }
    }
    const updates: Partial<typeof users.$inferInsert> = { chesscomUsername: name, updatedAt: new Date() };
    // Chess.com profiles without an avatar must not erase a custom avatar the
    // user saved on their KnightPath profile.
    if (profile.avatar) updates.avatar = profile.avatar;
    // A partially failed sync is not a successful sync: leave lastSyncAt
    // unchanged so the next visit retries instead of showing fresh data.
    if (!monthFailed) updates.lastSyncAt = new Date();
    await db.update(users).set(updates).where(eq(users.id, user.id));
    const rating = (k: string) => stats[k]?.last?.rating ?? null;
    return NextResponse.json({
      username: name,
      avatar: profile.avatar ?? user.avatar ?? null,
      imported,
      found,
      warning,
      ratings: { rapid: rating("chess_rapid"), blitz: rating("chess_blitz"), bullet: rating("chess_bullet"), daily: rating("chess_daily") },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
