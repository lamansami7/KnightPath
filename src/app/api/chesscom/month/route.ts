import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { games } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { ChessComError, errorResponse, fetchMonth } from "@/lib/server/chesscom";
import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { isUsername } from "@/lib/server/validate";

/**
 * Preview one month so individual games can be picked before importing.
 * Public like the player lookup; “imported” flags are only personal when signed in.
 */
export async function GET(req: Request) {
  const limit = rateLimit(`chesscom:${clientKey(req)}`, 60, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const params = new URL(req.url).searchParams;
  const username = params.get("username")?.trim() ?? "";
  const month = params.get("month") ?? "";
  if (!isUsername(username) || !/^\d{4}\/\d{2}$/.test(month)) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const list = await fetchMonth(username, month);
    const user = await getCurrentUser().catch(() => null);
    // The preview must survive a database hiccup: worst case every game
    // shows as “not imported yet” instead of the whole preview failing.
    const saved =
      user && list.length
        ? await db
            .select({ id: games.externalId })
            .from(games)
            .where(and(eq(games.userId, user.id), inArray(games.externalId, list.map((g) => g.url))))
            .catch(() => [])
        : [];
    const have = new Set(saved.map((s) => s.id));
    return NextResponse.json({
      games: list
        .map((g) => {
          const mine = g.white.username.toLowerCase() === username.toLowerCase() ? "w" : "b";
          const me = mine === "w" ? g.white : g.black;
          const opponent = mine === "w" ? g.black : g.white;
          return {
            id: g.url,
            color: mine,
            opponent: opponent.username,
            opponentRating: opponent.rating,
            rating: me.rating,
            result: me.result === "win" ? "win" : opponent.result === "win" ? "loss" : "draw",
            timeClass: g.time_class,
            date: new Date(g.end_time * 1000).toISOString(),
            imported: have.has(g.url),
          };
        })
        .reverse(),
    });
  } catch (e) {
    if (e instanceof ChessComError && e.status === 404) {
      return NextResponse.json({ error: `No public Chess.com archive for “${username}” in ${month}. The profile may be private or have no games that month.` }, { status: 404 });
    }
    return errorResponse(e);
  }
}
