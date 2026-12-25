"use client";

import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import Board from "@/components/Board";
import { BoardLayout, Bubble } from "@/components/ui";
import GameOver from "@/components/GameOver";
import { useToast } from "@/components/Toast";
import { postJson } from "@/lib/api-client";
import { PUZZLES, type Puzzle } from "@/lib/chess/puzzles";
import { play } from "@/lib/sound";

const MODES = [["3", "3 minutes", 180], ["5", "5 minutes", 300], ["survival", "Survival", 0]] as const;
type Mode = (typeof MODES)[number];

const apply = (fen: string, uci: string) => {
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { fen: c.fen(), from: m.from, to: m.to, mate: c.isCheckmate() };
  } catch {
    return null;
  }
};

/** A run of puzzles that gets steadily harder. */
function makeRun(): Puzzle[] {
  const pool = [...PUZZLES].sort((a, b) => a.rating - b.rating);
  const step = pool.length / 70;
  return Array.from({ length: 70 }, (_, i) => pool[Math.min(pool.length - 1, Math.floor((i + Math.random()) * step))]);
}

export default function RushPage() {
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(MODES[0]);
  const [state, setState] = useState<"idle" | "running" | "over">("idle");
  const [queue, setQueue] = useState<Puzzle[]>([]);
  const [n, setN] = useState(0);
  const [index, setIndex] = useState(1);
  const [pos, setPos] = useState<{ fen: string; from?: string; to?: string }>({ fen: PUZZLES[0].fen });
  const [ready, setReady] = useState(false);
  const [results, setResults] = useState<boolean[]>([]);
  const [left, setLeft] = useState(0);
  const [best, setBest] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const score = results.filter(Boolean).length;
  const strikes = results.length - score;
  const puzzle = queue[n];
  const userColor = puzzle ? (puzzle.fen.split(" ")[1] === "w" ? "b" : "w") : "w";

  useEffect(() => {
    const t = setTimeout(() => setBest(Number(localStorage.getItem(`kp-rush-${mode[0]}`)) || 0), 0);
    return () => clearTimeout(t);
  }, [mode, state]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const load = (list: Puzzle[], i: number) => {
    const p = list[i];
    if (!p) return;
    setN(i);
    setIndex(1);
    setReady(false);
    setPos({ fen: p.fen });
    timer.current = setTimeout(() => {
      const first = apply(p.fen, p.moves[0]);
      if (first) setPos(first);
      setReady(true);
    }, 350);
  };

  const end = (final: number) => {
    clearTimeout(timer.current);
    setState("over");
    setReady(false);
    play("win");
    try {
      if (final > (Number(localStorage.getItem(`kp-rush-${mode[0]}`)) || 0)) localStorage.setItem(`kp-rush-${mode[0]}`, String(final));
    } catch {
      // ignore storage errors
    }
  };

  const start = () => {
    clearTimeout(timer.current);
    const list = makeRun();
    setQueue(list);
    setResults([]);
    setLeft(mode[2]);
    setState("running");
    load(list, 0);
    play("start");
  };

  useEffect(() => {
    if (state !== "running" || !mode[2]) return;
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [state, mode]);
  useEffect(() => {
    if (state === "running" && mode[2] && left === 0) setTimeout(() => end(score), 0);
    if (state === "running" && left > 0 && left <= 10) play("tick");
  }, [left]); // eslint-disable-line react-hooks/exhaustive-deps

  const finishPuzzle = (solved: boolean) => {
    const next = [...results, solved];
    setResults(next);
    setReady(false);
    postJson("/api/progress", { kind: "puzzle", itemId: puzzle.id, theme: puzzle.themes[0], rating: puzzle.rating, completed: solved, logTraining: solved }).catch((e) =>
      toast(e instanceof Error ? `Puzzle result could not be saved: ${e.message}` : "Puzzle result could not be saved.", "error"),
    );
    const total = next.filter(Boolean).length;
    if (next.length - total >= 3 || n + 1 >= queue.length) return end(total);
    timer.current = setTimeout(() => load(queue, n + 1), 450);
  };

  const onMove = (from: string, to: string, promotion?: string) => {
    if (!ready || !puzzle || state !== "running") return;
    const uci = from + to + (promotion ?? "");
    const made = apply(pos.fen, uci);
    if (!made) return;
    setPos(made);
    if (uci !== puzzle.moves[index] && !made.mate) {
      play("wrong");
      return finishPuzzle(false);
    }
    if (made.mate || index + 1 >= puzzle.moves.length) {
      play("promote");
      return finishPuzzle(true);
    }
    setReady(false);
    timer.current = setTimeout(() => {
      const reply = apply(made.fen, puzzle.moves[index + 1]);
      if (reply) setPos(reply);
      setIndex(index + 2);
      setReady(true);
    }, 350);
  };

  return (
    <BoardLayout
      board={
        <Board
          fen={pos.fen}
          orientation={userColor}
          movable={ready && state === "running" ? userColor : null}
          onMove={onMove}
          lastMove={pos.from ? { from: pos.from, to: pos.to! } : null}
          overlay={state === "over" && (
            <GameOver title={`${score} solved`} subtitle={mode[1]} celebrate={score > 0 && score >= best} onClose={() => setState("idle")}>
              <p className="text-sm text-muted mb-3">Best: {Math.max(best, score)}</p>
              <button className="btn btn-gold w-full" onClick={start}>Play again</button>
            </GameOver>
          )}
        />
      }
      side={
        <>
          <div className="panel p-5 text-center">
            <h1 className="text-2xl font-black">Puzzle Rush</h1>
            <p className="text-sm text-muted mt-1">Solve as many as you can. Three mistakes and it&apos;s over.</p>
            {state === "idle" ? (
              <>
                <div className="grid grid-cols-3 gap-2 mt-4">
                  {MODES.map((m) => <button key={m[0]} onClick={() => setMode(m)} className={`chip !py-4 ${mode[0] === m[0] ? "chip-on" : ""}`}>{m[1]}</button>)}
                </div>
                <p className="text-sm text-muted mt-3">Your best: <b className="text-ink">{best}</b></p>
                <button className="btn btn-gold btn-lg w-full mt-3" onClick={start}>Start</button>
              </>
            ) : (
              <>
                <p key={score} className="text-7xl font-black mt-3 pop">{score}</p>
                {mode[2] > 0 && <p className={`text-3xl font-mono font-extrabold ${left <= 10 && state === "running" ? "text-danger" : ""}`}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</p>}
                <p className="mt-2 text-2xl tracking-widest" aria-label={`${strikes} strikes`}>{[0, 1, 2].map((i) => <span key={i} className={i < strikes ? "text-danger" : "text-panel3"}>✕</span>)}</p>
                <div className="flex flex-wrap gap-1 justify-center mt-3">
                  {results.map((r, i) => <span key={i} className={`w-7 h-7 rounded flex items-center justify-center text-sm font-bold pop ${r ? "bg-success text-on-success" : "bg-danger text-on-danger"}`}>{r ? "✓" : "✕"}</span>)}
                </div>
                {state === "running" && <Bubble tone="light" live className="mt-3 p-2 text-center font-extrabold">{userColor === "w" ? "White" : "Black"} to move</Bubble>}
                <button className="btn btn-gray w-full mt-3" onClick={() => (state === "running" ? end(score) : start())}>{state === "running" ? "Stop" : "Play again"}</button>
              </>
            )}
          </div>
        </>
      }
    />
  );
}
