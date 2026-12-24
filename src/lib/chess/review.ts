import { Chess, type Square } from "chess.js";
import { analyzePosition, disposeEngine, EngineError, reviewWorkers, winChance, type Analysis, type Eval } from "./engine";
import { lineToSan, replayPgn } from "./pgn";
import { bookPlies } from "./openings";
import { NAME, VALUE, bestCapture, createsPin, exchangeGain, forkTargets, passTurn } from "./tactics";

export const CLASSES = {
  brilliant: { label: "Brilliant", symbol: "!!", color: "#1baca6" },
  great: { label: "Great", symbol: "!", color: "#5c8bb0" },
  best: { label: "Best", symbol: "★", color: "#81b64c" },
  excellent: { label: "Excellent", symbol: "👍", color: "#81b64c" },
  good: { label: "Good", symbol: "✓", color: "#95b776" },
  book: { label: "Book", symbol: "📖", color: "#a88865" },
  forced: { label: "Forced", symbol: "→", color: "#8b8987" },
  inaccuracy: { label: "Inaccuracy", symbol: "?!", color: "#f7c631" },
  mistake: { label: "Mistake", symbol: "?", color: "#ffa459" },
  miss: { label: "Miss", symbol: "✕", color: "#ff7769" },
  blunder: { label: "Blunder", symbol: "??", color: "#fa412d" },
} as const;

export type Classification = keyof typeof CLASSES;
export const BAD: Classification[] = ["inaccuracy", "mistake", "miss", "blunder"];

export type Tag = "hanging" | "allowedMate" | "missedMate" | "missedCapture" | "missedFork" | "missedPin" | "threat";

export interface ReviewMove {
  ply: number;
  san: string;
  uci: string;
  color: "w" | "b";
  cls: Classification;
  before: Eval;
  after: Eval;
  loss: number; // winning chances lost, percentage points
  bestSan: string | null;
  bestUci: string | null;
  bestLine: string[];
  replyLine: string[];
  replyUci: string | null;
  text: string;
  tip: string;
  tags: Tag[];
}

export interface Review {
  version: 2;
  moves: ReviewMove[];
  accuracyWhite: number;
  accuracyBlack: number;
  depth: number;
}

export function isReview(x: unknown, expectedMoves?: number): x is Review {
  if (!x || typeof x !== "object") return false;
  const r = x as Partial<Review>;
  if (r.version !== 2 || !Array.isArray(r.moves) || r.moves.length === 0) return false;
  if (expectedMoves !== undefined && r.moves.length !== expectedMoves) return false;
  if (r.accuracyWhite !== undefined && !Number.isFinite(r.accuracyWhite)) return false;
  if (r.accuracyBlack !== undefined && !Number.isFinite(r.accuracyBlack)) return false;
  return true;
}

export function countClasses(review: Review, color: "w" | "b"): Record<Classification, number> {
  const out = Object.fromEntries(Object.keys(CLASSES).map((k) => [k, 0])) as Record<Classification, number>;
  for (const m of review.moves) if (m.color === color) out[m.cls]++;
  return out;
}

function accuracy(losses: number[]): number {
  if (!losses.length) return 100;
  const each = losses.map((l) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * l) - 3.1669)));
  const mean = each.reduce((a, b) => a + b, 0) / each.length;
  const harmonic = each.length / each.reduce((a, b) => a + 1 / Math.max(b, 5), 0);
  return Math.round((mean + harmonic) / 2);
}

/** Material (in pawns) the other side gains over a line. */
function materialLost(fen: string, line: string[], color: "w" | "b"): number {
  const chess = new Chess(fen);
  const balance = () => chess.board().flat().reduce((sum, p) => (p && p.type !== "k" ? sum + (p.color === color ? VALUE[p.type] : -VALUE[p.type]) : sum), 0);
  const before = balance();
  // Stop after a reply from the mover so half-finished exchanges are not counted.
  for (const san of line.slice(0, line.length - (line.length % 2))) chess.move(san);
  return before - balance();
}

