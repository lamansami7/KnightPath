import { randomBytes } from "crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { and, desc, eq, isNull, ne, or } from "drizzle-orm";
import { Chess, type Color } from "chess.js";
import { onlineGames } from "@/db/schema";
import { buildGamePgn } from "@/lib/chess/game-state";
import { pgnHeaders } from "@/lib/chess/pgn";
import {
  computeActiveClocks,
  oppositeClockColor,
  parseMinuteTimeControl,
  parseTimeControl,
  settleMoveClock,
} from "@/lib/chess/clock";

function parseOnlineTimeControl(tc: string) {
  const m = parseMinuteTimeControl(tc);
  if (m.valid) return m;
  return parseTimeControl(tc);
}
import {
  adjudicateFlagFall,
  applyLegalMove,
  gameOutcome,
  isPromotionMove,
  normalizeResult,
  resignationResult,
  validateLegalFen,
  type GameResult,
} from "@/lib/chess/rules";

export type OnlineDb =
  | NodePgDatabase<Record<string, never>>
  | PgliteDatabase<Record<string, never>>;

export type OnlineGameRow = typeof onlineGames.$inferSelect;

export type OnlineGamePublic = {
  id: string;
  code: string;
  whiteName: string;
  blackName: string | null;
  hasOpponent: boolean;
  pgn: string;
  fen: string;
  status: "waiting" | "active" | "finished";
  result: GameResult;
  termination: string | null;
  drawOffer: Color | null;
  rematch: "mine" | "theirs" | null;
  rematchCode: string | null;
  timeControl: string;
  whiteTimeMs: number;
  blackTimeMs: number;
  lastMoveAt: string;
  turnStartedAt: number;
  turn: Color;
  ply: number;
  inCheck: boolean;
  serverNow: number;
  createdAt: string;
  updatedAt: string;
};

export type OnlineReply = {
  game: OnlineGamePublic;
  you: Color | null;
  now: number;
  duplicate?: boolean;
  flagged?: boolean;
};

export type OnlineServiceResult =
  | { ok: true; status: number; body: OnlineReply }
  | { ok: false; status: number; error: string; game?: OnlineGamePublic; you?: Color | null; now?: number };

export const WAITING_GAME_TTL_MS = 30 * 60 * 1000;
const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export function createRoomCode(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}

export function parseOnlinePgnMoves(pgn: string): string[] {
  if (!pgn || !pgn.trim()) return [];
  // Support both space-separated SAN list (legacy online storage) and full PGNs
  if (!pgn.includes("[") && !/\d+\./.test(pgn)) {
    const chess = new Chess();
    const tokens = pgn.trim().split(/\s+/).filter(Boolean);
    for (const tok of tokens) chess.move(tok);
    return chess.history();
  }
  const chess = new Chess();
  chess.loadPgn(pgn, { strict: true });
  return chess.history();
}

function extractMeta(game: OnlineGameRow): { drawOffer: Color | null; termination: string | null } {
  let drawOffer: Color | null = null;
  let termination: string | null = null;

  // Legacy compatibility: older rows stored draw offers in `result`
  if (game.status === "active") {
    if (game.result === "draw-offer-w") drawOffer = "w";
    else if (game.result === "draw-offer-b") drawOffer = "b";
  } else if (game.status === "finished" && game.result === "1/2-1/2") {
    termination = "agreement";
  }

  // Current storage: standard PGN headers `[DrawOffer "..."]` and `[Termination "..."]`
  if (game.pgn && game.pgn.includes("[")) {
    const h = pgnHeaders(game.pgn);
    if (game.status === "active") {
      if (h.DrawOffer === "w" || h.DrawOffer === "b") drawOffer = h.DrawOffer;
      else if (h.DrawOffer === "") drawOffer = null;
    }
    if (game.status === "finished" && typeof h.Termination === "string" && h.Termination.trim()) {
      termination = h.Termination.trim();
    }
  }

  return { drawOffer, termination };
}

function pgnTimeControl(tc: string): string {
  const parsed = parseOnlineTimeControl(tc);
  return parsed.valid ? `${parsed.baseSec}+${parsed.incSec}` : tc;
}

function buildStoredOnlinePgn(opts: {
  sans: string[];
  result: GameResult;
  termination?: string | null;
  drawOffer?: Color | null;
  timeControl: string;
  whiteName: string;
  blackName: string;
  date: Date;
}): string {
  let pgn = buildGamePgn({
    sans: opts.sans,
    white: opts.whiteName || "White",
    black: opts.blackName || "Black",
    result: opts.result,
    termination: opts.termination ?? null,
    // Stored online time controls use UI minutes ("10+0"); PGN headers use seconds.
    timeControl: pgnTimeControl(opts.timeControl),
    event: "KnightPath Online",
    date: opts.date,
  });
  const extraHeaders: string[] = [];
  if (opts.drawOffer === "w" || opts.drawOffer === "b") {
    extraHeaders.push(`[DrawOffer "${opts.drawOffer}"]`);
  }
  if (extraHeaders.length > 0) {
    const sep = pgn.indexOf("\n\n");
    if (sep !== -1) {
      pgn = `${pgn.slice(0, sep)}\n${extraHeaders.join("\n")}${pgn.slice(sep)}`;
    } else {
      pgn = `${extraHeaders.join("\n")}\n\n${pgn}`;
    }
  }
  return pgn;
}

