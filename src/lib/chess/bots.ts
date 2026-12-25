import { Chess, type Color, type Move } from "chess.js";
import { getEngine, type Line } from "./engine";
import { applyLegalMove, formatUciMove, isLegalUciMove, validateLegalFen } from "./rules";

export type Style = "balanced" | "attacker" | "defender" | "trader" | "pawns" | "knights" | "queen";

export const STYLE_LABEL: Record<Style, string> = {
  balanced: "All-rounder",
  attacker: "Loves to attack",
  defender: "Solid defender",
  trader: "Trades pieces",
  pawns: "Pawn pusher",
  knights: "Knight lover",
  queen: "Queen adventurer",
};

export interface Bot {
  name: string;
  elo: number;
  image: string | null;
  line: string;
  style?: Style;
}

const bot = (name: string, elo: number, line: string, style: Style = "balanced"): Bot => ({
  name,
  elo,
  image: `/bots/${name.toLowerCase()}.jpg`,
  line,
  style,
});

export const BOT_GROUPS: { title: string; bots: Bot[] }[] = [
  {
    title: "Beginner",
    bots: [
      bot("Pip", 250, "I just learned how the horse moves!", "knights"),
      bot("Bea", 500, "Please don't take my queen.", "queen"),
      bot("Otto", 800, "I've been practising. A bit."),
    ],
  },
  {
    title: "Intermediate",
    bots: [
      bot("Mira", 1100, "Every game is a new painting.", "attacker"),
      bot("Dev", 1400, "I calculate two moves ahead. Sometimes three.", "trader"),
      bot("Rosa", 1700, "Show me your opening preparation."),
    ],
  },
  {
    title: "Advanced",
    bots: [
      bot("Viktor", 2000, "Small mistakes are enough for me.", "defender"),
      bot("Ingrid", 2400, "Precision wins."),
      bot("Maximum", 3200, "Full-strength Stockfish. Good luck!"),
    ],
  },
  {
    title: "Athletes",
    bots: [
      bot("Finn", 400, "Surf's up! Pawns first.", "pawns"),
      bot("Nia", 650, "Fast out of the blocks!", "attacker"),
      bot("Yuki", 900, "Grace under pressure.", "defender"),
      bot("Theo", 1000, "Nothing gets past my goal.", "defender"),
      bot("Elena", 1200, "Your serve.", "attacker"),
      bot("Kai", 1350, "I never tire of long endgames.", "trader"),
      bot("Ruby", 1500, "Guard up!", "attacker"),
      bot("Bruno", 1650, "Slow and steady up the hill.", "pawns"),
      bot("Marcus", 1900, "Full-court press.", "attacker"),
    ],
  },
  {
    title: "Musicians",
    bots: [
      bot("Abe", 550, "Let me tune up first.", "pawns"),
      bot("Axel", 750, "Loud and fast!", "attacker"),
      bot("Zara", 950, "Drop the beat, then the queen.", "queen"),
      bot("Jay", 1150, "I see the whole rhythm of the board.", "knights"),
      bot("Luna", 1300, "This one's in a minor key."),
      bot("Miles", 1550, "I improvise.", "queen"),
      bot("Clara", 1800, "Every note in its place.", "defender"),
      bot("Aria", 2100, "Time for the grand finale.", "attacker"),
      bot("Felix", 2300, "Played exactly as written.", "trader"),
    ],
  },
];

const ALL = BOT_GROUPS.flatMap((g) => g.bots);

/** Opponents set around the player's own rating. */
export function adaptiveBots(rating: number): Bot[] {
  const safeRating = Number.isFinite(rating) ? rating : 800;
  const at = (offset: number) => Math.round(Math.min(3200, Math.max(250, safeRating + offset)) / 50) * 50;
  const make = (name: string, offset: number, face: string, line: string): Bot => ({
    name,
    elo: at(offset),
    image: `/bots/${face}.jpg`,
    line,
    style: "balanced",
  });
  return [
    make("Warm-up", -250, "bea", "Let's get those pieces moving."),
    make("Sparring", -100, "theo", "A friendly round."),
    make("Mirror", 0, "dev", "I'm playing at your level."),
    make("Challenge", 150, "rosa", "Beat me and you've improved."),
    make("Summit", 300, "viktor", "Give it everything."),
  ];
}

/** The engine has 25 levels, spread the same way as the slider marks. */
const MARKS: [number, number][] = [
  [1, 250],
  [6, 1000],
  [12, 1600],
  [16, 2000],
  [20, 2400],
  [25, 3200],
];

export function levelElo(level: number): number {
  const clamped = Number.isFinite(level) ? Math.max(1, Math.min(25, Math.round(level))) : 1;
  const i = MARKS.findIndex(([l]) => clamped <= l);
  const idx = i <= 0 ? 1 : i;
  const [l0, e0] = MARKS[idx - 1];
  const [l1, e1] = MARKS[idx];
  return Math.round((e0 + ((clamped - l0) / (l1 - l0)) * (e1 - e0)) / 50) * 50;
}

