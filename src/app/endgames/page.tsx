"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Square, type PieceSymbol, type Color } from "chess.js";
import Board, { type Arrow } from "@/components/Board";
import { BoardLayout, Bubble, Progress } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { Icons } from "@/components/icons";
import { CATEGORIES, ENDGAMES, type Endgame } from "@/lib/chess/endgames";
import { analyzePosition, disposeEngine, formatEval, type Eval } from "@/lib/chess/engine";
import { applyLegalMove, validateLegalFen } from "@/lib/chess/rules";
import { getJson, postJson } from "@/lib/api-client";
import { play } from "@/lib/sound";

const STRONG = { depth: 18, movetime: 900 };
const userScore = (ev: Eval, color: "w" | "b") => (ev.mate != null ? (ev.mate === 0 ? ev.cp : ev.mate * 10000) : ev.cp) * (color === "w" ? 1 : -1);

/** Build a random legal endgame and let Stockfish decide the objective. */
async function randomEndgame(signal?: AbortSignal): Promise<Endgame> {
  const sets: PieceSymbol[][] = [["q"], ["r"], ["p"], ["r", "p"], ["b", "p"], ["p", "p"], ["n", "p"]];
  for (let attempt = 0; attempt < 200; attempt++) {
    if (signal?.aborted) throw new Error("Cancelled");
    const chess = new Chess();
    chess.clear();
    const put = (type: PieceSymbol, color: Color) => {
      for (;;) {
        const rank = type === "p" ? 2 + Math.floor(Math.random() * 5) : 1 + Math.floor(Math.random() * 8);
        const square = `${"abcdefgh"[Math.floor(Math.random() * 8)]}${rank}` as Square;
        if (!chess.get(square)) return chess.put({ type, color }, square);
      }
    };
    put("k", "w");
    put("k", "b");
    const extra = sets[Math.floor(Math.random() * sets.length)];
    extra.forEach((t) => put(t, "w"));
    if (extra.includes("r") && extra.includes("p")) put("r", "b");
    let fen: string;
    try {
      fen = new Chess(chess.fen()).fen();
    } catch {
      continue;
    }
    const check = validateLegalFen(fen);
    if (!check.ok || check.chess.isCheck() || check.chess.isGameOver()) continue;
    const made = await toExercise(fen, "Random endgame", signal);
    if (made) return made;
  }
  throw new Error("Could not generate a position. Try again.");
}

async function toExercise(fen: string, title: string, signal?: AbortSignal): Promise<Endgame | null> {
  const check = validateLegalFen(fen);
  if (!check.ok) throw new Error(`Illegal position: ${check.error}`);
  const chess = check.chess;
  const player = chess.turn();
  const { eval: ev } = await analyzePosition(chess.fen(), { depth: 18, movetime: 1200, signal });
  const score = userScore(ev, player);
  const goal = score > 400 ? "win" : score > -90 ? "draw" : null;
  if (!goal) return null;
  return { id: "custom", category: "Practice", title, fen: chess.fen(), player, goal, hint: "Use the Hint button for the engine's move.", explanation: `Stockfish rates this a ${goal === "win" ? "winning" : "balanced"} position for you (${formatEval(ev)}).` };
}

