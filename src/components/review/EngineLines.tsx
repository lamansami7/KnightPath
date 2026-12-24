"use client";

import { useEffect, useState } from "react";
import { analyzePosition, formatEval, type Analysis } from "@/lib/chess/engine";
import { lineToSan } from "@/lib/chess/pgn";

/** Live top three lines for the position on the board. */
export default function EngineLines({ fen, onPlay }: { fen: string; onPlay: (uci: string) => void }) {
  const [result, setResult] = useState<(Analysis & { fen: string }) | null>(null);
  const [errorState, setErrorState] = useState<{ fen: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    analyzePosition(fen, { depth: 16, movetime: 900, multipv: 3, engine: "lines", signal: controller.signal })
      .then((r) => {
        if (!controller.signal.aborted) {
          setErrorState(null);
          setResult({ ...r, fen });
        }
      })
      .catch((e) => !controller.signal.aborted && setErrorState({ fen, message: e instanceof Error ? e.message : "Engine failed." }));
    return () => controller.abort();
  }, [fen, retry]);
  const fresh = result?.fen === fen ? result : null;
  const error = errorState?.fen === fen ? errorState.message : "";
  return (
    <div className="panel p-3 page-enter" aria-live="polite">
      <div className="flex items-center justify-between gap-2 mb-1">
        <p className="text-xs font-bold text-muted">{error ? "Engine error" : fresh ? (fresh.depth ? `Stockfish · depth ${fresh.depth}` : "Game over") : "Stockfish is calculating…"}</p>
        {error && <button className="text-xs font-bold text-gold hover:underline" onClick={() => { setErrorState(null); setRetry((n) => n + 1); }}>Retry</button>}
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      {fresh?.lines.map((l, i) => (
        <button key={`${i}-${l.pv[0] ?? ""}`} onClick={() => l.pv[0] && onPlay(l.pv[0])} className="flex w-full gap-2 rounded px-1.5 py-1 text-left text-sm hover:bg-panel2 transition-colors">
          <b className="w-14 shrink-0 tabular-nums">{formatEval(l.eval)}</b>
          <span className="truncate text-muted">{lineToSan(fen, l.pv, 8).join(" ")}</span>
        </button>
      ))}
    </div>
  );
}