function rewriteStoredPgn(
  game: OnlineGameRow,
  updates: { result?: GameResult; termination?: string | null; drawOffer?: Color | null }
): string {
  let sans: string[] = [];
  try {
    sans = parseOnlinePgnMoves(game.pgn);
  } catch {
    sans = [];
  }
  return buildStoredOnlinePgn({
    sans,
    result: updates.result ?? (game.status === "finished" ? normalizeResult(game.result) : "*"),
    termination: updates.termination ?? null,
    drawOffer: updates.drawOffer ?? null,
    timeControl: game.timeControl,
    whiteName: game.whiteName ?? "White",
    blackName: game.blackName ?? "Black",
    date: game.createdAt,
  });
}

/** Plies that must have been played to reach this FEN, from its move number. */
function fenPlies(fen: string): number | null {
  const parts = typeof fen === "string" ? fen.trim().split(/\s+/) : [];
  if (parts.length < 6) return null;
  const fullmove = Number(parts[5]);
  if (!Number.isInteger(fullmove) || fullmove < 1) return null;
  return (fullmove - 1) * 2 + (parts[1] === "b" ? 1 : 0);
}

export function replayOnlineChess(game: Pick<OnlineGameRow, "fen" | "pgn">): { chess: Chess; sans: string[] } | null {
  const trimmedPgn = typeof game.pgn === "string" ? game.pgn.trim() : "";
  const plies = fenPlies(game.fen);
  if (!trimmedPgn) {
    const check = validateLegalFen(game.fen);
    if (check.ok) {
      // A start-position FEN legitimately has no move history yet. A
      // mid-game FEN without SANs does NOT: callers rebuild the stored PGN
      // from `sans`, so fabricating an empty history would silently
      // truncate the game. Report corruption instead.
      return plies === 0 ? { chess: check.chess, sans: [] } : null;
    }
    try {
      return { chess: new Chess(), sans: [] };
    } catch {
      return null;
    }
  }
  try {
    const sans = parseOnlinePgnMoves(game.pgn);
    const chess = new Chess();
    for (const san of sans) chess.move(san);
    // PGN and FEN must agree on how many plies were played; if they
    // diverge the row is corrupt and further writes would compound it.
    if (plies !== null && plies !== sans.length) return null;
    return { chess, sans };
  } catch {
    const check = validateLegalFen(game.fen);
    if (check.ok && plies === 0) return { chess: check.chess, sans: [] };
    return null;
  }
}

export function deriveTermination(game: OnlineGameRow, chess: Chess): string | null {
  if (game.status !== "finished") return null;
  const meta = extractMeta(game);
  if (meta.termination) return meta.termination;
  if (chess.isCheckmate()) return "checkmate";
  if (chess.isStalemate()) return "stalemate";
  if (chess.isThreefoldRepetition()) return "threefold repetition";
  if (chess.isInsufficientMaterial()) return "insufficient material";
  if (chess.isDrawByFiftyMoves()) return "fifty-move rule";
  return null;
}

/** Strip account ids before an online game is sent to a browser. */
export function publicGame(game: OnlineGameRow, userId: string, now = Date.now()): OnlineGamePublic {
  let turn: Color = "w";
  let ply = 0;
  let inCheck = false;
  let derivedTermination: string | null = null;

  const replayed = replayOnlineChess(game);
  if (replayed) {
    turn = replayed.chess.turn();
    ply = replayed.sans.length;
    inCheck = replayed.chess.isCheck();
    derivedTermination = deriveTermination(game, replayed.chess);
  } else {
    try {
      const c = new Chess(game.fen);
      turn = c.turn();
      inCheck = c.isCheck();
    } catch {
      // keep defaults
    }
  }

  const meta = extractMeta(game);
  const safeResult: GameResult = game.status === "finished" ? normalizeResult(game.result) : "*";
  const whiteTimeMs = typeof game.whiteTimeMs === "number" && Number.isFinite(game.whiteTimeMs) ? Math.max(0, game.whiteTimeMs) : 0;
  const blackTimeMs = typeof game.blackTimeMs === "number" && Number.isFinite(game.blackTimeMs) ? Math.max(0, game.blackTimeMs) : 0;
  const turnStartedAtMs = game.lastMoveAt.getTime();

  const rematch: "mine" | "theirs" | null = game.rematchBy
    ? game.rematchBy === userId
      ? "mine"
      : "theirs"
    : null;

  return {
    id: game.id,
    code: game.code,
    whiteName: game.whiteName ?? "White",
    blackName: game.blackName ?? null,
    hasOpponent: Boolean(game.blackUserId),
    pgn: game.pgn,
    fen: game.fen,
    status: game.status,
    result: safeResult,
    termination: derivedTermination,
    drawOffer: game.status === "active" ? meta.drawOffer : null,
    rematch,
    rematchCode: game.rematchCode ?? null,
    timeControl: game.timeControl,
    whiteTimeMs,
    blackTimeMs,
    lastMoveAt: game.lastMoveAt.toISOString(),
    turnStartedAt: turnStartedAtMs,
    turn,
    ply,
    inCheck,
    serverNow: now,
    createdAt: game.createdAt.toISOString(),
    updatedAt: game.updatedAt.toISOString(),
  };
}

