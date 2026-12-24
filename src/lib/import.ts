import { createHash } from "crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { games } from "@/db/schema";
import { classifyTimeControl, openingFromUrl, pgnHeaders, replayPgn } from "@/lib/chess/pgn";
import { identifyOpening } from "@/lib/chess/openings";

export interface ImportItem {
  pgn: string;
  externalId?: string;
  timeClass?: string;
  url?: string;
}

type Source = "chesscom" | "lichess" | "manual" | "file" | "local";

function parseDate(h: Record<string, string>): Date | null {
  const day = (h.UTCDate ?? h.Date ?? "").replace(/\./g, "-");
  const d = new Date(`${day}T${h.UTCTime ?? "12:00:00"}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const num = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : null);

export async function importGames(userId: string, source: Source, items: ImportItem[], playerName?: string | null) {
  const rows: (typeof games.$inferInsert)[] = [];
  let invalid = 0;
  for (const item of items) {
    const replay = replayPgn(item.pgn);
    if (!replay) {
      invalid++;
      continue;
    }
    const h = pgnHeaders(item.pgn);
    const me = playerName?.toLowerCase();
    const userColor = me && h.White?.toLowerCase() === me ? "w" : me && h.Black?.toLowerCase() === me ? "b" : null;
    const known = identifyOpening(replay.moves.map((m) => m.san));
    rows.push({
      userId,
      source,
      externalId: item.externalId ?? createHash("sha256").update(item.pgn.trim()).digest("hex"),
      pgn: item.pgn.trim(),
      startFen: h.FEN ?? null,
      whiteName: h.White ?? "White",
      blackName: h.Black ?? "Black",
      whiteRating: num(h.WhiteElo),
      blackRating: num(h.BlackElo),
      result: h.Result ?? "*",
      termination: h.Termination ?? null,
      timeControl: h.TimeControl ?? null,
      timeClass: item.timeClass ?? classifyTimeControl(h.TimeControl),
      eco: h.ECO ?? known?.eco ?? null,
      opening: h.Opening ?? openingFromUrl(h.ECOUrl) ?? known?.name ?? null,
      date: parseDate(h),
      moveCount: Math.ceil(replay.moves.length / 2),
      userColor,
      playerName: playerName ?? null,
      sourceUrl: item.url ?? h.Link ?? null,
    });
  }
  let imported = 0;
  let latestId: string | null = null;
  for (let i = 0; i < rows.length; i += 100) {
    const added = await db.insert(games).values(rows.slice(i, i + 100)).onConflictDoNothing().returning({ id: games.id });
    imported += added.length;
    if (added.length) latestId = added[added.length - 1].id;
  }
  if (!latestId && rows.length) {
    // Everything was a duplicate: point at the already-saved copy of the
    // first row instead of whatever game happens to be newest in the table.
    const [existing] = await db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.userId, userId), eq(games.externalId, rows[0].externalId!)))
      .limit(1);
    latestId = existing?.id ?? null;
  }
  return { imported, duplicates: rows.length - imported, invalid, latestId };
}
