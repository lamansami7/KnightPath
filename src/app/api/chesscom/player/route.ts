import { NextResponse } from "next/server";
import { ChessComError, chessCom, errorResponse, fetchArchives, monthOf, playerUrl } from "@/lib/server/chesscom";
import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { isUsername } from "@/lib/server/validate";

/**
 * Public preview of a Chess.com profile: no KnightPath account needed to look
 * someone up (Chess.com data is public), but importing still requires sign-in.
 */
export async function GET(req: Request) {
  const limit = rateLimit(`chesscom:${clientKey(req)}`, 60, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const username = new URL(req.url).searchParams.get("username")?.trim() ?? "";
  if (!isUsername(username)) return NextResponse.json({ error: "Usernames are 2–30 letters, numbers, - or _." }, { status: 400 });
  try {
    const profile = await chessCom<{ url: string; avatar?: string; joined?: number; name?: string; location?: string }>(playerUrl(username));
    const archives = await fetchArchives(username);
    let ratings: Record<"rapid" | "blitz" | "bullet" | "daily", number | null> | null = null;
    try {
      const stats = await chessCom<Record<string, { last?: { rating: number } }>>(`${playerUrl(username)}/stats`, 300);
      const rating = (k: string) => stats[k]?.last?.rating ?? null;
      ratings = { rapid: rating("chess_rapid"), blitz: rating("chess_blitz"), bullet: rating("chess_bullet"), daily: rating("chess_daily") };
    } catch {
      // Stats are a nicety; the profile and archives still preview fine without them.
      ratings = null;
    }
    return NextResponse.json({
      username: profile.url.split("/").pop(),
      avatar: profile.avatar ?? null,
      name: profile.name ?? null,
      location: profile.location ?? null,
      joined: profile.joined ?? null,
      ratings,
      months: archives.map(monthOf).reverse(),
    });
  } catch (e) {
    if (e instanceof ChessComError && e.status === 404) {
      return NextResponse.json(
        { error: `No public Chess.com profile found for “${username}”. Check the spelling — private or closed accounts can't be imported.` },
        { status: 404 },
      );
    }
    return errorResponse(e);
  }
}