export function playerColorOf(game: OnlineGameRow, userId: string): Color | null {
  if (game.whiteUserId === userId) return "w";
  if (game.blackUserId === userId) return "b";
  return null;
}

function isParticipant(game: OnlineGameRow, userId: string): { white: boolean; black: boolean; any: boolean } {
  const white = game.whiteUserId === userId;
  const black = game.blackUserId === userId;
  return { white, black, any: white || black };
}

/**
 * Authoritatively settles an active game if the side to move has run out of time
 * or if the position has reached a terminal chess condition.
 * Uses an atomic conditional UPDATE so concurrent requests never double-adjudicate.
 */
export async function settleOnlineGameIfNeeded(
  db: OnlineDb,
  game: OnlineGameRow,
  now: number
): Promise<{ game: OnlineGameRow; flagged: boolean }> {
  if (game.status !== "active") {
    return { game, flagged: false };
  }
  const replayed = replayOnlineChess(game);
  if (!replayed) {
    return { game, flagged: false };
  }

  const { chess } = replayed;
  const turn = chess.turn();
  const whiteTimeMs = typeof game.whiteTimeMs === "number" ? game.whiteTimeMs : 0;
  const blackTimeMs = typeof game.blackTimeMs === "number" ? game.blackTimeMs : 0;
  const turnStartedAt = game.lastMoveAt.getTime();
  const active = computeActiveClocks({ w: whiteTimeMs, b: blackTimeMs }, turn, turnStartedAt, now);

  if (active.flagged) {
    const adjudication = adjudicateFlagFall(chess, active.flagged);
    const nextPgn = rewriteStoredPgn(game, {
      result: adjudication.result,
      termination: adjudication.termination,
      drawOffer: null,
    });
    const updated = await db
      .update(onlineGames)
      .set({
        status: "finished",
        result: adjudication.result,
        pgn: nextPgn,
        whiteTimeMs: active.w,
        blackTimeMs: active.b,
        updatedAt: new Date(now),
      })
      .where(
        and(
          eq(onlineGames.id, game.id),
          eq(onlineGames.status, "active"),
          eq(onlineGames.lastMoveAt, game.lastMoveAt)
        )
      )
      .returning();

    if (updated.length > 0) {
      return { game: updated[0], flagged: true };
    }
    const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, game.id));
    return { game: latest ?? game, flagged: latest?.status === "finished" };
  }

  const outcome = gameOutcome(chess);
  if (outcome.over) {
    const nextPgn = rewriteStoredPgn(game, {
      result: outcome.result,
      termination: outcome.termination,
      drawOffer: null,
    });
    const updated = await db
      .update(onlineGames)
      .set({
        status: "finished",
        result: outcome.result,
        pgn: nextPgn,
        whiteTimeMs: active.w,
        blackTimeMs: active.b,
        updatedAt: new Date(now),
      })
      .where(
        and(
          eq(onlineGames.id, game.id),
          eq(onlineGames.status, "active"),
          eq(onlineGames.fen, game.fen)
        )
      )
      .returning();

    if (updated.length > 0) {
      return { game: updated[0], flagged: false };
    }
    const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, game.id));
    return { game: latest ?? game, flagged: false };
  }

  return { game, flagged: false };
}

export async function listOnlineLobby(
  db: OnlineDb,
  userId: string,
  now = Date.now()
): Promise<{ ok: true; body: { open: OnlineGamePublic[]; mine: OnlineGamePublic[] } }> {
  const [waiting, mine] = await Promise.all([
    db.select().from(onlineGames).where(eq(onlineGames.status, "waiting")).orderBy(desc(onlineGames.createdAt)).limit(20),
    db
      .select()
      .from(onlineGames)
      .where(or(eq(onlineGames.whiteUserId, userId), eq(onlineGames.blackUserId, userId)))
      .orderBy(desc(onlineGames.updatedAt))
      .limit(10),
  ]);

  const open = waiting
    .filter((g) => !g.blackUserId && g.whiteUserId !== userId && now - g.createdAt.getTime() < WAITING_GAME_TTL_MS)
    .map((g) => publicGame(g, userId, now));
  const minePublic = mine.map((g) => publicGame(g, userId, now));

  return { ok: true, body: { open, mine: minePublic } };
}

