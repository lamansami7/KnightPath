"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import Board from "./Board";
import { BoardLayout } from "./ui";
import { saveProgress } from "@/lib/api-client";
import { analyzePosition, winChance, type Eval } from "@/lib/chess/engine";
import { play } from "@/lib/sound";
import type { DrillItem } from "@/lib/training/drills";

export default function MistakeDrill({ items, streaks, onResult }: { items: DrillItem[]; streaks: Record<string, number>; onResult: () => void }) {
  const [n, setN] = useState(0);
  const [fen, setFen] = useState<string | null>(null);
  const [status, setStatus] = useState<"solve" | "checking" | "solved" | "wrong" | "shown">("solve");
  const item = items[n % items.length];
  const [failed, setFailed] = useState(false);
  const [engineError, setEngineError] = useState("");
  // Guards the async engine check: moving to the next drill (or unmounting)
  // invalidates a reply that belongs to the previous position.
  const token = useRef(0);
  const checkAbort = useRef<AbortController | null>(null);
  const revertTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    checkAbort.current?.abort();
    if (revertTimer.current) clearTimeout(revertTimer.current);
  }, []);
  const reset = (next: number) => {
    token.current++;
    checkAbort.current?.abort();
    if (revertTimer.current) clearTimeout(revertTimer.current);
    setN(next);
    setFen(null);
    setStatus("solve");
    setFailed(false);
    setEngineError("");
  };
  /** A clean first-try solve lengthens the interval; any failure restarts it. */
  const record = (success: boolean) =>
    saveProgress({ kind: "review", itemId: item.key, completed: success, score: success ? (streaks[item.key] ?? 0) + 1 : 0, logTraining: success }).then(() => onResult());

  const solved = () => {
    setStatus("solved");
    play("win");
    if (!failed) void record(true);
  };

  const onMove = async (from: string, to: string, promotion?: string) => {
    const mine = token.current;
    setEngineError("");
    const c = new Chess(item.fen);
    c.move({ from, to, promotion });
    setFen(c.fen());
    if (from + to + (promotion ?? "") === item.bestUci || c.isCheckmate()) return solved();
    setStatus("checking");
    checkAbort.current?.abort();
    const controller = new AbortController();
    checkAbort.current = controller;
    let good = false;
    try {
      const r = await analyzePosition(c.fen(), { depth: 14, movetime: 600, signal: controller.signal });
      if (mine !== token.current || controller.signal.aborted) return;
      const chance = (e: Eval) => (item.color === "w" ? winChance(e) : 100 - winChance(e));
      good = chance(item.chanceBefore) - chance(r.eval) < 3;
    } catch (e) {
      if (mine !== token.current || controller.signal.aborted) return;
      // The engine failed — that is not the student's mistake. Reset the
      // board and let them try the move again once the engine is back.
      setEngineError(e instanceof Error ? e.message : "Stockfish could not check that move.");
      setFen(null);
      setStatus("solve");
      return;
    }
    if (good) return solved();
    setStatus("wrong");
    play("wrong");
    if (!failed) void record(false);
    setFailed(true);
    revertTimer.current = setTimeout(() => { setFen(null); setStatus("solve"); }, 1000);
  };

  return (
    <BoardLayout
      compact
      board={<Board fen={status === "shown" ? item.fen : (fen ?? item.fen)} orientation={item.color} movable={status === "solve" ? item.color : null} onMove={onMove} arrows={status === "shown" ? [{ uci: item.bestUci, color: "#81b64c" }] : []} />}
      side={
        <div className="panel p-4">
          <p className="text-sm text-muted">Position {(n % items.length) + 1} of {items.length} · vs {item.opponent}</p>
          <p className="mt-2 rounded-lg bg-white p-3 font-bold text-[#262421]">
            {status === "solved" ? "✓ Excellent, that's the fix!" : status === "wrong" ? "✕ Not quite. Try again." : status === "checking" ? "Checking with Stockfish…" : status === "shown" ? `Best was ${item.bestSan}.` : `You played ${item.played} here. Find something better.`}
          </p>
          {engineError && <p className="text-sm text-danger mt-2" role="alert">{engineError} The move was not marked wrong — please try again.</p>}
          {(status === "solved" || status === "shown") && (
            <div className="text-sm mt-2 space-y-1">
              <p><b>Why:</b> {item.note}</p>
              {item.bestLine.length > 1 && <p className="text-muted">Best continuation: {item.bestLine.join(" ")}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 mt-3">
            <button className="btn btn-gray" onClick={() => { setFen(null); setStatus("shown"); if (!failed) void record(false); setFailed(true); }}>Show answer</button>
            <button className="btn btn-gold" disabled={status === "checking"} onClick={() => reset(n + 1)}>Next ➜</button>
          </div>
          <Link href={`/review/${item.gameId}`} className="block text-center text-sm text-gold font-bold mt-3">Open the game review</Link>
        </div>
      }
    />
  );
}
