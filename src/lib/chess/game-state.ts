import { Chess } from "chess.js";
import type { GameSource } from "@/lib/types";
import { isValidResult, normalizeResult, validateLegalFen, type GameResult } from "./rules";
import { parseMinuteTimeControl, parseTimeControl, type ClockPair } from "./clock";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export type ReplayedSans = {
  chess: Chess;
  sans: string[];
  fens: string[];
  ucis: string[];
};

/**
 * Safely replays a SAN move list from `startFen`.
 * Returns null if `startFen` is illegal or any SAN is illegal/malformed.
 */
export function replaySans(sans: unknown, startFen = START_FEN): ReplayedSans | null {
  if (!Array.isArray(sans) || sans.length > 2000) return null;
  const check = validateLegalFen(startFen);
  if (!check.ok) return null;

  const chess = check.chess;
  const validSans: string[] = [];
  const fens: string[] = [chess.fen()];
  const ucis: string[] = [];

  for (const san of sans) {
    if (typeof san !== "string" || !san.trim() || san.length > 20) return null;
    try {
      const move = chess.move(san.trim());
      validSans.push(move.san);
      ucis.push(`${move.from}${move.to}${move.promotion ?? ""}`);
      fens.push(chess.fen());
    } catch {
      return null;
    }
  }

  return { chess, sans: validSans, fens, ucis };
}

/**
 * Computes the ply length to truncate to when the player undoes their last turn
 * (works for both White and Black, whether the bot has replied yet or not).
 */
export function undoTargetLength(sansLength: number, turn: "w" | "b", playerColor: "w" | "b"): number {
  if (sansLength <= 0) return 0;
  const target = playerColor === "w"
    ? (turn === "b" ? sansLength - 1 : sansLength - 2)
    : (turn === "w" ? sansLength - 1 : sansLength - 2);
  const minAllowed = playerColor === "w" ? 0 : 1;
  if (target < minAllowed || target >= sansLength) return sansLength;
  return target;
}

export function canUndoBotTurn(sansLength: number, turn: "w" | "b", playerColor: "w" | "b"): boolean {
  const target = undoTargetLength(sansLength, turn, playerColor);
  return target < sansLength;
}

export function canHumanMoveNow(sansLength: number, turn: "w" | "b", playerColor: "w" | "b"): boolean {
  if (turn !== playerColor) return false;
  if (playerColor === "b" && sansLength < 1) return false;
  return true;
}

export type SavedBotGame = {
  version: 1;
  name: string;
  elo: number;
  me: "w" | "b";
  time: string;
  sans: string[];
  clocks: ClockPair;
  takebacks: boolean;
  hints: boolean;
  savedAt: number;
};

export function serializeBotSave(game: SavedBotGame): string {
  return JSON.stringify(game);
}

export function parseBotSave(raw: unknown, now = Date.now()): SavedBotGame | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (!data || typeof data !== "object") return null;
    if (typeof data.name !== "string" || !data.name.trim()) return null;
    if (typeof data.elo !== "number" || !Number.isFinite(data.elo)) return null;
    const me = data.me;
    if (me !== "w" && me !== "b") return null;

    const time = data.time;
    if (typeof time !== "string") return null;
    const isUntimed = time === "0";
    const parsedTc = isUntimed ? null : (parseMinuteTimeControl(time).valid ? parseMinuteTimeControl(time) : parseTimeControl(time));
    if (!isUntimed && !parsedTc?.valid) return null;

    const replayed = replaySans(data.sans);
    if (!replayed || replayed.chess.isGameOver()) return null;
    if (me === "b" && replayed.sans.length === 0) return null;

    const clocksRaw = data.clocks as Record<string, unknown> | undefined;
    if (!clocksRaw || typeof clocksRaw !== "object") return null;
    if (typeof clocksRaw.w !== "number" || typeof clocksRaw.b !== "number") return null;
    if (!Number.isFinite(clocksRaw.w) || !Number.isFinite(clocksRaw.b)) return null;

    const savedAt = typeof data.savedAt === "number" && Number.isFinite(data.savedAt) ? data.savedAt : now;
    let w = Math.max(0, clocksRaw.w);
    let b = Math.max(0, clocksRaw.b);
    if (!isUntimed && parsedTc?.valid) {
      const turn = replayed.chess.turn();
      const elapsedWhileAway = Math.max(0, now - savedAt);
      if (elapsedWhileAway > 0) {
        if (turn === "w") w = Math.max(0, w - elapsedWhileAway);
        else b = Math.max(0, b - elapsedWhileAway);
      }
      if (w <= 0 || b <= 0) return null;
    }

    return {
      version: 1,
      name: data.name.trim().slice(0, 64),
      elo: Math.max(100, Math.min(3500, Math.round(data.elo))),
      me,
      time: time.trim(),
      sans: replayed.sans,
      clocks: { w, b },
      takebacks: typeof data.takebacks === "boolean" ? data.takebacks : true,
      hints: typeof data.hints === "boolean" ? data.hints : true,
      savedAt,
    };
  } catch {
    return null;
  }
}

