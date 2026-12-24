import { replayPgn } from "@/lib/chess/pgn";
import { BAD, isReview } from "@/lib/chess/review";
import type { Eval } from "@/lib/chess/engine";
import { opponentOf, type GameRow } from "@/lib/types";

export interface DrillItem {
  key: string;
  gameId: string;
  fen: string;
  bestUci: string;
  bestSan: string;
  bestLine: string[];
  played: string;
  note: string;
  chanceBefore: Eval;
  color: "w" | "b";
  opponent: string;
}

/** Every serious mistake by the player becomes an exercise from the real position. */
export function drillsFromGames(games: GameRow[]): DrillItem[] {
  const items: DrillItem[] = [];
  for (const g of games) {
    if (!g.userColor || !isReview(g.analysis)) continue;
    const replay = replayPgn(g.pgn);
    if (!replay) continue;
    for (const m of g.analysis.moves) {
      if (m.color !== g.userColor || !BAD.includes(m.cls) || m.cls === "inaccuracy" || !m.bestUci) continue;
      items.push({ key: `${g.id}:${m.ply}`, gameId: g.id, fen: replay.fens[m.ply - 1], bestUci: m.bestUci, bestSan: m.bestSan ?? "", bestLine: m.bestLine, played: m.san, note: m.text, chanceBefore: m.before, color: m.color, opponent: opponentOf(g) });
    }
  }
  return items;
}
