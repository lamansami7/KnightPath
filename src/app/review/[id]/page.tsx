"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Chess } from "chess.js";
import Board, { type Arrow, type Badge } from "@/components/Board";
import { BoardLayout, Captured, ClassIcon, Empty, PlayerStrip } from "@/components/ui";
import EngineLines from "@/components/review/EngineLines";
import MoveList from "@/components/review/MoveList";
import Summary from "@/components/review/Summary";
import { KEY_CLASSES } from "@/components/review/EvalGraph";
import { useToast } from "@/components/Toast";
import { annotatedPgn } from "@/lib/chess/export";
import { useAccount } from "@/components/account";
import { getJson, patchJson } from "@/lib/api-client";
import { replayPgn } from "@/lib/chess/pgn";
import { analyzePosition, formatEval, reviewWorkers, winChance, type Analysis, type Eval } from "@/lib/chess/engine";
import { BAD, CLASSES, countClasses, isReview, reviewGame, type Classification, type Review, type ReviewMove } from "@/lib/chess/review";
import { play } from "@/lib/sound";
import { usePrefs } from "@/lib/prefs";
import type { GameRow } from "@/lib/types";

const SPEEDS = { fast: { depth: 12, movetime: 300 }, standard: { depth: 16, movetime: 900 }, deep: { depth: 20, movetime: 3000 } };
type Speed = keyof typeof SPEEDS;
const PHRASE: Record<Classification, string> = {
  brilliant: "is brilliant!!",
  great: "is a great move!",
  best: "is best",
  excellent: "is excellent",
  good: "is good",
  book: "is a book move",
  forced: "was forced",
  inaccuracy: "is an inaccuracy",
  mistake: "is a mistake",
  miss: "is a miss",
  blunder: "is a blunder",
};