export async function createOnlineGame(
  db: OnlineDb,
  user: { id: string; name?: string | null },
  body: unknown,
  now = Date.now()
): Promise<{ ok: true; status: number; body: { game: OnlineGamePublic } } | { ok: false; status: number; error: string }> {
  const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const rawTc = typeof obj.timeControl === "string" ? obj.timeControl.trim() : "10+0";
  const tc = parseMinuteTimeControl(rawTc);
  if (!tc.valid) {
    return {
      ok: false,
      status: 400,
      error: "Invalid time control. Use minutes+increment in seconds (e.g. 1+0, 3+2, 5+0, 10+0, 15+10).",
    };
  }

  const whiteName = (user.name && user.name.trim().slice(0, 40)) || "White";
  const nowDate = new Date(now);

  for (let attempt = 0; attempt < 6; attempt++) {
    const code = createRoomCode();
    const [game] = await db
      .insert(onlineGames)
      .values({
        code,
        whiteUserId: user.id,
        whiteName,
        status: "waiting",
        result: "*",
        timeControl: rawTc,
        whiteTimeMs: tc.initialMs,
        blackTimeMs: tc.initialMs,
        lastMoveAt: nowDate,
        createdAt: nowDate,
        updatedAt: nowDate,
      })
      .onConflictDoNothing()
      .returning();
    if (game) {
      return { ok: true, status: 200, body: { game: publicGame(game, user.id, now) } };
    }
  }

  return { ok: false, status: 503, error: "Could not allocate a unique room code. Please try again." };
}

export async function getOnlineGame(
  db: OnlineDb,
  userId: string,
  rawCode: string,
  now = Date.now()
): Promise<OnlineServiceResult> {
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) {
    return { ok: false, status: 404, error: "Game not found." };
  }

  const [existing] = await db.select().from(onlineGames).where(eq(onlineGames.code, code)).limit(1);
  if (!existing) {
    return { ok: false, status: 404, error: "Game not found." };
  }

  const you = playerColorOf(existing, userId);
  const waitingOpen = existing.status === "waiting" && !existing.blackUserId;
  if (!you && !waitingOpen) {
    return { ok: false, status: 403, error: "This game is private." };
  }
  if (!you && waitingOpen && now - existing.createdAt.getTime() > WAITING_GAME_TTL_MS) {
    return { ok: false, status: 410, error: "This waiting room has expired." };
  }

  if (existing.status === "active" && you) {
    const settled = await settleOnlineGameIfNeeded(db, existing, now);
    return {
      ok: true,
      status: 200,
      body: { game: publicGame(settled.game, userId, now), you, now },
    };
  }

  return {
    ok: true,
    status: 200,
    body: { game: publicGame(existing, userId, now), you, now },
  };
}

