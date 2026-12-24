import { Chess, type Square, type PieceSymbol, type Color } from "chess.js";

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME: Record<PieceSymbol, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

/** Static exchange evaluation: material the side to move can win by capturing on `square`. */
export function exchangeGain(chess: Chess, square: Square): number {
  const captures = chess
    .moves({ verbose: true })
    .filter((m) => m.to === square && m.captured)
    .sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  const m = captures[0];
  if (!m) return 0;
  chess.move(m);
  const gain = VALUE[m.captured!] - exchangeGain(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

/** The most valuable material the side to move can win right now. */
export function bestCapture(chess: Chess): { square: Square; piece: PieceSymbol; gain: number } | null {
  let best: { square: Square; piece: PieceSymbol; gain: number } | null = null;
  const seen = new Set<string>();
  for (const m of chess.moves({ verbose: true })) {
    if (!m.captured || seen.has(m.to)) continue;
    seen.add(m.to);
    const gain = exchangeGain(chess, m.to);
    if (gain > 0 && (!best || gain > best.gain)) best = { square: m.to, piece: m.captured, gain };
  }
  return best;
}

/** Same position with the other side to move, or null if that is illegal (in check). */
export function passTurn(fen: string): Chess | null {
  const chess = new Chess(fen);
  if (chess.isCheck()) return null;
  const parts = fen.split(" ");
  parts[1] = parts[1] === "w" ? "b" : "w";
  parts[3] = "-";
  try {
    return new Chess(parts.join(" "));
  } catch {
    return null;
  }
}

/** Valuable enemy pieces attacked by the piece standing on `from`. */
export function forkTargets(chess: Chess, from: Square, color: Color): PieceSymbol[] {
  const me = chess.get(from);
  if (!me) return [];
  const enemy: Color = color === "w" ? "b" : "w";
  const out: PieceSymbol[] = [];
  for (const p of chess.board().flat()) {
    if (!p || p.color !== enemy || p.type === "p") continue;
    if (!chess.attackers(p.square, color).includes(from)) continue;
    if (p.type === "k" || VALUE[p.type] > VALUE[me.type] || !chess.isAttacked(p.square, enemy)) out.push(p.type);
  }
  return out;
}

/** Does the slider on `from` pin or skewer two enemy pieces on one line? */
export function createsPin(chess: Chess, from: Square): boolean {
  const me = chess.get(from);
  if (!me || !["b", "r", "q"].includes(me.type)) return false;
  const straight = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const diagonal = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const dirs = me.type === "r" ? straight : me.type === "b" ? diagonal : [...straight, ...diagonal];
  for (const [df, dr] of dirs) {
    let f = from.charCodeAt(0) - 97;
    let r = Number(from[1]) - 1;
    const hit: PieceSymbol[] = [];
    while (hit.length < 2) {
      f += df;
      r += dr;
      if (f < 0 || f > 7 || r < 0 || r > 7) break;
      const p = chess.get(`${String.fromCharCode(97 + f)}${r + 1}` as Square);
      if (!p) continue;
      if (p.color === me.color) break;
      hit.push(p.type);
    }
    if (hit.length === 2 && hit[0] !== "p" && hit[1] !== "p" && Math.max(VALUE[hit[0]], VALUE[hit[1]]) > VALUE[me.type]) return true;
  }
  return false;
}
