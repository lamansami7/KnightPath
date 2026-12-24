import { Chess } from "chess.js";
import { getEngine } from "./engine";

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

const bot = (name: string, elo: number, line: string, style: Style = "balanced"): Bot => ({ name, elo, image: `/bots/${name.toLowerCase()}.jpg`, line, style });

export const BOT_GROUPS: { title: string; bots: Bot[] }[] = [
  { title: "Beginner", bots: [bot("Pip", 250, "I just learned how the horse moves!", "knights"), bot("Bea", 500, "Please don't take my queen.", "queen"), bot("Otto", 800, "I've been practising. A bit.")] },
  { title: "Intermediate", bots: [bot("Mira", 1100, "Every game is a new painting.", "attacker"), bot("Dev", 1400, "I calculate two moves ahead. Sometimes three.", "trader"), bot("Rosa", 1700, "Show me your opening preparation.")] },
  { title: "Advanced", bots: [bot("Viktor", 2000, "Small mistakes are enough for me.", "defender"), bot("Ingrid", 2400, "Precision wins."), bot("Maximum", 3200, "Full-strength Stockfish. Good luck!")] },
  { title: "Athletes", bots: [
    bot("Finn", 400, "Surf's up! Pawns first.", "pawns"), bot("Nia", 650, "Fast out of the blocks!", "attacker"), bot("Yuki", 900, "Grace under pressure.", "defender"),
    bot("Theo", 1000, "Nothing gets past my goal.", "defender"), bot("Elena", 1200, "Your serve.", "attacker"), bot("Kai", 1350, "I never tire of long endgames.", "trader"),
    bot("Ruby", 1500, "Guard up!", "attacker"), bot("Bruno", 1650, "Slow and steady up the hill.", "pawns"), bot("Marcus", 1900, "Full-court press.", "attacker"),
  ] },
  { title: "Musicians", bots: [
    bot("Abe", 550, "Let me tune up first.", "pawns"), bot("Axel", 750, "Loud and fast!", "attacker"), bot("Zara", 950, "Drop the beat, then the queen.", "queen"),
    bot("Jay", 1150, "I see the whole rhythm of the board.", "knights"), bot("Luna", 1300, "This one's in a minor key."), bot("Miles", 1550, "I improvise.", "queen"),
    bot("Clara", 1800, "Every note in its place.", "defender"), bot("Aria", 2100, "Time for the grand finale.", "attacker"), bot("Felix", 2300, "Played exactly as written.", "trader"),
  ] },
];

const ALL = BOT_GROUPS.flatMap((g) => g.bots);

/** Opponents set around the player's own rating. */
export function adaptiveBots(rating: number): Bot[] {
  const at = (offset: number) => Math.round(Math.min(3200, Math.max(250, rating + offset)) / 50) * 50;
  const make = (name: string, offset: number, face: string, line: string): Bot => ({ name, elo: at(offset), image: `/bots/${face}.jpg`, line, style: "balanced" });
  return [
    make("Warm-up", -250, "bea", "Let's get those pieces moving."),
    make("Sparring", -100, "theo", "A friendly round."),
    make("Mirror", 0, "dev", "I'm playing at your level."),
    make("Challenge", 150, "rosa", "Beat me and you've improved."),
    make("Summit", 300, "viktor", "Give it everything."),
  ];
}

/** The engine has 25 levels, spread the same way as the slider marks. */
const MARKS: [number, number][] = [[1, 250], [6, 1000], [12, 1600], [16, 2000], [20, 2400], [25, 3200]];

export function levelElo(level: number): number {
  const i = Math.max(1, MARKS.findIndex(([l]) => level <= l));
  const [l0, e0] = MARKS[i - 1];
  const [l1, e1] = MARKS[i];
  return Math.round((e0 + ((level - l0) / (l1 - l0)) * (e1 - e0)) / 50) * 50;
}

export function eloLevel(elo: number): number {
  let best = 1;
  for (let l = 1; l <= 25; l++) if (Math.abs(levelElo(l) - elo) < Math.abs(levelElo(best) - elo)) best = l;
  return best;
}

export function engineBot(level: number): Bot {
  return { name: level === 25 ? "Maximum" : `Engine ${level}`, elo: levelElo(level), image: null, line: level === 25 ? "Full-strength Stockfish. Good luck!" : "Stockfish, set to your chosen strength.", style: "balanced" };
}

export function findBot(name: string, elo: number): Bot {
  return ALL.find((b) => b.name === name && b.elo === elo) ?? engineBot(eloLevel(elo));
}

function suits(fen: string, uci: string, style: Style): boolean {
  const chess = new Chess(fen);
  const m = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const forward = (Number(m.to[1]) - Number(m.from[1])) * (m.color === "w" ? 1 : -1);
  if (style === "attacker") return chess.isCheck() || (forward > 0 && m.piece !== "p" && (m.color === "w" ? Number(m.to[1]) >= 4 : Number(m.to[1]) <= 5));
  if (style === "defender") return m.flags.includes("k") || m.flags.includes("q") || forward < 0;
  if (style === "trader") return !!m.captured;
  if (style === "pawns") return m.piece === "p";
  if (style === "knights") return m.piece === "n";
  if (style === "queen") return m.piece === "q";
  return false;
}

/** Choose a move at roughly the requested strength, leaning towards the bot's style. Returns UCI. */
export async function botMove(fen: string, elo: number, style: Style = "balanced"): Promise<string> {
  const engine = getEngine("play");
  const styled = style !== "balanced";
  if (elo >= 1320) {
    const full = elo >= 3190;
    if (styled && !full && Math.random() < 0.6) {
      const res = await engine.search(fen, { depth: 9, multipv: 4 });
      const top = res.lines[0]?.cp ?? 0;
      const allowed = Math.max(15, (2600 - elo) / 15);
      const liked = res.lines.find((l) => top - (l.cp ?? -10000) <= allowed && suits(fen, l.pv[0], style));
      if (liked) return liked.pv[0];
    }
    const res = await engine.search(fen, full ? { depth: 18, movetime: 1200 } : { depth: 18, movetime: 500, elo });
    if (res.bestMove) return res.bestMove;
  }
  // Below Stockfish's minimum rating: shallow search plus deliberate mistakes.
  const moves = new Chess(fen).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ? "q" : ""));
  const random = () => moves[Math.floor(Math.random() * moves.length)];
  if (Math.random() < Math.max(0, (1100 - elo) / 1300)) return random();
  const res = await engine.search(fen, { depth: elo < 700 ? 2 : 5, multipv: 6 });
  const spread = Math.max(40, (1400 - elo) / 3);
  const best = res.lines[0]?.cp ?? 0;
  const weighted = res.lines.map((l) => ({ uci: l.pv[0], w: Math.exp(-(best - (l.cp ?? best)) / spread) * (styled && suits(fen, l.pv[0], style) ? 3 : 1) }));
  let pick = Math.random() * weighted.reduce((a, b) => a + b.w, 0);
  for (const option of weighted) if ((pick -= option.w) <= 0) return option.uci;
  return res.bestMove ?? random();
}