export function eloLevel(elo: number): number {
  const safe = Number.isFinite(elo) ? elo : 1000;
  let best = 1;
  for (let l = 1; l <= 25; l++) {
    if (Math.abs(levelElo(l) - safe) < Math.abs(levelElo(best) - safe)) best = l;
  }
  return best;
}

export function engineBot(level: number): Bot {
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.min(25, Math.round(level))) : 1;
  return {
    name: safeLevel === 25 ? "Maximum" : `Engine ${safeLevel}`,
    elo: levelElo(safeLevel),
    image: null,
    line: safeLevel === 25 ? "Full-strength Stockfish. Good luck!" : "Stockfish, set to your chosen strength.",
    style: "balanced",
  };
}

export function findBot(name: string, elo: number): Bot {
  return ALL.find((b) => b.name === name && b.elo === elo) ?? engineBot(eloLevel(elo));
}

function suits(fen: string, uci: string, style: Style): boolean {
  try {
    const chess = new Chess(fen);
    const m = applyLegalMove(chess, uci);
    if (!m) return false;
    const forward = (Number(m.to[1]) - Number(m.from[1])) * (m.color === "w" ? 1 : -1);
    if (style === "attacker") {
      return chess.isCheck() || (forward > 0 && m.piece !== "p" && (m.color === "w" ? Number(m.to[1]) >= 4 : Number(m.to[1]) <= 5));
    }
    if (style === "defender") return m.flags.includes("k") || m.flags.includes("q") || forward < 0;
    if (style === "trader") return !!m.captured;
    if (style === "pawns") return m.piece === "p";
    if (style === "knights") return m.piece === "n";
    if (style === "queen") return m.piece === "q";
    return false;
  } catch {
    return false;
  }
}

/** Converts a Stockfish Line's side-to-move score into a single comparable centipawn value (mate-aware). */
export function lineScoreForSide(l: Pick<Line, "cp" | "mate">): number {
  if (l.mate != null) {
    if (l.mate === 0) return -10000;
    return l.mate > 0 ? 10000 - l.mate * 10 : -10000 + Math.abs(l.mate) * 10;
  }
  return l.cp ?? 0;
}

/**
 * Legal fallback move when Stockfish fails to boot, crashes, or returns an invalid UCI move.
 * Prefers immediate checkmate and avoids accidental stalemate when other legal moves exist.
 */