function describe(chess: Chess): string {
  const targets = forkTargets(chess, chess.history({ verbose: true }).at(-1)!.to, chess.history({ verbose: true }).at(-1)!.color);
  return targets.length >= 2 ? `forks the ${NAME[targets[0]]} and ${NAME[targets[1]]}` : "";
}

/** What a sound move actually achieves, in plain words. */
function purpose(fen: string, after: Chess, ply: number): string {
  const move = after.history({ verbose: true }).at(-1)!;
  if (move.flags.includes("k") || move.flags.includes("q")) return "It castles the king to safety and brings a rook into play.";
  if (move.promotion) return `It promotes to a ${NAME[move.promotion]}.`;
  if (move.captured) {
    const recapture = exchangeGain(after, move.to);
    if (!recapture) return `It wins a ${NAME[move.captured]}.`;
    if (VALUE[move.captured] > VALUE[move.piece]) return `It wins material: a ${NAME[move.captured]} for a ${NAME[move.piece]}.`;
    return `It trades a ${NAME[move.piece]} for a ${NAME[move.captured]}.`;
  }
  const targets = forkTargets(after, move.to, move.color);
  if (targets.length >= 2) return `It forks the ${NAME[targets[0]]} and ${NAME[targets[1]]}.`;
  const before = passTurn(fen);
  const attacked = before ? bestCapture(before) : null;
  if (attacked && attacked.square === move.from && attacked.gain >= 2 && !exchangeGain(after, move.to)) return `It moves your attacked ${NAME[move.piece]} to safety.`;
  if (after.isCheck()) return "It gives check and takes the initiative.";
  const next = passTurn(after.fen());
  const threat = next ? bestCapture(next) : null;
  if (threat && threat.gain >= 2 && !exchangeGain(after, move.to)) return `It threatens to win the ${NAME[threat.piece]} on ${threat.square}.`;
  const home = move.color === "w" ? "1" : "8";
  if ((move.piece === "n" || move.piece === "b") && move.from[1] === home && ply <= 24) return `It develops your ${NAME[move.piece]}.`;
  if (move.piece === "p" && ["d4", "e4", "d5", "e5"].includes(move.to)) return "It claims space in the centre.";
  if (move.piece === "p" && (move.to[1] === "7" || move.to[1] === "2")) return "It pushes a pawn one step from promotion.";
  return "";
}

export type Phase = "Opening" | "Middlegame" | "Endgame";

export function phaseOf(fen: string, ply: number): Phase {
  const pieces = fen.split(" ")[0].replace(/[^nbrq]/gi, "").length;
  if (pieces <= 6) return "Endgame";
  return ply <= 20 ? "Opening" : "Middlegame";
}

/** Accuracy per game phase for one player. `fens[i]` is the position before ply i+1. */
export function phaseScores(review: Review, fens: string[], color: "w" | "b"): Record<Phase, number | null> {
  const losses: Record<Phase, number[]> = { Opening: [], Middlegame: [], Endgame: [] };
  for (const m of review.moves) if (m.color === color) losses[phaseOf(fens[m.ply - 1], m.ply)].push(m.loss);
  const score = (l: number[]) => (l.length ? accuracy(l) : null);
  return { Opening: score(losses.Opening), Middlegame: score(losses.Middlegame), Endgame: score(losses.Endgame) };
}

