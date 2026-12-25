import { Chess, validateFen, type Color, type Move, type PieceSymbol, type Square } from "chess.js";

export type GameResult = "1-0" | "0-1" | "1/2-1/2" | "*";

export type GameOutcome = {
  over: boolean;
  result: GameResult;
  termination: string | null;
  inCheck: boolean;
};

export type LegalFenResult =
  | { ok: true; chess: Chess }
  | { ok: false; error: string };

export type ParsedUciMove = {
  from: Square;
  to: Square;
  promotion?: PieceSymbol;
};

export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const PROMOTIONS = new Set<PieceSymbol>(["q", "r", "b", "n"]);

export function isStalematePosition(chess: Chess): boolean {
  return chess.isStalemate();
}

export function isThreefoldRepetition(chess: Chess): boolean {
  return chess.isThreefoldRepetition();
}

export function isInsufficientMaterial(chess: Chess): boolean {
  return chess.isInsufficientMaterial();
}

export function isFiftyMoveRule(chess: Chess): boolean {
  return chess.isDrawByFiftyMoves();
}

export function oppositeColor(color: Color): Color {
  return color === "w" ? "b" : "w";
}

/**
 * Strict FEN validation combining chess.js validateFen() with reachability rules:
 * rejects missing/extra kings, pawns on rank 1/8, invalid castling/en-passant syntax,
 * and impossible king states where the side NOT to move is in check (which also rejects
 * positions where both kings are in check).
 */
export function validateLegalFen(fen: unknown): LegalFenResult {
  if (typeof fen !== "string") return { ok: false, error: "FEN must be a string." };
  const trimmed = fen.trim();
  if (!trimmed || trimmed.length > 200) return { ok: false, error: "FEN is empty or too long." };

  const basic = validateFen(trimmed);
  if (!basic.ok) return { ok: false, error: basic.error ?? "Invalid FEN." };

  try {
    const chess = new Chess(trimmed);
    const flippedTurn: Color = chess.turn() === "w" ? "b" : "w";
    const parts = trimmed.split(/\s+/);
    parts[1] = flippedTurn;
    parts[3] = "-";
    const flippedFen = parts.join(" ");
    const flippedCheck = validateFen(flippedFen);
    if (flippedCheck.ok) {
      const flipped = new Chess(flippedFen);
      if (flipped.isCheck()) {
        return { ok: false, error: "The side that just moved cannot be in check." };
      }
    }
    return { ok: true, chess };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Invalid FEN." };
  }
}

export function parseUciMove(uci: unknown): ParsedUciMove | null {
  if (typeof uci !== "string") return null;
  const lower = uci.trim().toLowerCase();
  if (!UCI_RE.test(lower)) return null;
  const from = lower.slice(0, 2) as Square;
  const to = lower.slice(2, 4) as Square;
  const promo = lower.length === 5 ? (lower[4] as PieceSymbol) : undefined;
  if (promo && !PROMOTIONS.has(promo)) return null;
  return promo ? { from, to, promotion: promo } : { from, to };
}

export function formatUciMove(move: Pick<Move, "from" | "to" | "promotion">): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

export function isPromotionMove(chess: Chess, from: Square, to: Square): boolean {
  const piece = chess.get(from);
  if (!piece || piece.type !== "p") return false;
  const targetRank = to[1];
  return (piece.color === "w" && targetRank === "8") || (piece.color === "b" && targetRank === "1");
}

/**
 * Validates and executes a UCI/LAN move on a chess.js instance.
 * Returns the Move on success or null if illegal, missing promotion, or spurious promotion.
 */
export function applyLegalMove(chess: Chess, uci: unknown): Move | null {
  const parsed = parseUciMove(uci);
  if (!parsed) return null;
  if (chess.isGameOver()) return null;

  const needsPromotion = isPromotionMove(chess, parsed.from, parsed.to);
  if (needsPromotion && !parsed.promotion) return null;
  if (!needsPromotion && parsed.promotion) return null;

  try {
    return chess.move({
      from: parsed.from,
      to: parsed.to,
      ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
    });
  } catch {
    return null;
  }
}

/**
 * Returns all legal UCI moves in the position (including all four promotion options when applicable).
 * Returns [] if the FEN is invalid or the game is already over.
 */
export function legalUciMoves(fen: string): string[] {
  const check = validateLegalFen(fen);
  if (!check.ok) return [];
  if (check.chess.isGameOver()) return [];
  return check.chess.moves({ verbose: true }).map(formatUciMove);
}

export function isLegalUciMove(fen: string, uci: unknown): boolean {
  const parsed = parseUciMove(uci);
  if (!parsed) return false;
  const check = validateLegalFen(fen);
  if (!check.ok || check.chess.isGameOver()) return false;
  const needsPromotion = isPromotionMove(check.chess, parsed.from, parsed.to);
  if (needsPromotion && !parsed.promotion) return false;
  if (!needsPromotion && parsed.promotion) return false;
  try {
    const clone = new Chess(fen);
    clone.move({
      from: parsed.from,
      to: parsed.to,
      ...(parsed.promotion ? { promotion: parsed.promotion } : {}),
    });
    return true;
  } catch {
    return false;
  }
}

