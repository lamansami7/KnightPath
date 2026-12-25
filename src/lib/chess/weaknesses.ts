import { Chess, type Square } from "chess.js";
import { VALUE, exchangeGain } from "./tactics";
import { replayPgn } from "./pgn";
import { BAD, isReview, type ReviewMove } from "./review";
import type { GameRow } from "@/lib/types";

export interface Example {
  gameId: string;
  ply: number;
  fen: string;
  played: string;
  best: string;
  note: string;
}

export interface Weakness {
  id: string;
  name: string;
  category: "Tactics" | "Strategy" | "Opening" | "Endgame";
  description: string;
  advice: string;
  themes: string[]; // puzzle themes
  href: string;
  count: number;
  games: number;
  severity: "High" | "Medium" | "Low";
  trend: "Improving" | "Getting worse" | "Steady" | "Not enough data";
  examples: Example[];
  /** Occurrences in each reviewed game, oldest first. */
  history: number[];
}

type Def = Pick<Weakness, "name" | "category" | "description" | "advice" | "themes" | "href">;

const tactic = (name: string, description: string, advice: string, themes: string[]): Def => ({
  name, category: "Tactics", description, advice, themes, href: `/tactics?theme=${themes[0]}`,
});
const opening = (name: string, description: string, advice: string): Def => ({
  name, category: "Opening", description, advice, themes: [], href: "/lessons?lesson=opening-principles-1",
});

const strategy = (name: string, description: string, advice: string, lesson: string): Def => ({
  name, category: "Strategy", description, advice, themes: [], href: `/lessons?lesson=${lesson}`,
});

const DEFS: Record<string, Def> = {
  badExchange: strategy("Bad exchanges", "You start trades that lose material.", "Count attackers and defenders, and compare piece values, before capturing.", "exchanges-1"),
  pawnStructure: strategy("Weak pawn structures", "Pawn moves leave you with isolated or doubled pawns.", "Pawn moves are permanent. Check what each one leaves behind.", "pawns-1"),
  kingSafety: strategy("King safety", "You loosen the pawns around your own king.", "Leave the pawns in front of a castled king alone unless there is a clear reason.", "king-safety-1"),
  passivity: strategy("Passive pieces", "You retreat pieces to squares where they do little.", "Improve your worst piece instead of pulling a good one back.", "activity-1"),
  calculation: { name: "Miscalculated forcing moves", category: "Tactics", description: "Checks and captures that do not work out.", advice: "Calculate the opponent's best reply to the end before starting a forcing line.", themes: ["intermezzo", "defensiveMove"], href: "/tactics?theme=intermezzo" },
  stalemate: { name: "Stalemate mistakes", category: "Endgame", description: "You let winning games end in stalemate.", advice: "Before a quiet move, check that the enemy king or a pawn can still move.", themes: [], href: "/lessons?lesson=stalemate-1" },
  hanging: tactic("Hanging pieces", "You move pieces where they can be won.", "Before releasing a move, list every capture your opponent has.", ["hangingPiece"]),
  threat: tactic("Missing opponent threats", "A piece is already attacked and you play something else.", "After each opponent move, ask what it attacks.", ["defensiveMove", "hangingPiece"]),
  missedFork: tactic("Missed forks", "You overlook double attacks that win material.", "Look for knight jumps and queen moves that hit two targets.", ["fork"]),
  missedPin: tactic("Missed pins and skewers", "You overlook pieces lined up on a file or diagonal.", "Check every line your bishops, rooks and queen could use.", ["pin", "skewer"]),
  missedCapture: tactic("Missed free material", "You leave winning captures on the board.", "Start every turn by checking captures.", ["hangingPiece"]),
  missedMate: tactic("Missed checkmates", "You had a forced mate and played something else.", "Calculate every check when the enemy king is exposed.", ["mateIn1", "mateIn2", "mateIn3"]),
  allowedMate: tactic("King safety and mate threats", "Your moves allow forced checkmates.", "Keep an escape square and count the attackers near your king.", ["backRankMate", "defensiveMove"]),
  earlyQueen: opening("Early queen moves", "Your queen comes out early and gets chased.", "Develop knights and bishops first."),
  castling: opening("Delayed castling", "Your king is still in the centre after move 12.", "Aim to castle within the first ten moves."),
  development: opening("Slow development", "Minor pieces are still at home after move 10.", "Move each knight and bishop once before moving one twice."),
  center: opening("Giving up the centre", "You have no pawn or piece in the centre early on.", "Open with a centre pawn and support it."),
  endgame: { name: "Endgame errors", category: "Endgame", description: "Mistakes once few pieces remain.", advice: "Activate your king and push passed pawns.", themes: ["endgame", "promotion"], href: "/endgames" },
};

function openingFlags(fens: string[], moves: ReviewMove[], me: "w" | "b"): { id: string; ply: number }[] {
  const out: { id: string; ply: number }[] = [];
  const rank = me === "w" ? "1" : "8";
  const mine = moves.filter((m) => m.color === me);
  const early = mine.slice(0, 5).find((m) => m.san.startsWith("Q") && (BAD.includes(m.cls) || m.ply <= 6));
  if (early) out.push({ id: "earlyQueen", ply: early.ply });
  const twelfth = mine[11];
  if (twelfth && !mine.slice(0, 12).some((m) => m.san.startsWith("O-O"))) {
    const king = new Chess(fens[twelfth.ply]).get(`e${rank}` as "e1");
    if (king?.type === "k" && king.color === me) out.push({ id: "castling", ply: twelfth.ply });
  }
  const tenth = mine[9];
  if (tenth) {
    const board = new Chess(fens[tenth.ply]);
    const home = (["b", "c", "f", "g"] as const).filter((f) => {
      const p = board.get(`${f}${rank}` as "b1");
      return p && p.color === me && (p.type === "n" || p.type === "b");
    });
    if (home.length >= 3) out.push({ id: "development", ply: tenth.ply });
  }
  const sixth = mine[5];
  if (sixth) {
    const board = new Chess(fens[sixth.ply]);
    if (!(["d4", "e4", "d5", "e5"] as const).some((s) => board.get(s)?.color === me)) out.push({ id: "center", ply: sixth.ply });
  }
  return out;
}

