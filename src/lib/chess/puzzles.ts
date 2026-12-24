import data from "@/data/puzzles.json";

/** Puzzles from the Lichess puzzle database (CC0). */
export interface Puzzle {
  id: string;
  fen: string; // position before the opponent's setup move
  moves: string[]; // UCI; index 0 is the opponent's move
  rating: number;
  themes: string[];
}

export const PUZZLES: Puzzle[] = (data as [string, string, string, number, string][]).map(([id, fen, moves, rating, themes]) => ({
  id,
  fen,
  moves: moves.split(" "),
  rating,
  themes: themes.split(" "),
}));

export const THEMES: Record<string, string> = {
  fork: "Forks",
  pin: "Pins",
  skewer: "Skewers",
  discoveredAttack: "Discovered attacks",
  doubleCheck: "Double check",
  hangingPiece: "Hanging pieces",
  trappedPiece: "Trapped pieces",
  deflection: "Deflection",
  attraction: "Attraction",
  capturingDefender: "Remove the defender",
  backRankMate: "Back rank",
  mateIn1: "Mate in 1",
  mateIn2: "Mate in 2",
  mateIn3: "Mate in 3",
  sacrifice: "Sacrifices",
  quietMove: "Quiet moves",
  intermezzo: "Zwischenzug",
  defensiveMove: "Defense",
  promotion: "Promotion",
  endgame: "Endgame tactics",
};
