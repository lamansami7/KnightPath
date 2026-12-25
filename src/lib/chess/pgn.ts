import { Chess } from "chess.js";
import type { ParsedMove } from "@/lib/types";
import { START_FEN } from "./game-state";
import { applyLegalMove, validateLegalFen, validatePgnResult, type GameResult } from "./rules";

export { START_FEN };

export interface Ply {
  san: string;
  uci: string;
  from: string;
  to: string;
  color: "w" | "b";
}

export interface Replay {
  fens: string[];
  moves: Ply[];
  result: GameResult;
  headers: Record<string, string>;
}

export function splitPgnGames(text: string): string[] {
  if (typeof text !== "string") return [];
  const clean = text.replace(/\r/g, "").trim();
  if (!clean) return [];
  const parts = clean.split(/\n\s*\n(?=\[)/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function parsePgnGames(text: string): Replay[] {
  const chunks = splitPgnGames(text);
  const out: Replay[] = [];
  for (const chunk of chunks) {
    const replay = replayPgn(chunk);
    if (replay) out.push(replay);
  }
  return out;
}

export function pgnHeaders(pgn: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof pgn !== "string") return out;
  for (const m of pgn.matchAll(/^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/gm)) {
    out[m[1]] = m[2];
  }
  return out;
}

/** Replay a PGN into positions. Returns null when the PGN cannot be parsed, has illegal FEN/moves, or has no moves. */
export function replayPgn(pgn: string): Replay | null {
  if (typeof pgn !== "string") return null;
  const trimmed = pgn.trim();
  if (!trimmed || trimmed.length > 200_000) return null;

  const rawHeaders = pgnHeaders(trimmed);
  if (rawHeaders.FEN !== undefined) {
    const fenCheck = validateLegalFen(rawHeaders.FEN);
    if (!fenCheck.ok) return null;
  }

  try {
    const chess = new Chess();
    chess.loadPgn(trimmed, { strict: false });
    const history = chess.history({ verbose: true });
    if (!history.length) return null;
    const headers = { ...chess.getHeaders(), ...rawHeaders };
    const result = validatePgnResult(rawHeaders.Result ?? chess.getHeaders().Result, chess);
    return {
      fens: [history[0].before, ...history.map((m) => m.after)],
      moves: history.map((m) => ({
        san: m.san,
        uci: m.from + m.to + (m.promotion ?? ""),
        from: m.from,
        to: m.to,
        color: m.color,
      })),
      result,
      headers,
    };
  } catch {
    return null;
  }
}

/** Convert a UCI line to SAN, stopping at the first illegal move. Safe on invalid FEN. */
export function lineToSan(fen: string, ucis: string[], max = 8): string[] {
  if (!Array.isArray(ucis) || ucis.length === 0) return [];
  const check = validateLegalFen(fen);
  if (!check.ok) return [];

  const chess = check.chess;
  const out: string[] = [];
  const limit = Math.max(0, Math.min(100, Math.floor(max)));
  for (const u of ucis.slice(0, limit)) {
    const move = applyLegalMove(chess, u);
    if (!move) break;
    out.push(move.san);
  }
  return out;
}

export function openingFromUrl(url: string | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const slug = url.split("/openings/")[1];
  if (!slug) return null;
  return slug.replace(/-\d.*$/, "").replace(/-/g, " ").trim() || null;
}

export function classifyTimeControl(tc: string | null | undefined): string | null {
  if (!tc || typeof tc !== "string" || tc === "-") return null;
  const trimmed = tc.trim();
  if (/^\d+\/\d+$/.test(trimmed)) return "daily";
  const [baseRaw, incRaw = 0] = trimmed.split("+").map((x) => Number(x) || 0);
  if (!Number.isFinite(baseRaw) || !Number.isFinite(incRaw)) return null;
  const total = baseRaw + incRaw * 40;
  if (!total) return null;
  return total < 180 ? "bullet" : total < 600 ? "blitz" : "rapid";
}

/**
 * Safely extracts SAN moves from either legacy space-separated SAN strings or full PGNs.
 * Never throws on malformed input.
 */
export function parseSanList(pgn: string | null | undefined): string[] {
  if (!pgn || typeof pgn !== "string" || !pgn.trim()) return [];
  const trimmed = pgn.trim();
  if (!trimmed.includes("[") && !/\d+\./.test(trimmed)) {
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    const chess = new Chess();
    const out: string[] = [];
    for (const tok of tokens) {
      try {
        out.push(chess.move(tok).san);
      } catch {
        break;
      }
    }
    return out;
  }
  const replay = replayPgn(trimmed);
  return replay ? replay.moves.map((m) => m.san) : [];
}

export type { ParsedMove };
