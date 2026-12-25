"use client";

import { useEffect, useState } from "react";
import { analyzePosition, formatEval, type Analysis } from "@/lib/chess/engine";
import { lineToSan } from "@/lib/chess/pgn";

/** Live top three lines for the position on the board. */
export default function EngineLines({ fen, onPlay }: { fen: string; onPlay: (uci: string) => void }) {
  const [result, setResult] = useState<(Analysis & { fen: string }) | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    analyzePosition(fen, { depth: 18, movetime: 1200, multipv: 3, engine: "lines", signal: controller.signal })
      .then((r) => !controller.signal.aborted && setResult({ ...r, fen }))
      .catch((e) => !controller.signal.aborted && setError(e.message));
    return () => controller.abort();
  }, [fen]);
  const fresh = result?.fen === fen ? result : null;
  return (
    <div className="panel p-3 page-enter" aria-live="polite">
      <p className="text-xs font-bold text-muted mb-1">{error ? "Engine failed" : fresh ? (fresh.depth ? `Stockfish · depth ${fresh.depth}` : "Game over") : "Stockfish is calculating…"}</p>
      {error && <p className="text-sm text-danger" role="alert">{error}</p>}
      {fresh?.lines.map((l) => (
        <button type="button" key={l.pv[0]} onClick={() => onPlay(l.pv[0])} className="flex w-full gap-2 rounded px-1 py-1 text-left text-sm hover:bg-panel2">
          <b className="w-14 shrink-0">{formatEval(l.eval)}</b>
          <span className="truncate text-muted">{lineToSan(fen, l.pv, 8).join(" ")}</span>
        </button>
      ))}
    </div>
  );
}