/** Isolated plus doubled pawns for one side. */
export function pawnWeaknesses(fen: string, color: "w" | "b"): number {
  const files = new Array(8).fill(0);
  fen.split(" ")[0].split("/").forEach((row) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else {
        if (ch === (color === "w" ? "P" : "p")) files[f]++;
        f++;
      }
    }
  });
  return files.reduce((sum, n, f) => sum + (n > 1 ? n - 1 : 0) + (n && !files[f - 1] && !files[f + 1] ? n : 0), 0);
}

/** Positional patterns read straight from the board for one poor move. */
export function strategicFlags(before: string, after: string, m: Pick<ReviewMove, "san" | "uci" | "cls" | "color">): string[] {
  const out: string[] = [];
  const serious = ["mistake", "blunder", "miss"].includes(m.cls);
  const from = m.uci.slice(0, 2) as Square;
  const to = m.uci.slice(2, 4) as Square;
  const board = new Chess(before);
  const piece = board.get(from);
  const victim = board.get(to);
  if (!piece) return out;
  let position: Chess;
  try {
    position = new Chess(after);
  } catch {
    return out;
  }
  if (position.isStalemate()) out.push("stalemate");
  if (serious && victim && exchangeGain(position, to) > VALUE[victim.type]) out.push("badExchange");
  else if (serious && (m.san.includes("+") || victim)) out.push("calculation");
  if (BAD.includes(m.cls) && piece.type === "p") {
    if (pawnWeaknesses(after, m.color) > pawnWeaknesses(before, m.color)) out.push("pawnStructure");
    const rank = m.color === "w" ? "1" : "8";
    for (const [king, shield] of [[`g${rank}`, "fgh"], [`c${rank}`, "abc"]]) {
      const k = board.get(king as Square);
      if (k?.type === "k" && k.color === m.color && shield.includes(from[0])) out.push("kingSafety");
    }
  }
  const home = m.color === "w" ? "1" : "8";
  if (BAD.includes(m.cls) && (piece.type === "n" || piece.type === "b") && to[1] === home && from[1] !== home) out.push("passivity");
  return out;
}

/** Find patterns that repeat in at least two different games. */
export function detectWeaknesses(games: GameRow[]): Weakness[] {
  const reviewed = games
    .filter((g) => (g.userColor === "w" || g.userColor === "b") && isReview(g.analysis))
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  const found: Record<string, (Example & { order: number })[]> = {};

  reviewed.forEach((game, order) => {
    if (!isReview(game.analysis)) return;
    const replay = replayPgn(game.pgn);
    if (!replay) return;
    const me = game.userColor as "w" | "b";
    const add = (id: string, m: ReviewMove | undefined) => {
      if (!m) return;
      const fen = replay.fens[m.ply - 1];
      if (!fen) return;
      (found[id] ??= []).push({ order, gameId: game.id, ply: m.ply, fen, played: m.san, best: m.bestSan ?? "", note: m.text ?? "" });
    };
    for (const m of game.analysis.moves) {
      if (!m || m.color !== me) continue;
      const beforeFen = replay.fens[m.ply - 1];
      const afterFen = replay.fens[m.ply];
      if (!beforeFen || !afterFen) continue;
      // Check strategic flags for bad moves and stalemate on any move
      if (BAD.includes(m.cls)) {
        strategicFlags(beforeFen, afterFen, m).forEach((f) => add(f, m));
      } else {
        try {
          if (new Chess(afterFen).isStalemate()) add("stalemate", m);
        } catch {
          // ignore invalid position
        }
      }
      if (!BAD.includes(m.cls) || m.cls === "inaccuracy") continue;
      if (Array.isArray(m.tags)) m.tags.forEach((t) => add(t, m));
      const pieces = beforeFen.split(" ")[0].replace(/[^nbrqNBRQ]/g, "").length;
      if (pieces <= 4) add("endgame", m);
    }
    for (const flag of openingFlags(replay.fens, game.analysis.moves, me)) {
      add(flag.id, game.analysis.moves[flag.ply - 1]);
    }
  });

  return Object.entries(found)
    .map(([id, list]) => {
      const gamesHit = new Set(list.map((e) => e.order));
      const half = Math.floor(reviewed.length / 2);
      const older = [...gamesHit].filter((o) => o < half).length / Math.max(1, half);
      const newer = [...gamesHit].filter((o) => o >= half).length / Math.max(1, reviewed.length - half);
      const share = gamesHit.size / reviewed.length;
      return {
        id,
        ...DEFS[id],
        count: list.length,
        games: gamesHit.size,
        severity: share >= 0.5 ? "High" : share >= 0.25 ? "Medium" : "Low",
        trend: reviewed.length < 4 ? "Not enough data" : newer < older - 0.15 ? "Improving" : newer > older + 0.15 ? "Getting worse" : "Steady",
        examples: [...list].reverse().slice(0, 8),
        history: reviewed.map((_, i) => list.filter((e) => e.order === i).length),
      } as Weakness;
    })
    .filter((w) => w.games >= 2 && w.examples.length)
    .sort((a, b) => b.games - a.games || b.count - a.count);
}
