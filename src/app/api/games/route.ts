import { NextResponse } from "next/server";
import { and, desc, eq, getTableColumns, sql } from "drizzle-orm";
import { db } from "@/db";
import { games } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { importGames, type ImportItem } from "@/lib/import";
import { classifyTimeControl, openingFromUrl, splitPgnGames, replayPgn, pgnHeaders } from "@/lib/chess/pgn";
import { identifyOpening } from "@/lib/chess/openings";
import { normalizeResult } from "@/lib/chess/rules";
import { apiErrorStatus, isUuid, readJsonLimited } from "@/lib/server/validate";

export async function GET(req: Request) {
  try {
    const user = await requireUser();
    const url = new URL(req.url);
    const withAnalysis = url.searchParams.get("analysis") === "1";
    const withPgn = url.searchParams.get("pgn") === "1";
    const id = url.searchParams.get("id");

    if (id) {
      if (!isUuid(id)) return NextResponse.json({ error: "Game not found." }, { status: 404 });
      const [game] = await db
        .select()
        .from(games)
        .where(and(eq(games.id, id), eq(games.userId, user.id)));
      if (!game) return NextResponse.json({ error: "Game not found." }, { status: 404 });
      return NextResponse.json({ game });
    }

    const columns = getTableColumns(games);
    const rows = await db
      .select({
        ...columns,
        analysis: withAnalysis ? columns.analysis : sql<null>`null`,
        // Game lists on low-powered devices should not pay to download every
        // PGN. Pages that replay moves request ?pgn=1; review-by-id always
        // returns the full row. Empty string keeps the client's GameRow shape.
        pgn: withPgn ? columns.pgn : sql<string>``,
      })
      .from(games)
      .where(eq(games.userId, user.id))
      .orderBy(sql`${games.date} desc nulls last`, desc(games.createdAt))
      .limit(1000);
    return NextResponse.json({ games: rows });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("GET /api/games failed:", e);
    return NextResponse.json({ error: "Could not load games." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const body = (await readJsonLimited(req, 3_000_000)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const sourceRaw = typeof body.source === "string" ? body.source : "manual";
    const source: "manual" | "file" | "local" =
      sourceRaw === "manual" || sourceRaw === "file" || sourceRaw === "local" ? sourceRaw : "manual";

    // Support structured items[] (e.g. online/external imports with explicit externalId)
    let items: ImportItem[];
    if (Array.isArray(body.items)) {
      items = (body.items as ImportItem[]).slice(0, 200);
    } else {
      const text: string = Array.isArray(body.pgns) ? body.pgns.join("\n\n") : String(body.pgn ?? "");
      const extId = typeof body.externalId === "string" && body.externalId.trim() ? body.externalId.trim().slice(0, 200) : undefined;
      const termination = typeof body.termination === "string" && body.termination.trim() ? body.termination.trim().slice(0, 100) : undefined;
      items = splitPgnGames(text.slice(0, 3_000_000)).map((pgn, idx) => ({
        pgn,
        externalId: idx === 0 ? extId : extId ? `${extId}:${idx}` : undefined,
        termination,
      }));
    }

    if (!items.length) {
      return NextResponse.json({ error: "No PGN data provided." }, { status: 400 });
    }

    const playerNameRaw = typeof body.playerName === "string" && body.playerName.trim() ? body.playerName.trim().slice(0, 80) : null;
    const player = playerNameRaw || user.chesscomUsername || user.lichessUsername || user.name;

    // If saving a single local/online game with explicit userColor/externalId, validate and persist directly
    const singleExtId = items.length === 1 ? items[0].externalId : undefined;
    if (items.length === 1 && singleExtId && (body.userColor === "w" || body.userColor === "b" || body.termination || body.externalId)) {
      const item = items[0];
      const replay = replayPgn(item.pgn);
      if (!replay) {
        return NextResponse.json({ error: "That PGN could not be read or contains illegal moves." }, { status: 400 });
      }
      const [existing] = await db
        .select({ id: games.id })
        .from(games)
        .where(and(eq(games.userId, user.id), eq(games.externalId, singleExtId)));
      if (existing) {
        return NextResponse.json({ imported: 0, duplicates: 1, invalid: 0, latestId: existing.id });
      }
      const h = pgnHeaders(item.pgn);
      const userColor = body.userColor === "w" || body.userColor === "b" ? body.userColor : null;
      const whiteName = typeof body.whiteName === "string" && body.whiteName.trim() ? body.whiteName.trim().slice(0, 80) : (h.White ?? "White");
      const blackName = typeof body.blackName === "string" && body.blackName.trim() ? body.blackName.trim().slice(0, 80) : (h.Black ?? "Black");
      const whiteRating = typeof body.whiteRating === "number" && Number.isInteger(body.whiteRating) && body.whiteRating >= 0 && body.whiteRating <= 4000 ? body.whiteRating : null;
      const blackRating = typeof body.blackRating === "number" && Number.isInteger(body.blackRating) && body.blackRating >= 0 && body.blackRating <= 4000 ? body.blackRating : null;
      const result = body.result !== undefined ? normalizeResult(body.result) : replay.result;
      const timeControl =
        typeof body.timeControl === "string" && body.timeControl.trim() ? body.timeControl.trim().slice(0, 40) : (h.TimeControl ?? null);
      const knownOpening = identifyOpening(replay.moves.map((m) => m.san));
      const [inserted] = await db
        .insert(games)
        .values({
          userId: user.id,
          source,
          externalId: singleExtId,
          pgn: item.pgn.trim(),
          startFen: h.FEN ?? null,
          whiteName,
          blackName,
          whiteRating,
          blackRating,
          result,
          termination: item.termination ?? h.Termination ?? null,
          timeControl,
          timeClass: classifyTimeControl(timeControl),
          eco: h.ECO ?? knownOpening?.eco ?? null,
          opening: h.Opening ?? openingFromUrl(h.ECOUrl) ?? knownOpening?.name ?? null,
          date: new Date(),
          moveCount: Math.ceil(replay.moves.length / 2),
          userColor,
          playerName: player,
        })
        .onConflictDoNothing()
        .returning({ id: games.id });
      if (inserted) {
        return NextResponse.json({ imported: 1, duplicates: 0, invalid: 0, latestId: inserted.id }, { status: 201 });
      }
      const [dup] = await db
        .select({ id: games.id })
        .from(games)
        .where(and(eq(games.userId, user.id), eq(games.externalId, singleExtId)));
      if (dup) return NextResponse.json({ imported: 0, duplicates: 1, invalid: 0, latestId: dup.id });
    }

    const result = await importGames(user.id, source, items, player);
    if (!result.imported && !result.duplicates) {
      return NextResponse.json({ error: "No valid chess games were found in that PGN." }, { status: 400 });
    }

    const latestId =
      result.ids[result.ids.length - 1] ??
      (
        await db
          .select({ id: games.id })
          .from(games)
          .where(eq(games.userId, user.id))
          .orderBy(desc(games.createdAt))
          .limit(1)
      )[0]?.id ??
      null;

    return NextResponse.json({ imported: result.imported, duplicates: result.duplicates, invalid: result.invalid, latestId });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("POST /api/games failed:", e);
    return NextResponse.json({ error: "Could not save game." }, { status: 500 });
  }
}