function judge(fen: string, san: string, ply: number, pos: Analysis, next: Analysis, previous: ReviewMove | undefined, inBook: boolean): ReviewMove {
  const chess = new Chess(fen);
  const legal = chess.moves().length;
  const move = chess.move(san);
  const color = move.color;
  const sign = color === "w" ? 1 : -1;
  const mine = (e: Eval) => (color === "w" ? winChance(e) : 100 - winChance(e));
  const uci = move.from + move.to + (move.promotion ?? "");
  const winBefore = mine(pos.eval);
  const winAfter = mine(next.eval);
  const isBest = uci === pos.bestMove;
  const loss = isBest ? 0 : Math.max(0, winBefore - winAfter);
  const hadMate = pos.eval.mate != null && pos.eval.mate * sign > 0;
  const keptMate = next.eval.mate != null && next.eval.cp * sign > 0;
  const givesMate = chess.isCheckmate();
  const allowsMate = next.eval.mate != null && next.eval.mate !== 0 && next.eval.cp * sign < 0 && !(pos.eval.mate != null && pos.eval.mate * sign < 0);

  const bestLine = lineToSan(fen, pos.lines[0]?.pv ?? [], 6);
  const replyLine = lineToSan(move.after, next.lines[0]?.pv ?? [], 6);
  const bestSan = bestLine[0] ?? null;

  // A sacrifice: after the move the opponent can profitably take one of our pieces.
  let sacrificed: string | null = null;
  const threatened = bestCapture(chess);
  if (threatened && threatened.piece !== "p" && !move.promotion) {
    const taken = move.captured ? VALUE[move.captured] : 0;
    const before = passTurn(fen);
    const alreadyHanging = before && threatened.square !== move.to ? exchangeGain(before, threatened.square) > 0 : false;
    if (threatened.gain - taken >= 2 && !alreadyHanging) sacrificed = NAME[threatened.piece];
  }

  const secondWin = pos.lines[1] ? mine(pos.lines[1].eval) : null;
  const recapture = !!move.captured && !!previous?.san.includes("x") && previous.uci.slice(2, 4) === move.to;

  // Grades key off `loss`: win-chance percentage points given away vs. the
  // engine's best move (0 for the best move itself). See the in-app
  // "How moves are graded" note, which mirrors these thresholds exactly.
  let cls: Classification;
  if (legal === 1) cls = "forced";
  else if (sacrificed && loss <= 2 && winAfter >= 45 && (secondWin == null || secondWin < 97)) cls = "brilliant";
  else if (givesMate) cls = "best";
  else if (inBook && loss < 6) cls = "book";
  else if (isBest && secondWin != null && winBefore - secondWin >= 15 && !recapture && secondWin < 90) cls = "great";
  else if (isBest) cls = "best";
  else if (hadMate && !keptMate && winAfter > 50) cls = "miss";
  else if (loss < 2) cls = "excellent";
  else if (loss < 5) cls = "good";
  else if (previous && ["mistake", "blunder"].includes(previous.cls) && loss >= 10 && winAfter >= 40 && winAfter < 85) cls = "miss";
  else if (loss < 10) cls = "inaccuracy";
  else if (loss < 20) cls = "mistake";
  else cls = "blunder";

  const tags: Tag[] = [];
  const bad = BAD.includes(cls);
  let text = "";
  let tip = "";
  const bestChess = new Chess(fen);
  const bestMove = bestSan && !isBest ? bestChess.move(bestSan) : null;

  if (bad) {
    const problems: string[] = [];
    if (allowsMate) {
      tags.push("allowedMate");
      problems.push(`This allows a forced mate in ${Math.abs(next.eval.mate!)}.`);
      tip = "Before every move, check every check your opponent will have.";
    } else if (threatened && threatened.gain >= 2 && replyLine[0]?.includes("x")) {
      const before = passTurn(fen);
      const oldThreat = before ? bestCapture(before) : null;
      if (oldThreat && oldThreat.square === threatened.square) {
        tags.push("threat");
        problems.push(`Your ${NAME[threatened.piece]} on ${threatened.square} was already attacked, and this leaves it there. ${replyLine[0]} wins it.`);
        tip = "Ask what your opponent's last move threatens before choosing your own.";
      } else {
        tags.push("hanging");
        problems.push(`This leaves your ${NAME[threatened.piece]} on ${threatened.square} to be won: ${replyLine[0]}.`);
        tip = "After picking a move, look at every capture your opponent gets.";
      }
    }
    if (hadMate && !keptMate) {
      tags.push("missedMate");
      problems.push(`You had a forced mate in ${Math.abs(pos.eval.mate!)} starting with ${bestSan}.`);
      tip ||= "When the enemy king is exposed, calculate all checks first.";
    } else if (bestMove) {
      const fork = describe(bestChess);
      if (fork) {
        tags.push("missedFork");
        problems.push(`${bestSan} was available and ${fork}.`);
        tip ||= "Look for one move that attacks two things at once, especially with knights.";
      } else if (createsPin(bestChess, bestMove.to as Square)) {
        tags.push("missedPin");
        problems.push(`${bestSan} would have pinned or skewered pieces on the same line.`);
        tip ||= "Scan files and diagonals for two enemy pieces standing in a row.";
      } else if (bestMove.captured && exchangeGain(new Chess(fen), bestMove.to as Square) >= 2) {
        tags.push("missedCapture");
        problems.push(`You could have won a ${NAME[bestMove.captured]} with ${bestSan}.`);
        tip ||= "Check all your captures before making a quiet move.";
      }
    }
    if (!allowsMate && replyLine[0]) {
      const punished = new Chess(move.after);
      punished.move(replyLine[0]);
      const fork = describe(punished);
      if (fork && !problems.length) problems.push(`Your opponent has ${replyLine[0]}, which ${fork}.`);
    }
    if (!problems.length) {
      const lost = materialLost(move.after, replyLine, color);
      const reply = replyLine[0];
      if (reply && lost >= 2) problems.push(`${reply} starts a sequence that costs you material (about ${lost} points): ${replyLine.join(" ")}.`);
      else if (reply?.includes("+")) problems.push(`This allows the check ${reply}, which puts your king or pieces under serious pressure.`);
      else if (reply) problems.push(`This gives your opponent the strong reply ${reply}, taking your winning chances from about ${Math.round(winBefore)}% to ${Math.round(winAfter)}%.`);
      else problems.push("This gives away part of your advantage.");
    }
    text = `${problems.join(" ")}${bestSan && !tags.includes("missedMate") ? ` Best was ${bestSan}.` : ""}`;
    tip ||= "Compare at least two candidate moves before you play one.";
  } else if (cls === "brilliant") {
    text = `A brilliant sacrifice! You offer your ${sacrificed} and the engine agrees you still stand well.`;
  } else if (cls === "great") {
    text = "A great find. This was the only strong move in the position.";
  } else if (cls === "book") {
    text = `A known opening move. ${purpose(fen, chess, ply)}`;
  } else if (cls === "forced") {
    text = "This was the only legal move.";
  } else if (givesMate) {
    text = "Checkmate!";
  } else if (cls === "best") {
    text = `This is the engine's top choice. ${purpose(fen, chess, ply)}`;
  } else {
    text = `A solid move. ${purpose(fen, chess, ply)}${bestSan ? ` ${bestSan} was slightly more precise.` : ""}`;
  }
  if (cls === "great") text = `${text} ${purpose(fen, chess, ply)}`;
  if (cls === "brilliant") tip = "";

  return { ply, san: move.san, uci, color, cls, before: pos.eval, after: next.eval, loss, bestSan, bestUci: pos.bestMove, bestLine, replyLine, replyUci: next.bestMove, text, tip, tags };
}

