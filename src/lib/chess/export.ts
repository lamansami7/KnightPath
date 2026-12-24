import { Chess } from "chess.js";
import { CLASSES, type Review } from "./review";

/** The game as PGN, with each move's grade, evaluation and better move as comments. */
export function annotatedPgn(pgn: string, review: Review): string {
  const source = new Chess();
  source.loadPgn(pgn, { strict: false });
  const history = source.history({ verbose: true });
  const out = new Chess(history[0]?.before);
  for (const [key, value] of Object.entries(source.getHeaders())) if (value) out.setHeader(key, value);
  out.setHeader("Annotator", "KnightPath (Stockfish)");
  history.forEach((move, i) => {
    out.move(move.san);
    const m = review.moves[i];
    if (!m) return;
    const score = m.after.mate != null ? (m.after.mate === 0 ? "#" : `#${m.after.mate}`) : (m.after.cp / 100).toFixed(2);
    const better = m.bestSan && m.bestSan !== m.san && ["inaccuracy", "mistake", "miss", "blunder"].includes(m.cls) ? ` Best was ${m.bestSan}.` : "";
    out.setComment(`[%eval ${score}] ${CLASSES[m.cls].label}.${better}`);
  });
  return out.pgn();
}
