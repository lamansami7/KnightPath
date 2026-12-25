import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { importGames } from "@/lib/import";
import { pgnHeaders, splitPgnGames } from "@/lib/chess/pgn";
import { rateLimit, tooMany } from "@/lib/server/rate-limit";
import { readJsonLimited } from "@/lib/server/validate";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "No session. Reload the page." }, { status: 401 });
  // Each call fetches and imports up to 200 games from Lichess — throttle
  // per account so it cannot be used as an unbounded work amplifier.
  const limit = rateLimit(`lichess-sync:${user.id}`, 10, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const parsed = await readJsonLimited(req);
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const username = String(body.username ?? "").trim();
  const rawMax = Number(body.max);
  const max = Number.isFinite(rawMax) ? Math.min(200, Math.max(10, Math.floor(rawMax))) : 50;
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(username)) return NextResponse.json({ error: "Enter a valid Lichess username." }, { status: 400 });
  try {
    const res = await fetch(`https://lichess.org/api/games/user/${username}?max=${max}&opening=true`, {
      headers: { Accept: "application/x-chess-pgn" },
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    if (res.status === 404) return NextResponse.json({ error: "That Lichess username was not found." }, { status: 404 });
    if (!res.ok) return NextResponse.json({ error: `Lichess returned an error (${res.status}). Try again shortly.` }, { status: 502 });
    const items = splitPgnGames(await res.text()).map((pgn) => {
      const site = pgnHeaders(pgn).Site?.trim();
      return site && /^https:\/\/lichess\.org\/[A-Za-z0-9]+$/.test(site) ? { pgn, externalId: site, url: site } : { pgn };
    });
    const result = await importGames(user.id, "lichess", items, username);
    await db.update(users).set({ lichessUsername: username }).where(eq(users.id, user.id));
    return NextResponse.json({ ...result, found: items.length });
  } catch {
    return NextResponse.json({ error: "Could not reach Lichess. You can still import PGN manually." }, { status: 502 });
  }
}