export default function EndgamesPage() {
  const toast = useToast();
  const [exercise, setExercise] = useState<Endgame>(ENDGAMES[0]);
  const [sans, setSans] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(false);
  const [best, setBest] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [custom, setCustom] = useState("");
  const [done, setDone] = useState<Set<string>>(new Set());
  const [attempt, setAttempt] = useState(0);
  const run = useRef(0);

  useEffect(() => {
    getJson<{ progress: { kind: string; itemId: string; completed: boolean }[] }>("/api/progress")
      .then((r) => setDone(new Set(r.progress.filter((p) => p.kind === "endgame" && p.completed).map((p) => p.itemId))))
      .catch((e) => toast(e instanceof Error ? `Could not load endgame progress: ${e.message}` : "Could not load endgame progress.", "error"));
    return () => disposeEngine("analysis");
  }, [toast]);

  const chess = useMemo(() => {
    const c = new Chess(exercise.fen);
    for (const s of sans) {
      try {
        c.move(s);
      } catch {
        break;
      }
    }
    return c;
  }, [exercise, sans]);
  const fen = chess.fen();
  const last = chess.history({ verbose: true }).at(-1) ?? null;
  const mine = chess.turn() === exercise.player;

  const choose = (e: Endgame) => {
    run.current++;
    setExercise(e);
    setSans([]);
    setOutcome(null);
    setHint(false);
    setBest(null);
    setError("");
    setBusy(false);
    setAttempt((n) => n + 1);
  };

  const conclude = (ok: boolean, text: string) => {
    setOutcome({ ok, text });
    play(ok ? "win" : "wrong");
    if (ok && exercise.id !== "custom") {
      setDone((d) => new Set(d).add(exercise.id));
      postJson("/api/progress", { kind: "endgame", itemId: exercise.id, completed: true, logTraining: true }).catch((e) =>
        toast(e instanceof Error ? `Endgame completed locally, but progress could not be saved: ${e.message}` : "Endgame completed locally, but progress could not be saved.", "error"),
      );
    }
  };

  // Judge the position after every move and let Stockfish reply.
  useEffect(() => {
    if (outcome) return;
    const id = run.current;
    const controller = new AbortController();
    const stale = () => controller.signal.aborted || id !== run.current;
    (async () => {
      if (chess.isGameOver()) {
        if (chess.isCheckmate()) conclude(chess.turn() !== exercise.player, chess.turn() !== exercise.player ? "Checkmate! Objective complete." : "You were checkmated.");
        else conclude(exercise.goal === "draw", exercise.goal === "draw" ? "Draw secured. Objective complete." : "That is a draw, but you needed to win.");
        return;
      }
      if (!sans.length && mine) return;
      setBusy(true);
      const r = await analyzePosition(fen, { ...STRONG, signal: controller.signal });
      if (stale() || r.cancelled) return;
      const score = userScore(r.eval, exercise.player);
      const promoted = sans.length > 0 && last?.promotion && last.color === exercise.player && score > 500;
      if (exercise.goal === "win" && sans.length && score < 150) return conclude(false, "The win has slipped away. Undo and try another move.");
      if (exercise.goal === "draw" && sans.length && score < -300) return conclude(false, "This position is now lost. Undo and try another move.");
      if (promoted) return conclude(true, "You promoted with a winning position. Objective complete.");
      if (exercise.goal === "draw" && sans.length >= 40 && score > -150) return conclude(true, "You held the position for 20 moves. Objective complete.");
      if (!mine && r.bestMove) {
        const check = validateLegalFen(fen);
        if (!check.ok) return;
        const next = applyLegalMove(check.chess, r.bestMove);
        if (next) setSans((s) => [...s, next.san]);
      }
      setBusy(false);
    })()
      .catch((e) => !stale() && setError(e instanceof Error ? e.message : "Engine error"))
      .finally(() => !stale() && setBusy(false));
    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, attempt]);

  const undo = () => {
    run.current++;
    const count = chess.turn() === exercise.player ? 2 : 1;
    setSans((s) => s.slice(0, Math.max(0, s.length - count)));
    setOutcome(null);
    setBest(null);
    setError("");
    setBusy(false);
  };

  const showMove = async () => {
    const id = run.current;
    try {
      const r = await analyzePosition(fen, STRONG);
      if (id === run.current && !r.cancelled) setBest(r.bestMove);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Engine error");
    }
  };

  const generate = async (make: () => Promise<Endgame | null>) => {
    setError("");
    setBusy(true);
    const id = ++run.current;
    try {
      const made = await make();
      if (id !== run.current) return;
      if (made) choose(made);
      else setError("Stockfish says the side to move is worse here. Pick a position that can be won or held.");
    } catch (e) {
      if (id === run.current) setError(e instanceof Error ? e.message : "Invalid position.");
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  const arrows: Arrow[] = best ? [{ uci: best, color: "#81b64c" }] : [];

  return (
    <BoardLayout
      board={
        <Board
          fen={fen}
          orientation={exercise.player}
          movable={outcome || busy ? null : exercise.player}
          onMove={(from, to, promotion) => {
            if (outcome || busy) return;
            const check = validateLegalFen(fen);
            if (!check.ok) return;
            const m = applyLegalMove(check.chess, `${from}${to}${promotion ?? ""}`);
            if (!m) return;
            setBest(null);
            setError("");
            setSans((s) => [...s, m.san]);
          }}
          lastMove={last}
          arrows={arrows}
        />
      }
      side={
        <>
          <div className="panel p-4">
            <p className="text-xs font-bold text-muted">{exercise.category}</p>
            <h1 className="text-xl font-extrabold">{exercise.title}</h1>
            <p className="mt-1 text-sm font-bold text-gold">Play {exercise.player === "w" ? "White" : "Black"} and {exercise.goal}</p>
            <Bubble tone={outcome ? (outcome.ok ? "success" : "danger") : busy ? "info" : "light"} live className="mt-3 text-sm font-bold">
              {outcome?.text ?? (busy ? "Stockfish is thinking…" : "Your move.")}
            </Bubble>
            {hint && <p className="text-sm mt-2">{exercise.hint}</p>}
            {(hint || outcome) && <p className="text-sm text-muted mt-2">{exercise.explanation}</p>}
            {error && <p className="text-sm text-danger mt-2" role="alert">{error}</p>}
            <div className="grid grid-cols-2 gap-2 mt-3">
              <button className="btn btn-gray" onClick={() => setHint(!hint)}><span className="inline-flex items-center gap-2">{Icons.hint(16)}Hint</span></button>
              <button className="btn btn-gray" disabled={!!outcome || busy} onClick={showMove}>Show move</button>
              <button className="btn btn-gray" disabled={!sans.some((_, i) => (i % 2 === 0) === (new Chess(exercise.fen).turn() === exercise.player))} onClick={undo}><span className="inline-flex items-center gap-2">{Icons.undo(16)}Undo</span></button>
              <button className="btn btn-gray" onClick={() => choose({ ...exercise })}>Restart</button>
            </div>
            <Link className="block text-center text-sm text-gold font-bold mt-3" href={`/analysis?fen=${encodeURIComponent(fen)}`}>Open in analysis</Link>
          </div>
          <div className="panel p-3 max-h-[45vh] overflow-y-auto">
            {CATEGORIES.map((cat) => (
              <div key={cat} className="mb-2">
                <p className="flex justify-between text-xs font-bold text-muted px-2 mb-1"><span>{cat}</span><span>{ENDGAMES.filter((e) => e.category === cat && done.has(e.id)).length}/{ENDGAMES.filter((e) => e.category === cat).length}</span></p>
                <div className="px-2 mb-1"><Progress value={ENDGAMES.filter((e) => e.category === cat && done.has(e.id)).length} max={ENDGAMES.filter((e) => e.category === cat).length} label={cat} /></div>
                {ENDGAMES.filter((e) => e.category === cat).map((e) => (
                  <button key={e.id} onClick={() => choose(e)} className={`flex w-full justify-between rounded px-2 py-1.5 text-left text-sm font-bold ${exercise.id === e.id ? "bg-panel3" : "hover:bg-panel2"}`}>
                    {e.title}
                    <span className="text-gold">{done.has(e.id) ? "✓" : ""}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="panel p-3 space-y-2">
            <button className="btn btn-gold w-full" disabled={busy} onClick={() => generate(() => randomEndgame())}><span className="inline-flex items-center gap-2">{Icons.dice(16)}Random endgame</span></button>
            <div className="flex gap-2">
              <input className="input font-mono" placeholder="Custom position (FEN)" aria-label="Custom position FEN" value={custom} onChange={(e) => setCustom(e.target.value)} />
              <button
                className="btn btn-gray"
                disabled={busy || !custom.trim()}
                onClick={() =>
                  generate(() => {
                    const check = validateLegalFen(custom.trim());
                    if (!check.ok) throw new Error(`Illegal FEN: ${check.error}`);
                    return toExercise(check.chess.fen(), "Custom practice");
                  })
                }
              >
                Play
              </button>
            </div>
            <p className="text-xs text-muted">Build a custom position in <Link href="/analysis" className="underline">Analysis</Link> and copy its FEN.</p>
          </div>
        </>
      }
    />
  );
}