function say(text: string) {
  if (typeof speechSynthesis === "undefined") return;
  speechSynthesis.cancel();
  // Spell out notation so it is pronounced sensibly.
  const spoken = text.replace(/O-O-O/g, "castles queenside").replace(/O-O/g, "castles").replace(/\b([KQRBN])([a-h]?)x?([a-h][1-8])/g, (m, p: string, _f, sq: string) => `${({ K: "king", Q: "queen", R: "rook", B: "bishop", N: "knight" } as Record<string, string>)[p]} ${m.includes("x") ? "takes " : ""}${sq}`).replace(/\+/g, " check").replace(/#/g, " mate");
  speechSynthesis.speak(new SpeechSynthesisUtterance(spoken));
}

function headline(review: Review, side: "w" | "b", result: string) {
  const c = countClasses(review, side);
  const acc = side === "w" ? review.accuracyWhite : review.accuracyBlack;
  const won = (result === "1-0" && side === "w") || (result === "0-1" && side === "b");
  if (c.brilliant) return "You found a brilliant move in this game. Let's look at it!";
  if (acc >= 90) return "Superb play. Very few chances went begging.";
  if (!c.blunder && !c.mistake) return "A clean game with no serious errors.";
  if (won) return `You won! There ${c.blunder + c.mistake === 1 ? "is one moment" : "are a few moments"} that could cost you against stronger players.`;
  return `This one hinged on ${c.blunder ? `${c.blunder} blunder${c.blunder > 1 ? "s" : ""}` : "a few mistakes"}. Let's fix them.`;
}

interface Line {
  fens: string[];
  moves: { from: string; to: string; san: string }[];
  i: number;
  title: string;
}

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const { bump, user } = useAccount();
  const prefs = usePrefs();
  const [game, setGame] = useState<GameRow | null>(null);
  const [loadError, setLoadError] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; index: number; evals: (Eval | undefined)[] } | null>(null);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState("");
  const [speed, setSpeed] = useState<Speed>("standard");
  const [ply, setPly] = useState(0);
  const [tab, setTab] = useState<"summary" | "moves">("summary");
  const [flip, setFlip] = useState(false);
  const [auto, setAuto] = useState(false);
  const [showBest, setShowBest] = useState(false);
  const [compare, setCompare] = useState(false);
  const [engine, setEngine] = useState(false);
  const toast = useToast();
  const [line, setLine] = useState<Line | null>(null);
  const [retry, setRetry] = useState<{ message: string; solved: boolean; fen?: string; last?: { from: string; to: string } } | null>(null);
  const [variation, setVariation] = useState<{ fen: string; sans: string[]; last: { from: string; to: string }; eval?: Eval; best?: string | null } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const movesRef = useRef<HTMLDivElement>(null);
  /** Every position the engine has truly finished, kept so a paused/failed
   *  review can resume where it stopped instead of starting over. */
  const analysesRef = useRef<(Analysis | undefined)[]>([]);

  const replay = useMemo(() => (game ? replayPgn(game.pgn) : null), [game]);
  const total = replay?.moves.length ?? 0;

  const run = useCallback(
    async (target: GameRow, s: Speed, resume = false) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setError("");
      setPaused(false);
      setReview(null);
      setPly(0);
      setTab("summary");
      if (!resume) analysesRef.current = [];
      const resumeFrom = resume ? [...analysesRef.current] : undefined;
      const totalPositions = replayPgn(target.pgn)?.fens.length ?? 1;
      const evals: (Eval | undefined)[] = (resumeFrom ?? []).map((a) => a?.eval);
      const alreadyDone = evals.filter(Boolean).length;
      setProgress({ done: alreadyDone, total: totalPositions, index: Math.max(0, evals.length - 1), evals: [...evals] });
      try {
        const result = await reviewGame(target.pgn, {
          ...SPEEDS[s],
          signal: controller.signal,
          resume: resumeFrom,
          onProgress: (done, all, index, ev, analysis) => {
            if (controller.signal.aborted) return;
            analysesRef.current[index] = analysis;
            evals[index] = ev;
            setProgress({ done, total: all, index, evals: [...evals] });
          },
        });
        if (controller.signal.aborted) return;
        analysesRef.current = [];
        setReview(result);
        setProgress(null);
        setPly(0);
        play("win");
        try {
          await patchJson(`/api/games/${target.id}`, { analysis: result, accuracyWhite: result.accuracyWhite, accuracyBlack: result.accuracyBlack });
          bump();
        } catch (e) {
          // The analysis is real and on screen; only the save failed. Offer a
          // save-retry below instead of forcing a full re-analysis.
          setError(`Review finished but could not be saved (${e instanceof Error ? e.message : "network error"}). It is shown below — retry saving, or it will be lost when you leave.`);
        }
      } catch (e) {
        if (controller.signal.aborted) {
          // Paused (or leaving): keep every finished position for Resume.
          setPaused(true);
          return;
        }
        setError(
          (e instanceof Error ? e.message : "Analysis failed.") +
            (analysesRef.current.some(Boolean) ? " Positions analysed so far are kept — Resume will continue from there." : ""),
        );
        setPaused(true);
      }
    },
    [bump],
  );

  const retrySave = useCallback(async () => {
    if (!review || !game) return;
    setError("");
    try {
      await patchJson(`/api/games/${game.id}`, { analysis: review, accuracyWhite: review.accuracyWhite, accuracyBlack: review.accuracyBlack });
      bump();
      toast("Review saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the review.");
    }
  }, [review, game, bump, toast]);

  useEffect(() => {
    getJson<{ game: GameRow }>(`/api/games/${id}`)
      .then(({ game }) => {
        setGame(game);
        if (isReview(game.analysis)) {
          setReview(game.analysis);
          // Links from the training page open a specific move.
          const wanted = Number(new URLSearchParams(window.location.search).get("ply"));
          if (wanted > 0 && wanted <= game.analysis.moves.length) {
            setPly(wanted);
            setTab("moves");
          }
        } else void run(game, "standard");
      })
      .catch((e) => setLoadError(e.message));
    return () => {
      abort.current?.abort();
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    };
  }, [id, run]);

  const go = useCallback(
    (n: number) => {
      setPly(Math.max(0, Math.min(total, n)));
      setShowBest(false);
      setCompare(false);
      setRetry(null);
      setVariation(null);
      setLine(null);
    },
    [total],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "SELECT") return;
      if (e.key === "ArrowRight") go(ply + 1);
      else if (e.key === "ArrowLeft") go(ply - 1);
      else if (e.key === "ArrowUp") go(0);
      else if (e.key === "ArrowDown") go(total);
      else return;
      setAuto(false);
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ply, go, total]);

  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => (ply >= total ? setAuto(false) : go(ply + 1)), ply >= total ? 0 : 1100);
    return () => clearTimeout(t);
  }, [auto, ply, total, go]);

  useEffect(() => {
    if (!line || line.i >= line.moves.length) return;
    const t = setTimeout(() => setLine((l) => (l ? { ...l, i: l.i + 1 } : l)), line.i === 0 ? 450 : 950);
    return () => clearTimeout(t);
  }, [line]);

  useEffect(() => {
    const box = movesRef.current;
    const row = box?.querySelector<HTMLElement>(`[data-ply="${ply}"]`);
    if (box && row) box.scrollTo({ top: row.offsetTop - box.offsetTop - box.clientHeight / 2, behavior: "smooth" });
  }, [ply, tab]);

  const move: ReviewMove | null = review && ply > 0 ? review.moves[ply - 1] : null;

  useEffect(() => {
    if (prefs.speak && move && !auto) say(`${move.san} ${PHRASE[move.cls]}. ${move.text}`);
  }, [ply, prefs.speak]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loadError) return <Empty icon="⚠️" title={loadError} href="/games" action="Back to My Games" />;
  if (!game) return <div className="panel h-96 animate-pulse" />;
  if (!replay) return <Empty icon="⚠️" title="This game has no readable moves." href="/games" action="Back to My Games" />;

  const userSide = game.userColor === "b" ? "b" : "w";
  const orientation = flip ? (userSide === "w" ? "b" : "w") : userSide;
  const lastEval = progress ? progress.evals[progress.index] : null;
  const currentEval: Eval | null = progress ? (lastEval ?? null) : (variation?.eval ?? (review ? (ply === 0 ? review.moves[0].before : review.moves[ply - 1].after) : null));

  // What the board shows depends on the mode.
  let fen = replay.fens[ply];
  let last: { from: string; to: string } | null = ply > 0 ? replay.moves[ply - 1] : null;
  let arrows: Arrow[] = [];
  let badge: Badge | null = move && last ? { square: last.to, cls: move.cls } : null;
  if (progress) {
    fen = replay.fens[progress.index];
    last = progress.index > 0 ? replay.moves[progress.index - 1] : null;
    badge = null;
  } else if (line) {
    fen = line.fens[line.i];
    last = line.i > 0 ? line.moves[line.i - 1] : null;
    badge = null;
  } else if (variation) {
    fen = variation.fen;
    last = variation.last;
    badge = null;
    if (variation.best) arrows = [{ uci: variation.best, color: "#81b64c" }];
  } else if (retry && move) {
    fen = retry.fen ?? replay.fens[ply - 1];
    last = retry.last ?? (ply > 1 ? replay.moves[ply - 2] : null);
    badge = retry.solved && retry.last ? { square: retry.last.to, cls: "best" } : null;
  } else if (compare && move?.bestUci) {
    fen = replay.fens[ply - 1];
    last = ply > 1 ? replay.moves[ply - 2] : null;
    arrows = [{ uci: move.uci, color: "#f5a623" }, { uci: move.bestUci, color: "#81b64c" }];
    badge = null;
  } else if (showBest && move?.bestUci) {
    fen = replay.fens[ply - 1];
    last = ply > 1 ? replay.moves[ply - 2] : null;
    arrows = [{ uci: move.bestUci, color: "#81b64c" }];
    badge = null;
  } else if (move && BAD.includes(move.cls) && move.replyUci) {
    arrows = [{ uci: move.replyUci, color: "#fa412d" }];
  }

  const showLine = (from: string, sans: string[], title: string) => {
    const chess = new Chess(from);
    const fens = [from];
    const moves = sans.map((s) => {
      const m = chess.move(s);
      fens.push(chess.fen());
      return { from: m.from, to: m.to, san: m.san };
    });
    setShowBest(false);
    setRetry(null);
    setVariation(null);
    setLine({ fens, moves, i: 0, title });
  };

  const onMove = async (from: string, to: string, promotion?: string) => {
    const chess = new Chess(fen);
    const made = chess.move({ from, to, promotion });
    const uci = from + to + (promotion ?? "");
    if (retry && move) {
      if (retry.solved) return;
      const next = { fen: chess.fen(), last: { from, to } };
      if (uci === move.bestUci || chess.isCheckmate()) {
        setRetry({ ...next, solved: true, message: `${made.san} is correct!` });
        setTimeout(() => play("win"), 150);
        return;
      }
      setRetry({ ...next, solved: false, message: `Checking ${made.san}…` });
      try {
        const res = await analyzePosition(chess.fen(), { depth: 16, movetime: 900 });
        const chance = (e: Eval) => (move.color === "w" ? winChance(e) : 100 - winChance(e));
        if (chance(move.before) - chance(res.eval) < 3) {
          setRetry({ ...next, solved: true, message: `${made.san} works just as well. Nice!` });
          play("win");
        } else {
          setRetry({ solved: false, message: `${made.san} is not strong enough. Try again.` });
          play("wrong");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Engine error");
      }
      return;
    }
    const explore = { fen: chess.fen(), sans: [...(variation?.sans ?? []), made.san], last: { from, to } };
    setShowBest(false);
    setLine(null);
    setVariation(explore);
    try {
      const res = await analyzePosition(explore.fen, { depth: 16, movetime: 900 });
      setVariation((v) => (v?.fen === explore.fen ? { ...explore, eval: res.eval, best: res.bestMove } : v));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Engine error");
    }
  };

  const keyMoments = review?.moves.filter((m) => KEY_CLASSES.includes(m.cls) && (!game.userColor || m.color === game.userColor)) ?? [];
  const nextKey = () => {
    const found = keyMoments.find((m) => m.ply > ply);
    go(found ? found.ply : ply + 1);
    setTab("moves");
  };
  const jumpTo = (color: "w" | "b", cls: Classification) => {
    const list = review!.moves.filter((m) => m.color === color && m.cls === cls);
    if (!list.length) return;
    go((list.find((m) => m.ply > ply) ?? list[0]).ply);
    setTab("moves");
  };

  const whiteShare = currentEval ? (currentEval.mate != null ? winChance(currentEval) : Math.max(3, Math.min(97, winChance(currentEval)))) : 50;
  const bar = (
    <div className={`w-6 shrink-0 rounded-[3px] overflow-hidden bg-[#403d39] flex ${orientation === "w" ? "flex-col-reverse" : "flex-col"} relative`}>
      <div className="bg-[#f9f9f9] transition-all duration-700 ease-out" style={{ height: `${whiteShare}%` }} />
      {currentEval && (
        <span className={`absolute inset-x-0 text-center text-[9px] font-extrabold ${(currentEval.cp >= 0) === (orientation === "w") ? "bottom-1" : "top-1"} ${currentEval.cp >= 0 ? "text-black" : "text-white"}`}>
          {formatEval(currentEval).replace(/^\+/, "").replace(/(\.\d)\d$/, "$1")}
        </span>
      )}
    </div>
  );

  const isUser = (color: "w" | "b") => color === game.userColor;
  const avatar = (color: "w" | "b") => (isUser(color) ? (user?.avatar ?? null) : null);
  const name = (color: "w" | "b") => (color === "w" ? game.whiteName : game.blackName) ?? "?";
  const strip = (color: "w" | "b") => (
    <PlayerStrip
      name={name(color)}
      rating={color === "w" ? game.whiteRating : game.blackRating}
      avatar={avatar(color)}
      extra={<Captured fen={fen} color={color} />}
      right={review && <span className="rounded bg-panel px-2 py-1 text-sm font-extrabold">{color === "w" ? review.accuracyWhite : review.accuracyBlack}%</span>}
    />
  );

  const copyFen = () =>
    navigator.clipboard.writeText(fen).then(() => toast("FEN copied to the clipboard."), () => toast(fen, "error"));
  const exportPgn = () => {
    const text = review ? annotatedPgn(game.pgn, review) : game.pgn;
    const url = URL.createObjectURL(new Blob([text], { type: "application/x-chess-pgn" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `knightpath-${game.whiteName}-vs-${game.blackName}.pgn`.replace(/[^\w.-]+/g, "_");
    link.click();
    URL.revokeObjectURL(url);
  };

  const tools = (
    <div className="grid grid-cols-4 gap-1.5 text-xs">
      <button className={`btn btn-gray !px-1 !py-2 ${engine ? "!text-gold" : ""}`} aria-pressed={engine} disabled={!!progress} onClick={() => setEngine(!engine)}>Engine lines</button>
      <button className="btn btn-gray !px-1 !py-2" onClick={copyFen}>Copy FEN</button>
      <button className="btn btn-gray !px-1 !py-2" onClick={exportPgn} disabled={!!progress}>Export PGN</button>
      <Link className="btn btn-gray !px-1 !py-2" href={`/analysis?fen=${encodeURIComponent(fen)}`}>Analyze</Link>
    </div>
  );

  const controls = (
    <div className="panel p-2 grid grid-cols-6 gap-1.5">
      {([["⏮", () => go(0), "First move"], ["◀", () => go(ply - 1), "Previous move"], [auto ? "⏸" : "⏯", () => { if (ply >= total) go(0); setAuto(!auto); }, "Autoplay"], ["▶", () => go(ply + 1), "Next move"], ["⏭", () => go(total), "Last move"], ["⇅", () => setFlip(!flip), "Flip board"]] as const).map(([icon, fn, label]) => (
        <button key={label} className="btn btn-gray !px-0" disabled={!!progress} onClick={() => { if (label !== "Autoplay") setAuto(false); fn(); }} title={label} aria-label={label}>{icon}</button>
      ))}
    </div>
  );

  const header = (
    <div className="panel px-4 py-3 flex items-center gap-2">
      <h1 className="text-lg font-extrabold flex-1">Game Review</h1>
      <select className="input !w-auto !py-1.5 !text-xs" value={speed} disabled={!!progress} onChange={(e) => { const s = e.target.value as Speed; setSpeed(s); void run(game, s); }} aria-label="Analysis strength">
        <option value="fast">Fast · depth 12</option>
        <option value="standard">Standard · depth 16</option>
        <option value="deep">Deep · depth 20</option>
      </select>
      <button className="text-muted hover:text-ink px-1 text-lg" disabled={!!progress} onClick={() => run(game, speed)} aria-label="Re-analyze" title="Analyze this game again">↻</button>
      <Link href="/games" className="text-muted hover:text-ink px-1" aria-label="Close review">✕</Link>
    </div>
  );

  const side = progress ? (
    <>
      {header}
      <div className="panel p-5 text-center pop">
        <p className="text-4xl font-black tabular-nums">{Math.round((progress.done / progress.total) * 100)}%</p>
        <p className="font-bold mt-1">{paused ? "Analysis paused" : "Stockfish is analyzing your game…"}</p>
        <p className="text-xs text-muted">{progress.done} of {progress.total} positions analysed{paused ? "" : ` · ${reviewWorkers()} engine${reviewWorkers() > 1 ? "s" : ""} working in parallel`}</p>
        <div className="mt-4 h-3 rounded-full bg-panel3 overflow-hidden" role="progressbar" aria-valuenow={Math.round((progress.done / progress.total) * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Analysis progress"><div className="h-full bg-green transition-all duration-300" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
        <div className="mt-4 flex items-end gap-px h-20 rounded bg-[#403d39] overflow-hidden">
          {replay.fens.map((_, i) => (
            <div key={i} className="flex-1 bg-[#f4f3f2] transition-all duration-500" style={{ height: progress.evals[i] ? `${winChance(progress.evals[i]!)}%` : "0%" }} />
          ))}
        </div>
        {error && <p className="text-sm text-danger mt-3" role="alert">{error}</p>}
        <p className="text-xs text-muted mt-3">Moves are rated once every position has been analysed. Pausing keeps the finished positions — Resume continues from {progress.done} of {progress.total}, it does not start over.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {paused ? (
            <>
              <button className="btn btn-gold" onClick={() => void run(game, speed, true)}>▶ Resume</button>
              <button className="btn btn-gray" onClick={() => { analysesRef.current = []; void run(game, speed); }}>↻ Restart</button>
            </>
          ) : (
            <>
              <button className="btn btn-gray" onClick={() => abort.current?.abort()}>⏸ Pause</button>
              <button className="btn btn-gray" onClick={() => { analysesRef.current = []; abort.current?.abort(); setProgress(null); setPaused(false); setError(""); }}>✕ Cancel</button>
            </>
          )}
        </div>
      </div>
    </>
  ) : (
    <>
      {header}
      {error && (
        <p className="panel p-3 text-sm text-danger" role="alert">
          {error}{" "}
          {review ? (
            <button className="underline font-bold" onClick={() => void retrySave()}>Retry saving</button>
          ) : (
            <button className="underline font-bold" onClick={() => void run(game, speed)}>Try again</button>
          )}
        </p>
      )}
      <details className="panel p-3 text-xs text-muted">
        <summary className="font-bold text-sm text-ink cursor-pointer">How moves are graded</summary>
        <p className="mt-1.5 leading-relaxed">
          Stockfish evaluates every position. Each move loses some winning chances (100% = winning, 0% = lost):
          under 2 points is <b className="text-ink">Excellent</b>, under 5 is <b className="text-ink">Good</b>, under 10 an{" "}
          <b className="text-ink">Inaccuracy</b>, 10–20 a <b className="text-ink">Mistake</b>, and 20+ a <b className="text-ink">Blunder</b>.
          Playing the engine&apos;s top move is <b className="text-ink">Best</b>; known opening moves are <b className="text-ink">Book</b>.
          Accuracy summarises those losses — it&apos;s KnightPath&apos;s estimate from your engine settings, not Chess.com&apos;s score.
        </p>
      </details>

      {line ? (
        <div className="panel p-4 pop">
          <p className="font-extrabold">{line.title}</p>
          <p className="mt-2 flex flex-wrap gap-1.5 text-sm font-bold">{line.moves.map((m, i) => <span key={i} className={`rounded px-1.5 py-0.5 ${i < line.i ? "bg-panel3" : "text-muted"}`}>{m.san}</span>)}</p>
          <div className="grid grid-cols-2 gap-2 mt-3">
            <button className="btn btn-gray" onClick={() => setLine({ ...line, i: 0 })}>↺ Replay</button>
            <button className="btn btn-gold" onClick={() => setLine(null)}>Back to game</button>
          </div>
        </div>
      ) : variation ? (
        <div className="panel p-4 pop">
          <p className="font-bold">Exploring: {variation.sans.join(" ")}</p>
          <p className="text-sm text-muted mt-1">{variation.eval ? `Evaluation ${formatEval(variation.eval)}. The green arrow is the best reply.` : "Evaluating…"}</p>
          <button className="btn btn-gold mt-3 w-full" onClick={() => setVariation(null)}>Back to game</button>
        </div>
      ) : move && tab === "moves" ? (
        <div className="panel p-3">
          <div className="flex gap-2 items-start">
            <span className="w-12 h-12 shrink-0 rounded-lg bg-panel3 p-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/pieces/neo/wN.svg" alt="" aria-hidden className="rounded bg-panel3 p-1" />
            </span>
            <div key={`${ply}${showBest}${!!retry}`} className="relative flex-1 rounded-xl rounded-tl-none bg-white text-[#262421] p-3 pop">
              <div className="flex items-center gap-2">
                <ClassIcon cls={retry ? "best" : move.cls} size={26} />
                <p className="font-extrabold flex-1">{retry ? "Find a better move" : showBest ? `Best was ${move.bestSan}` : `${move.san} ${PHRASE[move.cls]}`}</p>
                <span className={`rounded px-1.5 py-0.5 text-xs font-extrabold ${move.after.cp >= 0 ? "bg-[#eee] text-black" : "bg-[#403d39] text-white"}`}>{formatEval(move.after)}</span>
              </div>
              {compare && <p className="text-xs mt-2 font-bold"><span className="text-[#c77d06]">Orange: {move.san}</span> · <span className="text-[#4c7a26]">Green: {move.bestSan}</span></p>}
              <p className="text-sm mt-2 leading-relaxed">{retry ? retry.message || "Play your move on the board." : showBest ? `The line runs ${move.bestLine.join(" ")}.` : move.text}</p>
              {!retry && !showBest && BAD.includes(move.cls) && <p className="text-xs mt-2 text-[#6b6966]"><b>Next time:</b> {move.tip}</p>}
              <button className="absolute right-2 bottom-1 text-sm opacity-50 hover:opacity-100" onClick={() => say(`${move.san} ${PHRASE[move.cls]}. ${move.text}`)} aria-label="Read aloud">🔊</button>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-1.5 text-sm">
            <button className="btn btn-gray !px-1" disabled={!move.bestUci} onClick={() => { setRetry(null); setCompare(false); setShowBest(!showBest); }}>★ {showBest ? "Hide" : "Best"}</button>
            <button className="btn btn-gray !px-1" disabled={!move.bestUci} onClick={() => { setShowBest(false); setCompare(false); setRetry(retry ? null : { message: "", solved: false }); }}>↺ {retry ? "Stop" : "Retry"}</button>
            <button className="btn btn-gold !px-1" onClick={nextKey} disabled={ply >= total}>Next ➜</button>
            <button className={`btn btn-gray !px-1 ${compare ? "!text-gold" : ""}`} disabled={!move.bestUci || move.uci === move.bestUci} onClick={() => { setRetry(null); setShowBest(false); setCompare(!compare); }}>⇄ Compare</button>
            <button className="btn btn-gray !px-1 col-span-2" disabled={!(BAD.includes(move.cls) ? move.replyLine.length : move.bestLine.length)} onClick={() => (BAD.includes(move.cls) ? showLine(replay.fens[ply], move.replyLine, `How ${move.san} gets punished`) : showLine(replay.fens[ply - 1], move.bestLine, "Engine's main line"))}>
              ▶ {BAD.includes(move.cls) ? "Show what happens" : "Play the best line"}
            </button>
          </div>
          {BAD.includes(move.cls) && isUser(move.color) && <Link href="/training" className="block text-center text-sm text-gold font-bold mt-2">Practice mistakes like this →</Link>}
        </div>
      ) : review ? (
        <div className="panel p-3 flex gap-2 items-start rise">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pieces/neo/wN.svg" alt="" aria-hidden className="w-12 h-12 rounded-lg bg-panel3 p-1.5" />
          <p className="flex-1 rounded-xl rounded-tl-none bg-white text-[#262421] p-3 text-sm font-bold">{ply === 0 ? headline(review, userSide, game.result) : "Choose a move to see the coach's comments."}</p>
        </div>
      ) : null}

      {review && tab === "summary" && !line && !variation && (
        <button className="btn btn-gold btn-lg w-full" onClick={() => { go(1); setTab("moves"); }}>Start Review</button>
      )}
      {review && (
        <div className={`panel overflow-hidden flex flex-col ${tab === "moves" ? "lg:min-h-64 lg:!shrink" : ""}`}>
          <div className="grid grid-cols-2 text-sm font-bold shrink-0">
            {(["summary", "moves"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={`py-2 capitalize border-b-4 transition-colors ${tab === t ? "border-gold" : "border-transparent text-muted"}`}>{t}</button>
            ))}
          </div>
          {tab === "summary" ? (
            <Summary game={game} review={review} fens={replay.fens} ply={ply} keyMoments={keyMoments} onSelect={(n) => { go(n); setTab("moves"); }} onClass={jumpTo} />
          ) : (
            <MoveList boxRef={movesRef} replayMoves={replay.moves} review={review} ply={ply} go={go} />
          )}
        </div>
      )}
      {engine && <EngineLines fen={fen} onPlay={(uci) => void onMove(uci.slice(0, 2), uci.slice(2, 4), uci[4])} />}
      <div className="sticky bottom-0 z-10 space-y-1.5 bg-bg py-1">{controls}{tools}</div>
    </>
  );

  return (
    <BoardLayout
      top={strip(orientation === "w" ? "b" : "w")}
      bottom={strip(orientation)}
      bar={bar}
      board={<Board fen={fen} orientation={orientation} lastMove={last} arrows={arrows} badge={badge} movable={progress || line ? null : "both"} onMove={onMove} silent={!!progress} />}
      side={side}
    />
  );
}

