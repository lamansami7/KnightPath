import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { Chess } from "chess.js";
import { db } from "@/db";
import { onlineGames } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { and, eq } from "drizzle-orm";
import { publicGame } from "@/lib/server/online";

type Row = typeof onlineGames.$inferSelect;

/** Tell each client which side it is playing. */
function reply(game: Row, userId: string) {
  return NextResponse.json({ game: publicGame(game, userId), you: game.whiteUserId === userId ? "w" : game.blackUserId === userId ? "b" : null, now: Date.now() });
}

async function loadGame(code: string) {
  const rows = await db.select().from(onlineGames).where(eq(onlineGames.code, code.toUpperCase())).limit(1);
  return rows[0] ?? null;
}

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { code } = await params;
  const game = await loadGame(code);
  if (!game) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  const isParticipant = game.whiteUserId === user.id || game.blackUserId === user.id;
  if (!isParticipant && game.status !== "waiting") {
    return NextResponse.json({ error: "This game is private." }, { status: 403 });
  }
  // Flag fall check
  if (game.status === "active") {
    const elapsed = Date.now() - game.lastMoveAt.getTime();
    const turn = new Chess(game.fen).turn();
    const remaining = (turn === "w" ? game.whiteTimeMs ?? 0 : game.blackTimeMs ?? 0) - elapsed;
    if (remaining <= 0) {
      const winner = turn === "w" ? "0-1" : "1-0";
      const [updated] = await db
        .update(onlineGames)
        .set({ status: "finished", result: winner, updatedAt: new Date() })
        .where(eq(onlineGames.id, game.id))
        .returning();
      return reply(updated, user.id);
    }
  }
  return reply(game, user.id);
}

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { code } = await params;
  const game = await loadGame(code);
  if (!game) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const action = body.action ?? "move";

  if (action === "cancel") {
    if (game.status !== "waiting" || game.whiteUserId !== user.id) return NextResponse.json({ error: "Cannot cancel." }, { status: 409 });
    await db.delete(onlineGames).where(eq(onlineGames.id, game.id));
    return NextResponse.json({ game: null });
  }

  if (action === "join") {
    if (game.status !== "waiting") return NextResponse.json({ error: "Game is no longer open." }, { status: 409 });
    if (game.whiteUserId === user.id) return NextResponse.json({ error: "You cannot join your own game." }, { status: 400 });
    const [updated] = await db
      .update(onlineGames)
      .set({ blackUserId: user.id, blackName: user.name, status: "active", lastMoveAt: new Date(), updatedAt: new Date() })
      // Only one player can claim the seat, even if two join at once.
      .where(and(eq(onlineGames.id, game.id), eq(onlineGames.status, "waiting")))
      .returning();
    if (!updated) return NextResponse.json({ error: "Someone else joined first." }, { status: 409 });
    return reply(updated, user.id);
  }

  const isWhite = game.whiteUserId === user.id;
  const isBlack = game.blackUserId === user.id;
  if (!isWhite && !isBlack) return NextResponse.json({ error: "You are not a participant." }, { status: 403 });

  if (action === "rematch") {
    if (game.status !== "finished" || !game.blackUserId || !game.blackName) return NextResponse.json({ error: "Rematch is not available." }, { status: 409 });
    if (game.rematchCode || game.rematchBy === user.id) return reply(game, user.id);
    if (!game.rematchBy) {
      const [offered] = await db.update(onlineGames).set({ rematchBy: user.id }).where(eq(onlineGames.id, game.id)).returning();
      return reply(offered, user.id);
    }
    const [base] = game.timeControl.split("+").map(Number);
    const code = randomBytes(4).toString("hex").toUpperCase();
    await db.insert(onlineGames).values({
      code,
      whiteUserId: game.blackUserId,
      whiteName: game.blackName,
      blackUserId: game.whiteUserId,
      blackName: game.whiteName,
      status: "active",
      timeControl: game.timeControl,
      whiteTimeMs: base * 60000,
      blackTimeMs: base * 60000,
    });
    const [updated] = await db.update(onlineGames).set({ rematchCode: code }).where(eq(onlineGames.id, game.id)).returning();
    return reply(updated, user.id);
  }

  if (game.status !== "active") return NextResponse.json({ error: "Game is not active." }, { status: 409 });

  if (action === "resign") {
    const result = isWhite ? "0-1" : "1-0";
    const [updated] = await db
      .update(onlineGames)
      .set({ status: "finished", result, updatedAt: new Date() })
      .where(eq(onlineGames.id, game.id))
      .returning();
    return reply(updated, user.id);
  }

  if (action === "draw-offer") {
    // Accepting requires the opponent to call draw-accept; store offer in result marker
    const [updated] = await db
      .update(onlineGames)
      .set({ result: isWhite ? "draw-offer-w" : "draw-offer-b", updatedAt: new Date() })
      .where(eq(onlineGames.id, game.id))
      .returning();
    return reply(updated, user.id);
  }

  if (action === "draw-accept") {
    if (game.result !== (isWhite ? "draw-offer-b" : "draw-offer-w")) {
      return NextResponse.json({ error: "No draw offer pending." }, { status: 409 });
    }
    const [updated] = await db
      .update(onlineGames)
      .set({ status: "finished", result: "1/2-1/2", updatedAt: new Date() })
      .where(eq(onlineGames.id, game.id))
      .returning();
    return reply(updated, user.id);
  }

  if (action === "decline-draw") {
    const [updated] = await db
      .update(onlineGames)
      .set({ result: "*", updatedAt: new Date() })
      .where(eq(onlineGames.id, game.id))
      .returning();
    return reply(updated, user.id);
  }

  // Move: replay the move list so repetition and 50-move draws are detected.
  const chess = new Chess();
  for (const san of game.pgn.split(" ").filter(Boolean)) chess.move(san);
  const expectedColor = chess.turn();
  if ((expectedColor === "w" && !isWhite) || (expectedColor === "b" && !isBlack)) {
    return NextResponse.json({ error: "It is not your turn." }, { status: 409 });
  }
  const uci = String(body.uci ?? "");
  if (uci.length < 4) return NextResponse.json({ error: "Invalid move." }, { status: 400 });
  let move;
  try {
    move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined,
    });
  } catch {
    return NextResponse.json({ error: "Illegal move." }, { status: 400 });
  }
  // Clock handling: deduct elapsed time from the mover, add increment
  const elapsed = Date.now() - game.lastMoveAt.getTime();
  const [base, inc] = game.timeControl.split("+").map((x: string) => Number(x) || 0);
  const incMs = inc * 1000;
  let whiteTimeMs = game.whiteTimeMs ?? 0;
  let blackTimeMs = game.blackTimeMs ?? 0;
  if (expectedColor === "w") whiteTimeMs = Math.max(0, whiteTimeMs - elapsed + incMs);
  else blackTimeMs = Math.max(0, blackTimeMs - elapsed + incMs);

  let result = "*";
  let status: "active" | "finished" = "active";
  if (chess.isCheckmate()) {
    result = expectedColor === "w" ? "1-0" : "0-1";
    status = "finished";
  } else if (chess.isStalemate() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial() || chess.isDraw()) {
    result = "1/2-1/2";
    status = "finished";
  }
  if (whiteTimeMs <= 0 || blackTimeMs <= 0) {
    result = whiteTimeMs <= 0 ? "0-1" : "1-0";
    status = "finished";
  }
  const pgn = game.pgn ? `${game.pgn} ${move.san}` : move.san;
  const [updated] = await db
    .update(onlineGames)
    .set({
      fen: chess.fen(),
      pgn,
      whiteTimeMs,
      blackTimeMs,
      lastMoveAt: new Date(),
      status,
      result,
      updatedAt: new Date(),
    })
    // Reject the write if another request changed the position first.
    .where(and(eq(onlineGames.id, game.id), eq(onlineGames.fen, game.fen), eq(onlineGames.status, "active")))
    .returning();
  if (!updated) return NextResponse.json({ error: "The position changed. Please try again." }, { status: 409 });
  return reply(updated, user.id);
}
