"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Chess } from "chess.js";
import Board, { Piece, type Arrow } from "@/components/Board";
import { BoardLayout, Bubble, Chips, CountUp } from "@/components/ui";
import { useGames } from "@/components/account";
import { useToast } from "@/components/Toast";
import { getJson, postJson } from "@/lib/api-client";
import { PUZZLES, THEMES, type Puzzle } from "@/lib/chess/puzzles";
import { detectWeaknesses } from "@/lib/chess/weaknesses";
import { explainSolution } from "@/lib/chess/explain";
import { play } from "@/lib/sound";

interface Attempt { puzzleId: string; solved: boolean }
const apply = (fen: string, uci: string) => {
  try {
    const c = new Chess(fen);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { fen: c.fen(), from: m.from, to: m.to, mate: c.isCheckmate() };
  } catch {
    return null;
  }
};

function Trainer() {
  const query = useSearchParams();
  const param = query.get("theme");
  const daily = useRef(query.get("daily") === "1");
  const [theme, setTheme] = useState(param && (THEMES[param] || param === "foryou") ? param : "all");
  const [level, setLevel] = useState(0); // offset from the player's puzzle rating
  const [rating, setRating] = useState(800);
  const [streak, setStreak] = useState(0);
  const [history, setHistory] = useState<Attempt[]>([]);
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [pos, setPos] = useState<{ fen: string; from?: string; to?: string }>({ fen: PUZZLES[0].fen });
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<"setup" | "solve" | "wrong" | "solved">("setup");
  const [hint, setHint] = useState(0);
  const [delta, setDelta] = useState<number | null>(null);
  const [shown, setShown] = useState(false);
  const replayId = useRef(query.get("id"));
  const failed = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const seen = useRef(new Set<string>());
  const toast = useToast();
  const { games } = useGames(true);
  const forYou = useMemo(() => [...new Set(detectWeaknesses(games).flatMap((w) => w.themes))], [games]);
  const later = (fn: () => void, ms: number) => timers.current.push(setTimeout(fn, ms));

  useEffect(() => {
    getJson<{ attempts: Attempt[] }>("/api/progress").then((r) => {
      setHistory(r.attempts);
      r.attempts.forEach((a) => a.solved && seen.current.add(a.puzzleId));
    }).catch((e) => toast(e instanceof Error ? `Could not load puzzle history: ${e.message}` : "Could not load puzzle history.", "error"));
    queueMicrotask(() => setRating(Number(localStorage.getItem("kp-puzzle-rating")) || 800));
  }, [toast]);

  const load = useCallback(
    (target?: number) => {
      const goal = (target ?? (Number(localStorage.getItem("kp-puzzle-rating")) || 800)) + level;
      const pool = PUZZLES.filter((p) => theme === "all" || (theme === "foryou" ? p.themes.some((t) => forYou.includes(t)) : p.themes.includes(theme)));
      let fresh = pool.filter((p) => !seen.current.has(p.id));
      if (!fresh.length) fresh = pool;
      if (!fresh.length) return setPuzzle(null);
      const near = [...fresh].sort((a, b) => Math.abs(a.rating - goal) - Math.abs(b.rating - goal)).slice(0, 12);
      // Opened from the home page: serve today's puzzle first.
      const chosen = replayId.current ? PUZZLES.find((p) => p.id === replayId.current) : undefined;
      replayId.current = null;
      const next = chosen ?? (daily.current ? PUZZLES[(Math.floor(Date.now() / 86400000) * 37) % PUZZLES.length] : near[Math.floor(Math.random() * near.length)]);
      daily.current = false;
      timers.current.forEach(clearTimeout);
      timers.current = [];
      seen.current.add(next.id);
      failed.current = false;
      setPuzzle(next);
      setPos({ fen: next.fen });
      setIndex(1);
      setState("setup");
      setHint(0);
      setDelta(null);
      setShown(false);
      later(() => {
        const first = apply(next.fen, next.moves[0]);
        if (first) setPos(first);
        setState("solve");
      }, 600);
    },
    [theme, level, forYou],
  );

  const forKey = theme === "foryou" ? forYou.join() : "";
  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => {
      clearTimeout(first);
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  }, [theme, level, forKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const record = (solved: boolean) => {
    if (!puzzle) return;
    const expected = 1 / (1 + 10 ** ((puzzle.rating - rating) / 400));
    const next = Math.max(100, Math.round(rating + 40 * ((solved ? 1 : 0) - expected)));
    setRating(next);
    setDelta(next - rating);
    try {
      localStorage.setItem("kp-puzzle-rating", String(next));
    } catch {
      // ignore storage errors
    }
    setStreak(solved ? streak + 1 : 0);
    setHistory((h) => [{ puzzleId: puzzle.id, solved }, ...h]);
    postJson("/api/progress", { kind: "puzzle", itemId: puzzle.id, theme: puzzle.themes[0], rating: puzzle.rating, completed: solved, logTraining: solved }).catch((e) =>
      toast(e instanceof Error ? `Puzzle result shown locally, but could not be saved: ${e.message}` : "Puzzle result shown locally, but could not be saved.", "error"),
    );
  };

  const onMove = (from: string, to: string, promotion?: string) => {
    if (!puzzle || state !== "solve") return;
    const uci = from + to + (promotion ?? "");
    const before = pos;
    const made = apply(pos.fen, uci);
    if (!made) return;
    setPos(made);
    setHint(0);
    // Any checkmate counts, even if the database lists a different one.
    if (uci !== puzzle.moves[index] && !made.mate) {
      setState("wrong");
      play("wrong");
      if (!failed.current) record(false);
      failed.current = true;
      later(() => {
        setPos(before);
        setState("solve");
      }, 900);
      return;
    }
    if (made.mate || index + 1 >= puzzle.moves.length) {
      setState("solved");
      play("win");
      if (!failed.current) record(true);
      return;
    }
    setState("setup");
    later(() => {
      const reply = apply(made.fen, puzzle.moves[index + 1]);
      if (reply) setPos(reply);
      setIndex(index + 2);
      setState("solve");
    }, 500);
  };

  const userColor = puzzle ? (puzzle.fen.split(" ")[1] === "w" ? "b" : "w") : "w";

  /** Play the rest of the solution on the board; the puzzle counts as missed. */
  const showSolution = () => {
    if (!puzzle) return;
    if (!failed.current) record(false);
    failed.current = true;
    setState("setup");
    let fen = pos.fen;
    puzzle.moves.slice(index).forEach((uci, i) => {
      const made = apply(fen, uci);
      if (!made) return;
      fen = made.fen;
      later(() => {
        setPos(made);
        if (index + i + 1 >= puzzle.moves.length) {
          setState("solved");
          setShown(true);
        }
      }, 700 * (i + 1));
    });
  };
  const explanation = useMemo(() => (puzzle && state === "solved" ? explainSolution(puzzle.fen, puzzle.moves) : []), [puzzle, state]);
  const recent = history.filter((h, i) => history.findIndex((x) => x.puzzleId === h.puzzleId) === i).slice(0, 8);
  const expected = puzzle?.moves[index] ?? "";
  const arrows: Arrow[] = hint === 2 ? [{ uci: expected, color: "#81b64c" }] : [];
  const solvedTotal = history.filter((a) => a.solved).length;

  return (
    <BoardLayout
      board={<Board fen={pos.fen} orientation={userColor} movable={state === "solve" ? userColor : null} onMove={onMove} lastMove={pos.from ? { from: pos.from, to: pos.to! } : null} marks={hint === 1 ? [expected.slice(0, 2)] : []} arrows={arrows} />}
      side={
        <>
          <div className="panel p-4">
            <div className="flex justify-between items-center"><h1 className="text-xl font-extrabold">Puzzles</h1><Link href="/rush" className="btn btn-gray !py-1.5 text-sm">Puzzle Rush</Link></div>
            <div className="mt-3 flex items-end justify-between">
              <div>
                <p className="text-xs font-bold text-muted">Puzzle rating</p>
                <p className="flex items-center gap-2 text-4xl font-black">
                  <CountUp value={rating} />
                  {delta !== null && <span className={`rounded-md px-1.5 py-0.5 text-sm pop ${delta >= 0 ? "bg-success text-on-success" : "bg-danger text-on-danger"}`}>{delta >= 0 ? `+${delta}` : delta}</span>}
                </p>
              </div>
              <div className="text-right text-sm font-bold">
                <p className="text-2xl">🔥 {streak}</p>
                <p className="text-muted">{solvedTotal} solved of {history.length}</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1" aria-label="Recent results">
              {history.slice(0, 14).reverse().map((h, i) => (
                <span key={`${h.puzzleId}${i}`} className={`w-6 h-6 rounded flex items-center justify-center text-xs font-black ${h.solved ? "bg-success text-on-success" : "bg-danger text-on-danger"}`}>{h.solved ? "✓" : "✕"}</span>
              ))}
            </div>
          </div>
          {puzzle ? (
            <div className="panel p-4">
              <Bubble key={state === "setup" ? "solve" : state} tone={state === "solved" ? "success" : state === "wrong" ? "danger" : "light"} live className="flex items-center gap-3 pop">
                <span className="w-12 h-12 shrink-0 flex items-center justify-center text-3xl font-black">
                  {state === "solved" ? "✓" : state === "wrong" ? "✕" : <Piece code={`${userColor}K`} className="w-12 h-12" />}
                </span>
                <span>
                  <span className="block text-lg font-black">{state === "solved" ? (shown ? "Solution" : "Solved!") : state === "wrong" ? "That's not it" : "Your turn"}</span>
                  <span className="block text-sm">{state === "solved" ? (shown ? "Study the idea, then try the next one." : "Nicely calculated.") : state === "wrong" ? "Try another move." : `Find the best move for ${userColor === "w" ? "White" : "Black"}.`}</span>
                </span>
              </Bubble>
              <p className="text-sm text-muted mt-2">Puzzle rating {puzzle.rating}{state === "solved" && ` · ${puzzle.themes.map((t) => THEMES[t]).join(", ")}`}</p>
              {explanation.length > 0 && (
                <ol className="mt-2 space-y-1 rounded-lg bg-panel2 p-3 text-sm page-enter">
                  {explanation.map((line, i) => <li key={i}><b>{i + 1}.</b> {line}</li>)}
                </ol>
              )}
              <div className="grid grid-cols-2 gap-2 mt-3">
                {state === "solved" ? (
                  <>
                    <Link className="btn btn-gray" href={`/analysis?fen=${encodeURIComponent(pos.fen)}`}>Analyze</Link>
                    <button className="btn btn-gold" onClick={() => load()}>Next puzzle</button>
                  </>
                ) : (
                  <>
                    <button className="btn btn-gray" disabled={state !== "solve"} onClick={() => setHint(Math.min(2, hint + 1))}>💡 {hint ? "Show move" : "Hint"}</button>
                    <button className="btn btn-gray" onClick={() => { if (!failed.current) record(false); load(); }}>Skip</button>
                    <button className="btn btn-gray col-span-2" disabled={state !== "solve"} onClick={showSolution}>Show solution</button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <p className="panel p-4 text-sm text-muted">{theme === "foryou" ? "Review at least two games so KnightPath can find your weaknesses first." : "No puzzles found."}</p>
          )}
          {recent.length > 0 && (
            <div className="panel p-4">
              <h2 className="font-extrabold mb-1">Puzzle history</h2>
              {recent.map((h) => {
                const p = PUZZLES.find((x) => x.id === h.puzzleId);
                return p && (
                  <button key={h.puzzleId} onClick={() => { replayId.current = p.id; load(); }} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-panel2">
                    <span className={h.solved ? "text-success" : "text-danger"}>{h.solved ? "✓" : "✕"}</span>
                    <span className="flex-1 text-left font-bold">{THEMES[p.themes[0]]}</span>
                    <span className="text-muted">{p.rating}</span>
                    <span className="text-gold font-bold">Replay</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="panel p-4 space-y-3">
            <Chips value={level} onChange={setLevel} options={[[-300, "Easier"], [0, "My level"], [300, "Harder"]]} />
            <Chips value={theme} onChange={setTheme} options={[["all", "All themes"], ["foryou", "⭐ For you"], ...Object.entries(THEMES)]} />
            <p className="text-[11px] text-muted">{PUZZLES.length} puzzles from the public-domain Lichess puzzle database.</p>
          </div>
        </>
      }
    />
  );
}

export default function TacticsPage() {
  return (
    <Suspense>
      <Trainer />
    </Suspense>
  );
}