export function normalizeResult(value: unknown): GameResult {
  if (value === "1-0" || value === "0-1" || value === "1/2-1/2" || value === "*") return value;
  return "*";
}

export function isValidResult(value: unknown): value is GameResult {
  return value === "1-0" || value === "0-1" || value === "1/2-1/2" || value === "*";
}

/**
 * Determines if a chess position has ended by chess rules (checkmate, stalemate,
 * threefold repetition, fifty-move rule, or insufficient material).
 */
export function gameOutcome(chess: Chess): GameOutcome {
  const inCheck = chess.isCheck();
  if (chess.isCheckmate()) {
    return {
      over: true,
      result: chess.turn() === "w" ? "0-1" : "1-0",
      termination: "checkmate",
      inCheck: true,
    };
  }
  if (chess.isStalemate()) {
    return { over: true, result: "1/2-1/2", termination: "stalemate", inCheck: false };
  }
  if (chess.isThreefoldRepetition()) {
    return { over: true, result: "1/2-1/2", termination: "threefold repetition", inCheck };
  }
  if (chess.isInsufficientMaterial()) {
    return { over: true, result: "1/2-1/2", termination: "insufficient material", inCheck };
  }
  if (chess.isDrawByFiftyMoves()) {
    return { over: true, result: "1/2-1/2", termination: "fifty-move rule", inCheck };
  }
  return { over: false, result: "*", termination: null, inCheck };
}

/**
 * FIDE / Lichess mating-material test for whether `color` could possibly checkmate
 * `opponent` with the pieces currently on the board (used for flag-fall adjudication).
 */
export function hasSufficientMatingMaterial(chess: Chess, color: Color): boolean {
  const opponent = oppositeColor(color);
  const board = chess.board();
  const myPieces: { type: PieceSymbol; square: Square }[] = [];
  const enemyPieces: { type: PieceSymbol; square: Square }[] = [];

  for (const row of board) {
    for (const cell of row) {
      if (!cell || cell.type === "k") continue;
      if (cell.color === color) myPieces.push({ type: cell.type, square: cell.square });
      else enemyPieces.push({ type: cell.type, square: cell.square });
    }
  }

  // Lone king can never mate
  if (myPieces.length === 0) return false;

  // Any pawn, rook, or queen can deliver mate
  if (myPieces.some((p) => p.type === "p" || p.type === "r" || p.type === "q")) return true;

  const myKnights = myPieces.filter((p) => p.type === "n");
  const myBishops = myPieces.filter((p) => p.type === "b");

  // Two or more minor pieces (KNN, KBB, KBN) can mate
  if (myKnights.length + myBishops.length >= 2) return true;

  // Single knight: can mate only if opponent has at least one non-king piece (smother/self-block possible)
  if (myKnights.length === 1) {
    return enemyPieces.length > 0;
  }

  // Single bishop on square color `c`
  if (myBishops.length === 1) {
    if (enemyPieces.length === 0) return false;
    // If opponent has any non-bishop piece (pawn, knight, rook, queen), self-block mate is possible
    if (enemyPieces.some((p) => p.type !== "b")) return true;
    // Opponent has only bishops: if all enemy bishops are on the same color square as ours, mate is impossible
    const myBishopColor = chess.squareColor(myBishops[0].square);
    const hasOppositeColorEnemyBishop = enemyPieces.some((p) => chess.squareColor(p.square) !== myBishopColor);
    return hasOppositeColorEnemyBishop;
  }

  return false;
}

/**
 * Adjudicates a flag fall according to FIDE / standard online chess rules:
 * if the opponent has sufficient mating material, the flagged side loses on time;
 * otherwise the game is drawn due to timeout vs insufficient mating material.
 */
export function adjudicateFlagFall(
  chess: Chess,
  flaggedColor: Color
): { result: "1-0" | "0-1" | "1/2-1/2"; termination: "time" | "timeout vs insufficient material" } {
  const winner = oppositeColor(flaggedColor);
  if (!hasSufficientMatingMaterial(chess, winner)) {
    return { result: "1/2-1/2", termination: "timeout vs insufficient material" };
  }
  return {
    result: winner === "w" ? "1-0" : "0-1",
    termination: "time",
  };
}

export function resignationResult(resigningColor: Color): "1-0" | "0-1" {
  return resigningColor === "w" ? "0-1" : "1-0";
}

export function validatePgnResult(
  headerResult: unknown,
  finalChess: Chess
): GameResult {
  const outcome = gameOutcome(finalChess);
  if (isValidResult(headerResult)) {
    return headerResult;
  }
  if (outcome.over) return outcome.result;
  return "*";
}
