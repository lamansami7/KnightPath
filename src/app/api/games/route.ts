import { NextResponse } from "next/server";
import { desc, eq, getTableColumns, sql } from "drizzle-orm";
import { db } from "@/db";
import { games } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { importGames } from "@/lib/import";
import { splitPgnGames } from "@/lib/chess/pgn";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const withAnalysis = new URL(req.url).searchParams.get("analysis") === "1";
  const columns = getTableColumns(games);
  const rows = await db
    .select({ ...columns, analysis: withAnalysis ? columns.analysis : sql<null>`null` })
    .from(games)
    .where(eq(games.userId, user.id))
    .orderBy(sql`${games.date} desc nulls last`, desc(games.createdAt))
    .limit(1000);
  return NextResponse.json({ games: rows });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  const source = ["manual", "file", "local"].includes(body?.source) ? body.source : "manual";
  const text: string = Array.isArray(body?.pgns) ? body.pgns.join("\n\n") : String(body?.pgn ?? "");
  const items = splitPgnGames(text.slice(0, 3_000_000)).map((pgn) => ({ pgn }));
  if (!items.length) return NextResponse.json({ error: "No PGN data provided." }, { status: 400 });
  const player = body?.playerName || user.chesscomUsername || user.lichessUsername || user.name;
  const result = await importGames(user.id, source, items, player);
  if (!result.imported && !result.duplicates) return NextResponse.json({ error: "No valid chess games were found in that PGN." }, { status: 400 });
  // latestId comes from the import itself (the row just inserted, or its
  // already-saved duplicate). Guessing "newest row in the table" can point
  // at an unrelated game when timestamps tie inside a batch insert.
  const latest =
    result.latestId ?? (await db.select({ id: games.id }).from(games).where(eq(games.userId, user.id)).orderBy(desc(games.createdAt)).limit(1))[0]?.id ?? null;
  return NextResponse.json({ ...result, latestId: latest });
}
