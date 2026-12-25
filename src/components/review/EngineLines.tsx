"use client";

import { useEffect, useState } from "react";
import { analyzePosition, disposeEngine, formatEval, type Analysis } from "@/lib/chess/engine";
import { lineToSan } from "@/lib/chess/pgn";

type LineState = { fen: string; analysis: Analysis | null; error: string };

/** Live top three lines for the position on the board. */
export default function EngineLines({ fen, onPlay }: { fen: string; onPlay: (uci: string) => void }) {
  const [state, setState] = useState<LineState | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    return () => disposeEngine("lines");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    analyzePosition(fen, { depth: 18, movetime: 1200, multipv: 3, engine: "lines", signal: controller.signal })
      .then((r) => {
        if (!controller.signal.aborted && !r.cancelled) setState({ fen, analysis: r, error: "" });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setState({ fen, analysis: null, error: e instanceof Error ? e.message : "Engine error." });
      });
    return () => controller.abort();
  }, [fen, retry]);

  const fresh = state?.fen === fen ? state.analysis : null;
  const error = state?.fen === fen ? state.error : "";
  return (
    <div className="panel p-3 page-enter" aria-live="polite">
      <p className="text-xs font-bold text-muted mb-1">{error ? "Engine failed" : fresh ? (fresh.depth ? `Stockfish · depth ${fresh.depth}` : "Game over") : "Stockfish is calculating…"}</p>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}{" "}
          <button type="button" className="underline font-bold" onClick={() => { setState(null); setRetry((n) => n + 1); }}>Retry</button>
        </p>
      )}
      {fresh?.lines.map((l) => (
        <button type="button" key={l.pv[0]} onClick={() => onPlay(l.pv[0])} className="flex w-full gap-2 rounded px-1 py-1 text-left text-sm hover:bg-panel2">
          <b className="w-14 shrink-0">{formatEval(l.eval)}</b>
          <span className="truncate text-muted">{lineToSan(fen, l.pv, 8).join(" ")}</span>
        </button>
      ))}
    </div>
  );
}