function escapePgnHeader(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function buildGamePgn(opts: {
  sans: string[];
  startFen?: string;
  white: string;
  black: string;
  whiteElo?: number | null;
  blackElo?: number | null;
  result?: GameResult | string;
  termination?: string | null;
  timeControl?: string | null;
  event?: string;
  site?: string;
  round?: string;
  date?: Date;
}): string {
  const startFen = opts.startFen ?? START_FEN;
  const result = normalizeResult(opts.result);
  const date = opts.date ?? new Date();
  const dateStr = `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, "0")}.${String(date.getUTCDate()).padStart(2, "0")}`;

  const lines: string[] = [
    `[Event "${escapePgnHeader(opts.event ?? "KnightPath game")}"]`,
    `[Site "${escapePgnHeader(opts.site ?? "KnightPath")}"]`,
    `[Date "${dateStr}"]`,
    `[Round "${escapePgnHeader(opts.round ?? "-")}"]`,
    `[White "${escapePgnHeader(opts.white)}"]`,
    `[Black "${escapePgnHeader(opts.black)}"]`,
    `[Result "${result}"]`,
  ];

  if (typeof opts.whiteElo === "number" && Number.isInteger(opts.whiteElo) && opts.whiteElo > 0) {
    lines.push(`[WhiteElo "${opts.whiteElo}"]`);
  }
  if (typeof opts.blackElo === "number" && Number.isInteger(opts.blackElo) && opts.blackElo > 0) {
    lines.push(`[BlackElo "${opts.blackElo}"]`);
  }
  if (opts.timeControl && opts.timeControl.trim()) {
    lines.push(`[TimeControl "${escapePgnHeader(opts.timeControl.trim())}"]`);
  }
  if (opts.termination && opts.termination.trim()) {
    lines.push(`[Termination "${escapePgnHeader(opts.termination.trim())}"]`);
  }
  if (startFen !== START_FEN) {
    lines.push('[SetUp "1"]');
    lines.push(`[FEN "${escapePgnHeader(startFen)}"]`);
  }

  const chess = startFen === START_FEN ? new Chess() : new Chess(startFen);
  const startFullmove = Number(startFen.split(/\s+/)[5] ?? "1") || 1;
  const startTurn = startFen.split(/\s+/)[1] === "b" ? "b" : "w";

  let moveNum = startFullmove;
  const tokens: string[] = [];
  if (startTurn === "b" && opts.sans.length > 0) tokens.push(`${moveNum}...`);

  for (let i = 0; i < opts.sans.length; i++) {
    const san = opts.sans[i];
    const turn = chess.turn();
    if (turn === "w") tokens.push(`${moveNum}. ${san}`);
    else {
      if (i === 0) tokens.push(`${moveNum}... ${san}`);
      else tokens.push(san);
      moveNum++;
    }
    try {
      chess.move(san);
    } catch {
      break;
    }
  }

  tokens.push(result);
  return `${lines.join("\n")}\n\n${tokens.join(" ")}\n`;
}

const VALID_SOURCES = new Set<GameSource>([
  "chesscom",
  "lichess",
  "computer",
  "online",
  "pgn",
  "guest",
  "manual",
  "file",
  "local",
]);
const VALID_GRADES = new Set(["best", "excellent", "good", "inaccuracy", "mistake", "blunder", "book"]);

function isFiniteEval(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const validCp = typeof o.cp === "number" && Number.isFinite(o.cp);
  const validMate = o.mate === null || (typeof o.mate === "number" && Number.isInteger(o.mate));
  return validCp && validMate;
}

/**
 * Validates a stored Review object for safe rendering/analysis (rejects malformed/corrupt objects).
 */
export function isValidReviewShape(review: unknown): boolean {
  if (!review || typeof review !== "object") return false;
  const r = review as Record<string, unknown>;
  if (r.version !== 2) return false;
  if (!Array.isArray(r.moves) || r.moves.length === 0 || r.moves.length > 2000) return false;

  for (let i = 0; i < r.moves.length; i++) {
    const m = r.moves[i] as Record<string, unknown> | undefined;
    if (!m || typeof m !== "object") return false;
    if (typeof m.ply !== "number" || !Number.isInteger(m.ply) || m.ply < 1) return false;
    if (typeof m.san !== "string" || !m.san.trim() || m.san.length > 20) return false;
    if (typeof m.color !== "string" || (m.color !== "w" && m.color !== "b")) return false;
    if (typeof m.cls !== "string" || !VALID_GRADES.has(m.cls)) return false;
    if (m.before !== undefined && !isFiniteEval(m.before)) return false;
    if (m.after !== undefined && !isFiniteEval(m.after)) return false;
    if (m.tags !== undefined && (!Array.isArray(m.tags) || m.tags.some((t) => typeof t !== "string"))) return false;
  }
  return true;
}

/**
 * Strictly validates a Review payload (used by server PATCH validation).
 */
export function validateReviewPayload(review: unknown, expectedPlyCount?: number): boolean {
  if (!isValidReviewShape(review)) return false;
  const r = review as Record<string, unknown>;
  if (typeof expectedPlyCount === "number" && (r.moves as unknown[]).length !== expectedPlyCount) return false;
  if (typeof r.depth !== "number" || !Number.isInteger(r.depth) || r.depth < 1 || r.depth > 40) return false;
  if (typeof r.accuracyWhite !== "number" || !Number.isFinite(r.accuracyWhite) || r.accuracyWhite < 0 || r.accuracyWhite > 100) return false;
  if (typeof r.accuracyBlack !== "number" || !Number.isFinite(r.accuracyBlack) || r.accuracyBlack < 0 || r.accuracyBlack > 100) return false;

  const moves = r.moves as Record<string, unknown>[];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m.ply !== i + 1) return false;
    if (!isFiniteEval(m.before) || !isFiniteEval(m.after)) return false;
    if (typeof m.loss !== "number" || !Number.isFinite(m.loss) || m.loss < 0) return false;
    if (!Array.isArray(m.tags) || m.tags.some((t) => typeof t !== "string")) return false;
  }

  return true;
}

export function isGameSource(value: unknown): value is GameSource {
  return typeof value === "string" && VALID_SOURCES.has(value as GameSource);
}

export { isValidResult };
