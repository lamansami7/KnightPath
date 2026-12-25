export interface GameRow {
  id: string;
  userId: string;
  source: string;
  externalId: string | null;
  pgn: string;
  startFen: string | null;
  whiteName: string | null;
  blackName: string | null;
  whiteRating: number | null;
  blackRating: number | null;
  result: string;
  termination: string | null;
  timeControl: string | null;
  eco: string | null;
  opening: string | null;
  date: string | null;
  moveCount: number | null;
  analyzed: boolean;
  analysis: unknown;
  accuracyWhite: number | null;
  accuracyBlack: number | null;
  sourceUrl: string | null;
  userColor: string | null;
  playerName: string | null;
  timeClass: string | null;
  createdAt: string;
  updatedAt: string;
}

export type GameSource = "chesscom" | "lichess" | "computer" | "online" | "pgn" | "guest" | "manual" | "file" | "local";

export interface ParsedMove {
  ply: number;
  san: string;
  uci: string;
  color: "w" | "b";
  from: string;
  to: string;
}

/** Evaluation from White's point of view. mate === 0 means checkmate (cp > 0 White won, cp < 0 Black won). */
export interface Eval {
  cp: number;
  mate: number | null;
}

export interface EngineLine {
  eval: Eval;
  pv: string[];
}

export function resultLabel(game: GameRow): string {
  if (game.result === "1-0") return "White wins";
  if (game.result === "0-1") return "Black wins";
  if (game.result === "1/2-1/2") return "Draw";
  return "Ongoing";
}

export function userResult(game: GameRow): "win" | "loss" | "draw" | null {
  // A result only counts toward the signed-in player's statistics when the
  // row identifies which color they played. Otherwise a drawn game between
  // two other people would inflate the player's draw/win-rate totals while
  // decisive games between the same unknown players were ignored.
  if (game.userColor !== "w" && game.userColor !== "b") return null;
  if (game.result === "1/2-1/2") return "draw";
  if (game.result === "1-0") return game.userColor === "w" ? "win" : "loss";
  if (game.result === "0-1") return game.userColor === "b" ? "win" : "loss";
  return null;
}

export function opponentOf(game: GameRow): string {
  if (!game.userColor) return game.blackName ?? "Unknown";
  return game.userColor === "w" ? game.blackName ?? "Unknown" : game.whiteName ?? "Unknown";
}

export function opponentRating(game: GameRow): number | null {
  if (game.userColor === "w") return game.blackRating;
  if (game.userColor === "b") return game.whiteRating;
  return null;
}

export function userRating(game: GameRow): number | null {
  if (game.userColor === "w") return game.whiteRating;
  if (game.userColor === "b") return game.blackRating;
  return null;
}