export async function handleOnlineAction(
  db: OnlineDb,
  user: { id: string; name?: string | null },
  rawCode: string,
  body: unknown,
  now = Date.now()
): Promise<OnlineServiceResult> {
  const userId = user.id;
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) {
    return { ok: false, status: 404, error: "Game not found." };
  }
  if (!body || typeof body !== "object") {
    return { ok: false, status: 400, error: "Invalid request body." };
  }

  const input = body as Record<string, unknown>;
  const action = typeof input.action === "string" ? input.action : "move";
  const [initial] = await db.select().from(onlineGames).where(eq(onlineGames.code, code)).limit(1);
  if (!initial) {
    return { ok: false, status: 404, error: "Game not found." };
  }

  // 1. CANCEL (creator only, atomic check on status='waiting')
  if (action === "cancel") {
    if (initial.whiteUserId !== userId) {
      return { ok: false, status: 403, error: "Cannot cancel." };
    }
    if (initial.status !== "waiting") {
      return {
        ok: false,
        status: 409,
        error: "Game has already started.",
        game: publicGame(initial, userId, now),
        you: playerColorOf(initial, userId),
        now,
      };
    }
    const deleted = await db
      .delete(onlineGames)
      .where(
        and(
          eq(onlineGames.id, initial.id),
          eq(onlineGames.status, "waiting"),
          eq(onlineGames.whiteUserId, userId)
        )
      )
      .returning();

    if (deleted.length === 0) {
      const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, initial.id));
      if (!latest) return { ok: false, status: 404, error: "Game not found." };
      return {
        ok: false,
        status: 409,
        error: "Game has already started.",
        game: publicGame(latest, userId, now),
        you: playerColorOf(latest, userId),
        now,
      };
    }
    return {
      ok: true,
      status: 200,
      body: { game: null as unknown as OnlineGamePublic, you: "w", now },
    };
  }

  // 2. JOIN (open waiting room or idempotent re-join by already-seated Black player)
  if (action === "join") {
    if (initial.whiteUserId === userId) {
      return { ok: false, status: 400, error: "You cannot join your own game." };
    }
    if (initial.status === "active" && initial.blackUserId === userId) {
      const settled = await settleOnlineGameIfNeeded(db, initial, now);
      return {
        ok: true,
        status: 200,
        body: { game: publicGame(settled.game, userId, now), you: "b", now },
      };
    }
    if (initial.status !== "waiting" || initial.blackUserId) {
      return {
        ok: false,
        status: 409,
        error: "Game is no longer open.",
        game: isParticipant(initial, userId).any ? publicGame(initial, userId, now) : undefined,
        you: playerColorOf(initial, userId),
        now,
      };
    }
    if (now - initial.createdAt.getTime() > WAITING_GAME_TTL_MS) {
      return { ok: false, status: 410, error: "This waiting room has expired. Create a new game instead." };
    }

    const tc = parseOnlineTimeControl(initial.timeControl);
    const initialMs = tc.valid ? tc.initialMs : Math.max(1000, initial.whiteTimeMs ?? 600000);
    const blackName = (user.name && user.name.trim().slice(0, 40)) || "Black";
    const nowDate = new Date(now);

    const joined = await db
      .update(onlineGames)
      .set({
        blackUserId: userId,
        blackName,
        status: "active",
        whiteTimeMs: initialMs,
        blackTimeMs: initialMs,
        lastMoveAt: nowDate,
        updatedAt: nowDate,
      })
      .where(
        and(
          eq(onlineGames.id, initial.id),
          eq(onlineGames.status, "waiting"),
          isNull(onlineGames.blackUserId)
        )
      )
      .returning();

    if (joined.length > 0) {
      return {
        ok: true,
        status: 200,
        body: { game: publicGame(joined[0], userId, now), you: "b", now },
      };
    }

    const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, initial.id));
    if (latest && latest.status === "active" && latest.blackUserId === userId) {
      return {
        ok: true,
        status: 200,
        body: { game: publicGame(latest, userId, now), you: "b", now },
      };
    }
    return { ok: false, status: 409, error: "Someone else joined first." };
  }

  // All remaining actions require participant membership
  const membership = isParticipant(initial, userId);
  if (!membership.any) {
    return { ok: false, status: 403, error: "You are not a participant." };
  }
  const actorColor: Color = membership.white ? "w" : "b";
  const opponentColor: Color = oppositeClockColor(actorColor);

  // 3. REMATCH (two-step handshake preserved, now race-safe and validates timeControl!)
  if (action === "rematch") {
    if (initial.status !== "finished" || !initial.blackUserId || !initial.blackName) {
      return {
        ok: false,
        status: 409,
        error: "Rematch is not available.",
        game: publicGame(initial, userId, now),
        you: actorColor,
        now,
      };
    }
    const tc = parseOnlineTimeControl(initial.timeControl);
    if (!tc.valid) {
      return { ok: false, status: 400, error: "Invalid time control for rematch." };
    }
    if (initial.rematchCode || initial.rematchBy === userId) {
      return {
        ok: true,
        status: 200,
        body: { game: publicGame(initial, userId, now), you: actorColor, now },
      };
    }

    if (!initial.rematchBy) {
      // First player offers rematch (atomic conditional where rematchBy IS NULL)
      const [offered] = await db
        .update(onlineGames)
        .set({ rematchBy: userId, updatedAt: new Date(now) })
        .where(
          and(
            eq(onlineGames.id, initial.id),
            eq(onlineGames.status, "finished"),
            isNull(onlineGames.rematchBy),
            isNull(onlineGames.rematchCode)
          )
        )
        .returning();

      if (offered) {
        return {
          ok: true,
          status: 200,
          body: { game: publicGame(offered, userId, now), you: actorColor, now },
        };
      }

      // Another concurrent request set rematchBy just before us — re-read!
      const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, initial.id));
      if (!latest) return { ok: false, status: 404, error: "Game not found." };
      if (latest.rematchBy === userId || latest.rematchCode) {
        return {
          ok: true,
          status: 200,
          body: { game: publicGame(latest, userId, now), you: actorColor, now },
        };
      }
    }

    // Second player accepts rematch — claim atomically so only ONE rematch game is ever created!
    const newCode = createRoomCode();
    const claimed = await db
      .update(onlineGames)
      .set({ rematchCode: newCode, updatedAt: new Date(now) })
      .where(
        and(
          eq(onlineGames.id, initial.id),
          eq(onlineGames.status, "finished"),
          ne(onlineGames.rematchBy, userId),
          isNull(onlineGames.rematchCode)
        )
      )
      .returning();

    if (claimed.length === 0) {
      const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, initial.id));
      if (!latest) return { ok: false, status: 404, error: "Game not found." };
      return {
        ok: true,
        status: 200,
        body: { game: publicGame(latest, userId, now), you: actorColor, now },
      };
    }

    const [createdRematch] = await db
      .insert(onlineGames)
      .values({
        code: newCode,
        whiteUserId: initial.blackUserId,
        whiteName: initial.blackName,
        blackUserId: initial.whiteUserId,
        blackName: initial.whiteName,
        status: "active",
        result: "*",
        timeControl: initial.timeControl,
        whiteTimeMs: tc.initialMs,
        blackTimeMs: tc.initialMs,
        lastMoveAt: new Date(now),
        createdAt: new Date(now),
        updatedAt: new Date(now),
      })
      .onConflictDoNothing()
      .returning();

    if (!createdRematch) {
      // Code collision retry
      const fallbackCode = createRoomCode();
      await db.insert(onlineGames).values({
        code: fallbackCode,
        whiteUserId: initial.blackUserId,
        whiteName: initial.blackName,
        blackUserId: initial.whiteUserId,
        blackName: initial.whiteName,
        status: "active",
        result: "*",
        timeControl: initial.timeControl,
        whiteTimeMs: tc.initialMs,
        blackTimeMs: tc.initialMs,
        lastMoveAt: new Date(now),
        createdAt: new Date(now),
        updatedAt: new Date(now),
      });
      const [fixed] = await db
        .update(onlineGames)
        .set({ rematchCode: fallbackCode })
        .where(eq(onlineGames.id, initial.id))
        .returning();
      return {
        ok: true,
        status: 200,
        body: { game: publicGame(fixed ?? claimed[0], userId, now), you: actorColor, now },
      };
    }

    return {
      ok: true,
      status: 200,
      body: { game: publicGame(claimed[0], userId, now), you: actorColor, now },
    };
  }

  // All remaining actions require an active game; settle expired clock FIRST!
  const { game, flagged } = await settleOnlineGameIfNeeded(db, initial, now);
  if (game.status !== "active") {
    const pub = publicGame(game, userId, now);
    return {
      ok: false,
      status: 409,
      error: flagged
        ? pub.termination === "timeout vs insufficient material"
          ? "Time expired — game drawn due to insufficient mating material."
          : "Time expired."
        : "Game is not active.",
      game: pub,
      you: actorColor,
      now,
    };
  }

  const replayed = replayOnlineChess(game);
  if (!replayed) {
    return { ok: false, status: 500, error: "Stored game state is corrupted." };
  }
  const { chess, sans } = replayed;
  const meta = extractMeta(game);
  const whiteName = game.whiteName ?? "White";
  const blackName = game.blackName ?? "Black";
  const whiteTimeMs = typeof game.whiteTimeMs === "number" ? game.whiteTimeMs : 0;
  const blackTimeMs = typeof game.blackTimeMs === "number" ? game.blackTimeMs : 0;
  const turnStartedAt = game.lastMoveAt.getTime();

  // 4. RESIGN (atomic active check, freezes active clock at serverNow)
  if (action === "resign") {
    const activeClocks = computeActiveClocks({ w: whiteTimeMs, b: blackTimeMs }, chess.turn(), turnStartedAt, now);
    const result = resignationResult(actorColor);
    const nextPgn = rewriteStoredPgn(game, { result, termination: "resignation", drawOffer: null });
    const [updated] = await db
      .update(onlineGames)
      .set({
        status: "finished",
        result,
        pgn: nextPgn,
        whiteTimeMs: activeClocks.w,
        blackTimeMs: activeClocks.b,
        updatedAt: new Date(now),
      })
      .where(
        and(
          eq(onlineGames.id, game.id),
          eq(onlineGames.status, "active"),
          eq(onlineGames.fen, game.fen),
          eq(onlineGames.lastMoveAt, game.lastMoveAt)
        )
      )
      .returning();

    if (!updated) {
      const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, game.id));
      return {
        ok: false,
        status: 409,
        error: latest?.status === "active" ? "The position changed. Please try again." : "Game is already finished.",
        game: latest ? publicGame(latest, userId, now) : undefined,
        you: actorColor,
        now,
      };
    }
    return {
      ok: true,
      status: 200,
      body: { game: publicGame(updated, userId, now), you: actorColor, now },
    };
  }

  // 5. DRAW OFFER / ACCEPT / DECLINE (including withdrawing own offer; never corrupts `result`)
  if (action === "draw-offer") {
    if (meta.drawOffer === actorColor) {
      return {
        ok: true,
        status: 200,
        body: { game: publicGame(game, userId, now), you: actorColor, now },
      };
    }
    const nextPgn = rewriteStoredPgn(game, { result: "*", termination: null, drawOffer: actorColor });
    const [updated] = await db
      .update(onlineGames)
      .set({ pgn: nextPgn, result: "*", updatedAt: new Date(now) })
      .where(
        and(
          eq(onlineGames.id, game.id),
          eq(onlineGames.status, "active"),
          eq(onlineGames.fen, game.fen),
          eq(onlineGames.lastMoveAt, game.lastMoveAt)
        )
      )
      .returning();
    if (!updated) {
      const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, game.id));
      return {
        ok: false,
        status: 409,
        error: latest?.status === "active" ? "The position changed. Please try again." : "Game is already finished.",
        game: latest ? publicGame(latest, userId, now) : undefined,
        you: actorColor,
        now,
      };
    }
    return {
      ok: true,
      status: 200,
      body: { game: publicGame(updated, userId, now), you: actorColor, now },
    };
  }

  if (action === "draw-accept") {
    if (meta.drawOffer === actorColor) {
      return {
        ok: false,
        status: 403,
        error: "You cannot accept your own draw offer.",
        game: publicGame(game, userId, now),
        you: actorColor,
        now,
      };
    }
    if (meta.drawOffer !== opponentColor) {
      return {
        ok: false,
        status: 409,
        error: "No draw offer pending.",
        game: publicGame(game, userId, now),
        you: actorColor,
        now,
      };
    }
    const activeClocks = computeActiveClocks({ w: whiteTimeMs, b: blackTimeMs }, chess.turn(), turnStartedAt, now);
    const nextPgn = rewriteStoredPgn(game, { result: "1/2-1/2", termination: "agreement", drawOffer: null });
    const [updated] = await db
      .update(onlineGames)
      .set({
        status: "finished",
        result: "1/2-1/2",
        pgn: nextPgn,
        whiteTimeMs: activeClocks.w,
        blackTimeMs: activeClocks.b,
        updatedAt: new Date(now),
      })
      .where(
        and(
          eq(onlineGames.id, game.id),
          eq(onlineGames.status, "active"),
          eq(onlineGames.fen, game.fen),
          eq(onlineGames.lastMoveAt, game.lastMoveAt)
        )
      )
      .returning();
    if (!updated) {
      const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, game.id));
      return {
        ok: false,
        status: 409,
        error: latest?.status === "active" ? "The position changed. Please try again." : "Draw offer is no longer active.",
        game: latest ? publicGame(latest, userId, now) : undefined,
        you: actorColor,
        now,
      };
    }
    return {
      ok: true,
      status: 200,
      body: { game: publicGame(updated, userId, now), you: actorColor, now },
    };
  }

  if (action === "decline-draw") {
    if (!meta.drawOffer) {
      return {
        ok: true,
        status: 200,
        body: { game: publicGame(game, userId, now), you: actorColor, now },
      };
    }
    const nextPgn = rewriteStoredPgn(game, { result: "*", termination: null, drawOffer: null });
    const [updated] = await db
      .update(onlineGames)
      .set({ pgn: nextPgn, result: "*", updatedAt: new Date(now) })
      .where(
        and(
          eq(onlineGames.id, game.id),
          eq(onlineGames.status, "active"),
          eq(onlineGames.fen, game.fen),
          eq(onlineGames.lastMoveAt, game.lastMoveAt)
        )
      )
      .returning();
    if (!updated) {
      const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, game.id));
      return {
        ok: false,
        status: 409,
        error: latest?.status === "active" ? "The position changed. Please try again." : "Game is already finished.",
        game: latest ? publicGame(latest, userId, now) : undefined,
        you: actorColor,
        now,
      };
    }
    return {
      ok: true,
      status: 200,
      body: { game: publicGame(updated, userId, now), you: actorColor, now },
    };
  }

  // 6. MOVE (server-authoritative validation, idempotency, clocks, and outcome detection)
  if (action === "move") {
    const uciRaw = input.uci;
    if (typeof uciRaw !== "string" || !UCI_MOVE_RE.test(uciRaw.trim().toLowerCase())) {
      return { ok: false, status: 400, error: "Invalid move." };
    }
    const uci = uciRaw.trim().toLowerCase();
    const expectedFen = typeof input.expectedFen === "string" ? input.expectedFen.trim() : null;
    const expectedPly =
      typeof input.expectedPly === "number" && Number.isInteger(input.expectedPly) && input.expectedPly >= 0
        ? input.expectedPly
        : null;

    // Idempotent duplicate move handling (e.g. network retry after server committed the move)
    if (expectedFen && expectedPly !== null && sans.length === expectedPly + 1) {
      const prevChess = new Chess();
      for (const s of sans.slice(0, -1)) prevChess.move(s);
      if (prevChess.fen() === expectedFen) {
        const probe = new Chess(expectedFen);
        const moveObj = applyLegalMove(probe, uci);
        if (moveObj && probe.fen() === game.fen) {
          return {
            ok: true,
            status: 200,
            body: { game: publicGame(game, userId, now), you: actorColor, now, duplicate: true },
          };
        }
      }
    } else if (expectedFen && game.fen === expectedFen && expectedPly !== null && sans.length !== expectedPly) {
      return {
        ok: false,
        status: 409,
        error: "Game position has changed.",
        game: publicGame(game, userId, now),
        you: actorColor,
        now,
      };
    } else if (!expectedFen && expectedPly !== null && sans.length === expectedPly + 1) {
      const probe = new Chess();
      for (const s of sans.slice(0, -1)) probe.move(s);
      const lastUci = sans[expectedPly]
        ? (() => {
            try {
              const m = probe.move(sans[expectedPly]);
              return `${m.from}${m.to}${m.promotion ?? ""}`;
            } catch {
              return null;
            }
          })()
        : null;
      if (lastUci === uci) {
        return {
          ok: true,
          status: 200,
          body: { game: publicGame(game, userId, now), you: actorColor, now, duplicate: true },
        };
      }
    }

    if (expectedFen && game.fen !== expectedFen) {
      return {
        ok: false,
        status: 409,
        error: "The position changed. Please try again.",
        game: publicGame(game, userId, now),
        you: actorColor,
        now,
      };
    }
    if (expectedPly !== null && !expectedFen && sans.length !== expectedPly) {
      return {
        ok: false,
        status: 409,
        error: "The position changed. Please try again.",
        game: publicGame(game, userId, now),
        you: actorColor,
        now,
      };
    }

    // Turn authorization check
    const turn = chess.turn();
    if (actorColor !== turn) {
      return {
        ok: false,
        status: 409,
        error: "It is not your turn.",
        game: publicGame(game, userId, now),
        you: actorColor,
        now,
      };
    }

    // Strict move legality check on a clone so `chess` stays unmutated if flag falls on boundary
    const nextChess = new Chess(chess.fen());
    const parsedMove = applyLegalMove(nextChess, uci);
    if (!parsedMove) {
      if (uci.length === 4 && isPromotionMove(chess, uci.slice(0, 2) as never, uci.slice(2, 4) as never)) {
        return { ok: false, status: 400, error: "Promotion piece (q, r, b, or n) is required." };
      }
      return { ok: false, status: 400, error: "Illegal move." };
    }

    // Server-authoritative clock settlement (increment ONLY if not flagged!)
    const tc = parseOnlineTimeControl(game.timeControl);
    const elapsedMs = Math.max(0, now - turnStartedAt);
    const clockRes = settleMoveClock(
      { w: whiteTimeMs, b: blackTimeMs },
      turn,
      elapsedMs,
      tc.valid ? tc.incMs : 0
    );

    if (clockRes.flagged) {
      const adjudication = adjudicateFlagFall(chess, turn);
      const nextPgn = rewriteStoredPgn(game, {
        result: adjudication.result,
        termination: adjudication.termination,
        drawOffer: null,
      });
      const [updated] = await db
        .update(onlineGames)
        .set({
          status: "finished",
          result: adjudication.result,
          pgn: nextPgn,
          whiteTimeMs: clockRes.next.w,
          blackTimeMs: clockRes.next.b,
          updatedAt: new Date(now),
        })
        .where(
          and(
            eq(onlineGames.id, game.id),
            eq(onlineGames.status, "active"),
            eq(onlineGames.lastMoveAt, game.lastMoveAt)
          )
        )
        .returning();
      const finishedRow = updated ?? (await db.select().from(onlineGames).where(eq(onlineGames.id, game.id)))[0] ?? game;
      return {
        ok: false,
        status: 409,
        error:
          adjudication.termination === "timeout vs insufficient material"
            ? "Time expired — game drawn due to insufficient mating material."
            : "Time expired.",
        game: publicGame(finishedRow, userId, now),
        you: actorColor,
        now,
      };
    }

    const nextSans = [...sans, parsedMove.san];
    const nextFen = nextChess.fen();
    const outcome = gameOutcome(nextChess);
    const nextStatus: "active" | "finished" = outcome.over ? "finished" : "active";
    const nextResult: GameResult = outcome.over ? outcome.result : "*";
    const nextPgn = buildStoredOnlinePgn({
      sans: nextSans,
      result: nextResult,
      termination: outcome.termination,
      drawOffer: null,
      timeControl: game.timeControl,
      whiteName,
      blackName,
      date: game.createdAt,
    });

    const [updated] = await db
      .update(onlineGames)
      .set({
        fen: nextFen,
        pgn: nextPgn,
        whiteTimeMs: clockRes.next.w,
        blackTimeMs: clockRes.next.b,
        lastMoveAt: new Date(now),
        status: nextStatus,
        result: nextResult,
        updatedAt: new Date(now),
      })
      .where(
        and(
          eq(onlineGames.id, game.id),
          eq(onlineGames.status, "active"),
          eq(onlineGames.fen, game.fen),
          eq(onlineGames.lastMoveAt, game.lastMoveAt)
        )
      )
      .returning();

    if (!updated) {
      const [latest] = await db.select().from(onlineGames).where(eq(onlineGames.id, game.id));
      if (!latest) return { ok: false, status: 404, error: "Game not found." };
      return {
        ok: false,
        status: 409,
        error: "The position changed. Please try again.",
        game: publicGame(latest, userId, now),
        you: actorColor,
        now,
      };
    }

    return {
      ok: true,
      status: 200,
      body: { game: publicGame(updated, userId, now), you: actorColor, now },
    };
  }

  return { ok: false, status: 400, error: "Invalid action." };
}
