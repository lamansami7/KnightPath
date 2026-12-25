import { createHash } from "crypto";
import { games } from "@/db/schema";
import { classifyTimeControl, openingFromUrl, pgnHeaders, replayPgn } from "@/lib/chess/pgn";
import { identifyOpening } from "@/lib/chess/openings";

export interface ImportItem {
  pgn: string;
  externalId?: string;
  timeClass?: string;
  termination?: string;
  url?: string;
}

export type ImportSource = "chesscom" | "lichess" | "manual" | "file" | "local";

export type GamesInsertExecutor = {
  insert: (table: typeof games) => {
    values: (rows: (typeof games.$inferInsert)[]) => {
      onConflictDoNothing: () => {
        returning: (fields: { id: typeof games.id }) => Promise<{ id: string }[]>;
      };
    };
  };
};

function parseDate(h: Record<string, string>): Date | null {
  const day = (h.UTCDate ?? h.Date ?? "").replace(/\./g, "-").trim();
  if (!day) return null;
  const d = new Date(`${day}T${h.UTCTime ?? "12:00:00"}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function validRating(v?: string): number | null {
  if (!v) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 4000) return null;
  return n;
}

function cleanStr(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

export function buildGameRows(
  userId: string,
  source: ImportSource,
  items: ImportItem | ImportItem[],
  playerName?: string | null
): { rows: (typeof games.$inferInsert)[]; invalid: number } {
  const list = Array.isArray(items) ? items : items && typeof items === "object" ? [items] : [];
  const rows: (typeof games.$inferInsert)[] = [];
  let invalid = 0;
  for (const item of list) {
    if (!item || typeof item.pgn !== "string") {
      invalid++;
      continue;
    }
    const replay = replayPgn(item.pgn);
    if (!replay) {
      invalid++;
      continue;
    }
    const h = pgnHeaders(item.pgn);
    const me = playerName?.toLowerCase();
    const userColor = me && h.White?.toLowerCase() === me ? "w" : me && h.Black?.toLowerCase() === me ? "b" : null;
    const known = identifyOpening(replay.moves.map((m) => m.san));
    const explicitExt = cleanStr(item.externalId, 200);
    rows.push({
      userId,
      source,
      externalId: explicitExt ?? createHash("sha256").update(item.pgn.trim()).digest("hex"),
      pgn: item.pgn.trim(),
      startFen: cleanStr(h.FEN, 200),
      whiteName: cleanStr(h.White, 80) ?? "White",
      blackName: cleanStr(h.Black, 80) ?? "Black",
      whiteRating: validRating(h.WhiteElo),
      blackRating: validRating(h.BlackElo),
      result: replay.result,
      termination: cleanStr(item.termination, 100) ?? cleanStr(h.Termination, 100),
      timeControl: cleanStr(h.TimeControl, 40),
      timeClass: cleanStr(item.timeClass, 20) ?? classifyTimeControl(h.TimeControl),
      eco: cleanStr(h.ECO, 20) ?? known?.eco ?? null,
      opening: cleanStr(h.Opening, 120) ?? openingFromUrl(h.ECOUrl) ?? known?.name ?? null,
      date: parseDate(h),
      moveCount: Math.ceil(replay.moves.length / 2),
      userColor,
      playerName: cleanStr(playerName, 80),
      sourceUrl: cleanStr(item.url, 500) ?? cleanStr(h.Link, 500),
    });
  }
  return { rows, invalid };
}

export async function importGames(
  userId: string,
  source: ImportSource,
  items: ImportItem | ImportItem[],
  playerName?: string | null,
  executor?: GamesInsertExecutor
) {
  const { rows, invalid } = buildGameRows(userId, source, items, playerName);
  let dbExec: GamesInsertExecutor;
  if (executor) {
    dbExec = executor;
  } else {
    const mod = await import("@/db");
    dbExec = mod.db as unknown as GamesInsertExecutor;
  }
  let imported = 0;
  const insertedIds: string[] = [];
  for (let i = 0; i < rows.length; i += 100) {
    const added = await dbExec
      .insert(games)
      .values(rows.slice(i, i + 100))
      .onConflictDoNothing()
      .returning({ id: games.id });
    imported += added.length;
    for (const row of added) insertedIds.push(row.id);
  }
  return { imported, duplicates: rows.length - imported, invalid, ids: insertedIds, latestId: insertedIds.at(-1) ?? null };
}
