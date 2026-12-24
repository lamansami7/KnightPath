import { Chess, type Square } from "chess.js";
import { NAME, bestCapture, createsPin, exchangeGain, forkTargets, passTurn } from "./tactics";

/**
 * Describe what each of the solver's moves does, using only facts that can be
 * read from the board. `moves[0]` is the opponent's setup move.
 */
export function explainSolution(fen: string, moves: string[]): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  moves.forEach((uci, i) => {
    const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (i % 2 === 0) return;
    const facts: string[] = [];
    if (chess.isCheckmate()) facts.push("delivers checkmate");
    else {
      if (move.captured) facts.push(`captures the ${NAME[move.captured]}`);
      if (move.promotion) facts.push(`promotes to a ${NAME[move.promotion]}`);
      if (chess.isCheck()) facts.push("gives check");
      const targets = forkTargets(chess, move.to as Square, move.color);
      if (targets.length >= 2) facts.push(`forks the ${NAME[targets[0]]} and ${NAME[targets[1]]}`);
      else if (createsPin(chess, move.to as Square)) facts.push("lines up two pieces for a pin or skewer");
      if (!chess.isCheck() && exchangeGain(chess, move.to as Square) > 0) facts.push(`offers the ${NAME[move.piece]} as a sacrifice`);
      if (!facts.length) {
        const next = passTurn(chess.fen());
        const threat = next ? bestCapture(next) : null;
        facts.push(threat && threat.gain >= 2 ? `quietly threatens the ${NAME[threat.piece]} on ${threat.square}` : "is a quiet move that improves the position before the decisive blow");
      }
    }
    out.push(`${move.san} ${facts.join(" and ")}.`);
  });
  return out;
}