let runs = 0;

export async function reviewGame(
  pgn: string,
  opts: {
    depth: number;
    movetime: number;
    onProgress?: (done: number, total: number, index: number, ev: Eval, analysis: Analysis) => void;
    onStatus?: (message: string) => void;
    signal?: AbortSignal;
    /**
     * Positions already analysed by an earlier, interrupted run of this same
     * review (same PGN). They are reused as-is, so resuming after a pause,
     * a crash or a closed tab never redoes finished work — and a review is
     * only ever reported complete when every position really was analysed.
     */
    resume?: (Analysis | undefined)[];
  },
): Promise<Review> {
  if (opts.signal?.aborted) throw new Error("cancelled");
  const replay = replayPgn(pgn);
  if (!replay) throw new Error("This game has no readable moves. Check that the PGN is a complete, valid game.");
  const total = replay.fens.length;
  const positions: (Analysis | undefined)[] = new Array(total);
  let next = 0;
  let done = 0;
  if (opts.resume) {
    for (let i = 0; i < Math.min(total, opts.resume.length); i++) {
      const saved = opts.resume[i];
      if (
        saved &&
        saved.eval &&
        Number.isFinite(saved.eval.cp) &&
        (saved.eval.mate === null || Number.isFinite(saved.eval.mate)) &&
        Array.isArray(saved.lines) &&
        Number.isFinite(saved.depth)
      ) {
        positions[i] = saved;
        done++;
      }
    }
    if (done) {
      const last = positions.findLastIndex((p) => p !== undefined);
      if (last >= 0) opts.onProgress?.(done, total, last, positions[last]!.eval, positions[last]!);
    }
  }
  // Each review gets its own engines so that cancelling one cannot disturb another.
  const run = `review-${++runs}`;
  const count = Math.min(reviewWorkers(), Math.max(1, total - done));
  const analyzeOne = async (fen: string, index: number, worker: number): Promise<Analysis> => {
    try {
      return await analyzePosition(fen, { depth: opts.depth, movetime: opts.movetime, multipv: 2, engine: `${run}:${worker}`, signal: opts.signal });
    } catch (e) {
      if (opts.signal?.aborted || (e instanceof EngineError && e.code === "cancelled")) throw new Error("cancelled");
      if (e instanceof EngineError && (e.code === "asset" || e.code === "unsupported")) throw e;
      // One bad position (a hung worker, a transient failure) must not throw
      // away the whole review: restart this worker once and try again.
      opts.onStatus?.(`Retrying position ${index + 1} of ${total} after engine hiccup…`);
      disposeEngine(`${run}:${worker}`);
      return await analyzePosition(fen, { depth: opts.depth, movetime: opts.movetime, multipv: 2, engine: `${run}:${worker}`, signal: opts.signal });
    }
  };
  const work = async (worker: number) => {
    while (next < total) {
      if (opts.signal?.aborted) throw new Error("cancelled");
      const i = next++;
      if (positions[i] !== undefined) continue;
      const result = await analyzeOne(replay.fens[i], i, worker);
      if (opts.signal?.aborted) throw new Error("cancelled");
      positions[i] = result;
      opts.onStatus?.("");
      opts.onProgress?.(++done, total, i, result.eval, result);
    }
  };
  try {
    await Promise.all(Array.from({ length: count }, (_, w) => work(w)));
  } finally {
    for (let w = 0; w < count; w++) disposeEngine(`${run}:${w}`);
  }
  if (opts.signal?.aborted) throw new Error("cancelled");
  // Strict completion gate: 100% only when every single eligible position has a real analysis.
  const missing = positions.findIndex((p) => p === undefined);
  if (missing !== -1) {
    throw new Error(`Review stopped before completing position ${missing + 1} of ${total}. Resume to finish.`);
  }
  const complete = positions as Analysis[];
  const book = bookPlies(replay.moves.map((m) => m.san));
  const moves: ReviewMove[] = [];
  replay.moves.forEach((m, i) => {
    moves.push(judge(replay.fens[i], m.san, i + 1, complete[i], complete[i + 1], moves[i - 1], i < book));
  });
  return {
    version: 2,
    moves,
    accuracyWhite: accuracy(moves.filter((m) => m.color === "w").map((m) => m.loss)),
    accuracyBlack: accuracy(moves.filter((m) => m.color === "b").map((m) => m.loss)),
    depth: opts.depth,
  };
}
