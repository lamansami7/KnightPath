import { Chess } from "chess.js";

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export function splitPgnGames(text: string): string[] {
  const clean = text.replace(/\r/g, "").trim();
  if (!clean) return [];
  const parts = clean.split(/\n\s*\n(?=\[)/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function pgnHeaders(pgn: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/gm)) out[m[1]] = m[2];
  return out;
}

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
}

/** Replay a PGN into positions. Returns null when the PGN cannot be parsed. */
export function replayPgn(pgn: string): Replay | null {
  try {
    const chess = new Chess();
    chess.loadPgn(pgn, { strict: false });
    const history = chess.history({ verbose: true });
    if (!history.length) return null;
    return {
      fens: [history[0].before, ...history.map((m) => m.after)],
      moves: history.map((m) => ({ san: m.san, uci: m.from + m.to + (m.promotion ?? ""), from: m.from, to: m.to, color: m.color })),
    };
  } catch {
    return null;
  }
}

/** Convert a UCI line to SAN, stopping at the first illegal move. */
export function lineToSan(fen: string, ucis: string[], max = 8): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const u of ucis.slice(0, max)) {
    try {
      out.push(chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

export function openingFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  const slug = url.split("/openings/")[1];
  if (!slug) return null;
  return slug.replace(/-\d.*$/, "").replace(/-/g, " ").trim() || null;
}

export function classifyTimeControl(tc: string | null | undefined): string | null {
  if (!tc || tc === "-") return null;
  if (tc.includes("/")) return "daily";
  const [base, inc = 0] = tc.split("+").map((x) => Number(x) || 0);
  const total = base + inc * 40;
  if (!total) return null;
  return total < 180 ? "bullet" : total < 600 ? "blitz" : "rapid";
}