export function pickFallbackMove(fen: string, style: Style = "balanced", rng: () => number = Math.random): string | null {
  const check = validateLegalFen(fen);
  if (!check.ok || check.chess.isGameOver()) return null;

  const legal = check.chess.moves({ verbose: true });
  if (legal.length === 0) return null;

  const mate = legal.find((m) => m.san.endsWith("#"));
  if (mate) return formatUciMove(mate);

  const nonStalemate = legal.filter((m) => {
    try {
      const clone = new Chess(fen);
      clone.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
      return !clone.isStalemate();
    } catch {
      return false;
    }
  });
  const pool = nonStalemate.length > 0 ? nonStalemate : legal;

  const scored = pool.map((m: Move) => {
    let score = 0;
    if (m.captured) {
      const val: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
      score += (val[m.captured] ?? 1) * (style === "trader" || style === "attacker" ? 2 : 1);
    }
    if (m.san.includes("+")) score += 3;
    if (m.promotion === "q") score += 8;
    if (m.san.startsWith("O-O")) score += 2;
    if (style === "knights" && m.piece === "n") score += 1.5;
    if (style === "pawns" && m.piece === "p") score += 1;
    if (style === "queen" && m.piece === "q") score += 1;
    const f = m.to.charCodeAt(0) - 97;
    const r = Number(m.to[1]) - 1;
    score += (7 - (Math.abs(f - 3.5) + Math.abs(r - 3.5))) * 0.5;
    score += rng() * 1.5;
    return { uci: formatUciMove(m), score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.uci ?? null;
}

export type BotMoveOptions = {
  signal?: AbortSignal;
  engine?: string;
  rng?: () => number;
  /** Optional engine move provider for testing or custom workers. */
  engineMove?: (fen: string, opts: { depth: number; movetime: number; elo?: number; multipv?: number; signal?: AbortSignal }) => Promise<string | null>;
};

/**
 * Choose a strictly legal UCI move at roughly the requested strength, leaning towards the bot's style.
 * Returns null if aborted, position is invalid, or game is already over.
 * Falls back to a legal move if Stockfish fails to start or returns an illegal move.
 */
export async function botMove(
  fen: string,
  elo: number,
  style: Style = "balanced",
  opts: BotMoveOptions = {}
): Promise<string | null> {
  if (opts.signal?.aborted) return null;

  const check = validateLegalFen(fen);
  if (!check.ok || check.chess.isGameOver()) return null;

  const chess = check.chess;
  const rng = opts.rng ?? Math.random;
  const safeElo = Number.isFinite(elo) ? Math.max(100, Math.min(3200, Math.round(elo))) : 1000;

  const engineName = opts.engine ?? "play";
  const engine = getEngine(engineName);
  const styled = style !== "balanced";
  const full = safeElo >= 3190;

  try {
    if (safeElo >= 1320) {
      if (opts.engineMove) {
        const uci = await opts.engineMove(
          fen,
          full
            ? { depth: 18, movetime: 1200, signal: opts.signal }
            : { depth: 18, movetime: 500, elo: safeElo, signal: opts.signal }
        );
        if (opts.signal?.aborted) return null;
        if (uci && isLegalUciMove(fen, uci)) return uci.toLowerCase();
        return pickFallbackMove(fen, style, rng);
      }
      if (styled && !full && rng() < 0.6) {
        const res = await engine.search(fen, { depth: 9, movetime: 450, multipv: 4, signal: opts.signal });
        if (opts.signal?.aborted || res.cancelled) return null;
        if (res.lines.length > 0) {
          const top = lineScoreForSide(res.lines[0]);
          const allowed = Math.max(15, (2600 - safeElo) / 15);
          const liked = res.lines.find((l) => l.pv[0] && top - lineScoreForSide(l) <= allowed && suits(fen, l.pv[0], style));
          if (liked && isLegalUciMove(fen, liked.pv[0])) return liked.pv[0].toLowerCase();
        }
      }
      const res = await engine.search(
        fen,
        full
          ? { depth: 18, movetime: 1200, signal: opts.signal }
          : { depth: 18, movetime: 500, elo: safeElo, signal: opts.signal }
      );
      if (opts.signal?.aborted || res.cancelled) return null;
      if (res.bestMove && isLegalUciMove(fen, res.bestMove)) return res.bestMove.toLowerCase();
    }

    // Below Stockfish's minimum rating: shallow search plus deliberate mistakes (all strictly legal)
    const legalMoves = chess.moves({ verbose: true });
    if (legalMoves.length === 0) return null;
    const mate = legalMoves.find((m) => m.san.endsWith("#"));
    if (mate) return formatUciMove(mate);

    const legalUcis = legalMoves.map(formatUciMove);
    const random = () => legalUcis[Math.floor(rng() * legalUcis.length)] ?? null;

    if (safeElo < 1320 && rng() < Math.max(0, (1100 - safeElo) / 1300)) {
      return random();
    }

    const res = await engine.search(fen, {
      depth: safeElo < 700 ? 2 : 5,
      movetime: safeElo < 700 ? 200 : 400,
      multipv: 6,
      signal: opts.signal,
    });
    if (opts.signal?.aborted || res.cancelled) return null;

    const spread = Math.max(40, (1400 - safeElo) / 3);
    const best = res.lines[0] ? lineScoreForSide(res.lines[0]) : 0;
    const weighted = res.lines
      .filter((l) => l.pv[0] && isLegalUciMove(fen, l.pv[0]))
      .map((l) => ({
        uci: l.pv[0].toLowerCase(),
        w: Math.exp(-(best - lineScoreForSide(l)) / spread) * (styled && suits(fen, l.pv[0], style) ? 3 : 1),
      }));

    if (weighted.length > 0) {
      const totalW = weighted.reduce((a, b) => a + b.w, 0);
      let pick = rng() * totalW;
      for (const option of weighted) {
        if ((pick -= option.w) <= 0) return option.uci;
      }
    }

    if (res.bestMove && isLegalUciMove(fen, res.bestMove)) return res.bestMove.toLowerCase();
    return random() ?? pickFallbackMove(fen, style, rng);
  } catch {
    if (opts.signal?.aborted) return null;
    // Graceful recovery when Stockfish fails to boot or crashes
    return pickFallbackMove(fen, style, rng);
  }
}

/** Decides whether a computer opponent accepts a draw offer. */
export function shouldBotAcceptDraw(fen: string, botElo: number, whiteEvalCp?: number): boolean {
  const check = validateLegalFen(fen);
  if (!check.ok) return true;
  const chess = check.chess;
  if (chess.isDraw()) return true;
  const botColor: Color = chess.turn();
  const pieceCount = chess.board().flat().filter(Boolean).length;
  if (typeof whiteEvalCp === "number" && Number.isFinite(whiteEvalCp)) {
    const botCp = botColor === "w" ? whiteEvalCp : -whiteEvalCp;
    const threshold = botElo >= 1800 ? 120 : botElo >= 1200 ? 60 : 30;
    return botCp <= threshold;
  }
  return pieceCount <= 12 && botElo < 1500;
}
