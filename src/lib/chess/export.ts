import { Chess } from "chess.js";
import { START_FEN } from "./game-state";
import { CLASSES, type Review } from "./review";

/** The game as PGN, with each move's grade, evaluation and better move as comments. */
export function annotatedPgn(pgn: string, review: Review): string {
  if (typeof pgn !== "string" || !pgn.trim()) {
    throw new Error("Invalid PGN: empty input.");
  }
  if (!review || !Array.isArray(review.moves)) {
    throw new Error("Invalid review data.");
  }
  const source = new Chess();
  try {
    source.loadPgn(pgn, { strict: false });
  } catch {
    throw new Error("Invalid PGN: could not parse game.");
  }
  const history = source.history({ verbose: true });
  const startFen = history[0]?.before ?? source.getHeaders().FEN ?? START_FEN;
  const out = new Chess(startFen);
  for (const [key, value] of Object.entries(source.getHeaders())) {
    if (value) out.setHeader(key, value);
  }
  out.setHeader("Annotator", "KnightPath (Stockfish)");
  history.forEach((move, i) => {
    out.move(move.san);
    const m = review.moves[i];
    if (!m) return;
    const clsInfo = CLASSES[m.cls];
    const label = clsInfo ? clsInfo.label : m.cls;
    let score = "0.00";
    if (m.after.mate != null) {
      score = m.after.mate === 0 ? "#" : `#${m.after.mate}`;
    } else if (typeof m.after.cp === "number" && Number.isFinite(m.after.cp)) {
      score = (m.after.cp / 100).toFixed(2);
    }
    const better =
      m.bestSan && m.bestSan !== m.san && ["inaccuracy", "mistake", "miss", "blunder"].includes(m.cls)
        ? ` Best was ${m.bestSan}.`
        : "";
    out.setComment(`[%eval ${score}] ${label}.${better}`);
  });
  return out.pgn();
}
