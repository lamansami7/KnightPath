"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Board from "./Board";
import { BoardLayout, Bubble } from "./ui";
import { useToast } from "./Toast";
import { postJson } from "@/lib/api-client";
import { analyzePosition, disposeEngine, winChance, type Eval } from "@/lib/chess/engine";
import { applyLegalMove, validateLegalFen } from "@/lib/chess/rules";
import { play } from "@/lib/sound";
import type { DrillItem } from "@/lib/training/drills";

export default function MistakeDrill({ items, streaks, onResult }: { items: DrillItem[]; streaks: Record<string, number>; onResult: () => void }) {
  const toast = useToast();
  const [n, setN] = useState(0);
  const [fen, setFen] = useState<string | null>(null);
  const [status, setStatus] = useState<"solve" | "checking" | "solved" | "wrong" | "shown">("solve");
  const [failed, setFailed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const genRef = useRef(0);

  useEffect(() => {
    return () => {
      const abort = abortRef.current;
      const timer = resetTimer.current;
      abort?.abort();
      if (timer) clearTimeout(timer);
      disposeEngine("analysis");
    };
  }, []);

  if (!items.length) return null;
  const item = items[n % items.length];
  const reset = (next: number) => {
    genRef.current++;
    abortRef.current?.abort();
    if (resetTimer.current) clearTimeout(resetTimer.current);
    setN(next);
    setFen(null);
    setStatus("solve");
    setFailed(false);
  };
  /** A clean first-try solve lengthens the interval; any failure restarts it. */
  const record = (success: boolean) =>
    postJson("/api/progress", { kind: "review", itemId: item.key, completed: success, score: success ? (streaks[item.key] ?? 0) + 1 : 0, logTraining: success })
      .then(onResult)
      .catch((e) => toast(e instanceof Error ? `Drill result shown locally, but could not be saved: ${e.message}` : "Drill result shown locally, but could not be saved.", "error"));

  const solved = () => {
    setStatus("solved");
    play("win");
    if (!failed) void record(true);
  };

  const onMove = async (from: string, to: string, promotion?: string) => {
    if (status !== "solve") return;
    const check = validateLegalFen(item.fen);
    if (!check.ok) return;
    const m = applyLegalMove(check.chess, `${from}${to}${promotion ?? ""}`);
    if (!m) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++genRef.current;

    setFen(check.chess.fen());
    if (`${from}${to}${m.promotion ?? ""}` === item.bestUci || check.chess.isCheckmate()) return solved();
    setStatus("checking");
    let good = false;
    try {
      const r = await analyzePosition(check.chess.fen(), { depth: 14, movetime: 600, signal: controller.signal });
      if (controller.signal.aborted || r.cancelled || gen !== genRef.current) return;
      const chance = (e: Eval) => (item.color === "w" ? winChance(e) : 100 - winChance(e));
      good = chance(item.chanceBefore) - chance(r.eval) < 3;
    } catch {
      if (controller.signal.aborted || gen !== genRef.current) return;
      good = false;
    }
    if (gen !== genRef.current) return;
    if (good) return solved();
    setStatus("wrong");
    play("wrong");
    if (!failed) void record(false);
    setFailed(true);
    resetTimer.current = setTimeout(() => {
      if (gen === genRef.current) {
        setFen(null);
        setStatus("solve");
      }
    }, 1000);
  };

  return (
    <BoardLayout
      compact
      board={<Board fen={status === "shown" ? item.fen : (fen ?? item.fen)} orientation={item.color} movable={status === "solve" ? item.color : null} onMove={onMove} arrows={status === "shown" ? [{ uci: item.bestUci, color: "#81b64c" }] : []} />}
      side={
        <div className="panel p-4">
          <p className="text-sm text-muted">Position {(n % items.length) + 1} of {items.length} · vs {item.opponent}</p>
          <Bubble tone={status === "solved" ? "success" : status === "wrong" ? "danger" : status === "checking" || status === "shown" ? "info" : "light"} live className="mt-2 font-bold">
            {status === "solved" ? "✓ Excellent, that's the fix!" : status === "wrong" ? "✕ Not quite. Try again." : status === "checking" ? "Checking with Stockfish…" : status === "shown" ? `Best was ${item.bestSan}.` : `You played ${item.played} here. Find something better.`}
          </Bubble>
          {(status === "solved" || status === "shown") && (
            <div className="text-sm mt-2 space-y-1">
              <p><b>Why:</b> {item.note}</p>
              {item.bestLine.length > 1 && <p className="text-muted">Best continuation: {item.bestLine.join(" ")}</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 mt-3">
            <button className="btn btn-gray" onClick={() => { abortRef.current?.abort(); genRef.current++; if (resetTimer.current) clearTimeout(resetTimer.current); setFen(null); setStatus("shown"); if (!failed) void record(false); setFailed(true); }}>Show answer</button>
            <button className="btn btn-gold" onClick={() => reset(n + 1)}>Next ➜</button>
          </div>
          <Link href={`/review/${item.gameId}`} className="block text-center text-sm text-gold font-bold mt-3">Open the game review</Link>
        </div>
      }
    />
  );
}
