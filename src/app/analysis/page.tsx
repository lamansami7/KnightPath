"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Chess, validateFen } from "chess.js";
import Board, { Piece, type Arrow } from "@/components/Board";
import { BoardLayout, Chips, San } from "@/components/ui";
import { useAccount } from "@/components/account";
import { analyzePosition, formatEval, getEngine, winChance, type Analysis } from "@/lib/chess/engine";

/** Engine effort presets; deeper searches are slower, especially on Chromebooks. */
const SPEEDS = { fast: { depth: 12, movetime: 400 }, standard: { depth: 16, movetime: 1000 }, deep: { depth: 20, movetime: 2500 } } as const;
type Speed = keyof typeof SPEEDS;
import { START_FEN, lineToSan, replayPgn } from "@/lib/chess/pgn";
import { deleteJson, getJson, postJson } from "@/lib/api-client";

interface Saved { id: string; name: string; fen: string }

function fromSquares(squares: Record<string, string>, turn: string): string {
  const rows = [8, 7, 6, 5, 4, 3, 2, 1].map((r) => {
    let row = "";
    let empty = 0;
    for (const f of "abcdefgh") {
      const p = squares[`${f}${r}`];
      if (!p) empty++;
      else {
        row += (empty || "") + p;
        empty = 0;
      }
    }
    return row + (empty || "");
  });
  const castling = [["e1", "h1", "K"], ["e1", "a1", "Q"], ["e8", "h8", "k"], ["e8", "a8", "q"]]
    .filter(([k, r, c]) => squares[k] === (c === c.toUpperCase() ? "K" : "k") && squares[r] === (c === c.toUpperCase() ? "R" : "r"))
    .map((x) => x[2])
    .join("");
  return `${rows.join("/")} ${turn} ${castling || "-"} - 0 1`;
}

function toSquares(fen: string) {
  const out: Record<string, string> = {};
  fen.split(" ")[0].split("/").forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else out[`${"abcdefgh"[f++]}${8 - i}`] = ch;
    }
  });
  return out;
}

function Analyzer() {
  const { user, ready } = useAccount();
  const signedIn = !!user && !user.isAnonymous;
  const param = useSearchParams().get("fen");
  const [root, setRoot] = useState(() => (param && validateFen(param).ok ? param : START_FEN));
  const [line, setLine] = useState<{ fen: string; san: string; from: string; to: string }[]>([]);
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<(Analysis & { fen: string; speed: Speed }) | null>(null);
  const [threat, setThreat] = useState<string | null>(null);
  const [threatBusy, setThreatBusy] = useState(false);
  const [flip, setFlip] = useState(false);
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const [turn, setTurn] = useState("w");
  const [brush, setBrush] = useState("P");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Saved[]>([]);
  const [name, setName] = useState("");
  const [speed, setSpeed] = useState<Speed>("standard");
  const [stopped, setStopped] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const threatAbort = useRef<AbortController | null>(null);

  const current = index ? line[index - 1] : null;
  const fen = editing ? fromSquares(editing, turn) : (current?.fen ?? root);
  const posStatus = useMemo(() => {
    try {
      const c = new Chess(fen);
      const side = c.turn() === "w" ? "White" : "Black";
      if (c.isCheckmate()) return `Checkmate · ${c.turn() === "w" ? "Black" : "White"} wins`;
      if (c.isStalemate()) return "Stalemate · Draw";
      if (c.isDraw()) return "Draw position";
      if (c.isCheck()) return `${side} to move · In check`;
      return `${side} to move`;
    } catch {
      return editing ? "Editing position" : "Invalid position";
    }
  }, [fen, editing]);
  const rootTurn = useMemo(() => {
    try {
      return new Chess(root).turn() === "w";
    } catch {
      return true;
    }
  }, [root]);

  useEffect(() => {
    if (!ready || !signedIn) return;
    getJson<{ positions: Saved[] }>("/api/positions").then((r) => setSaved(r.positions)).catch(() => {});
  }, [ready, signedIn]);

  const [seen, setSeen] = useState(fen);
  if (seen !== fen) {
    setSeen(fen);
    setThreat(null);
    setThreatBusy(false);
    setError("");
  }

  useEffect(() => {
    return () => threatAbort.current?.abort();
  }, [fen]);

  useEffect(() => {
    if (editing || stopped) return;
    const controller = new AbortController();
    const { depth, movetime } = SPEEDS[speed];
    analyzePosition(fen, { depth, movetime, multipv: 3, signal: controller.signal, engine: "analysis" })
      .then((r) => {
        if (controller.signal.aborted) return;
        setError("");
        setResult({ ...r, fen, speed });
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        setError(e instanceof Error ? e.message : "The engine could not analyse this position.");
      });
    return () => {
      controller.abort();
    };
  }, [fen, editing, speed, stopped, retryNonce]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
      else if (e.key === "ArrowRight") setIndex((i) => Math.min(line.length, i + 1));
      else if (e.key === "f") setFlip((f) => !f);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [line.length]);

  const load = (next: string) => {
    setRoot(next);
    setLine([]);
    setIndex(0);
    setEditing(null);
    setError("");
  };

  const loadText = () => {
    const value = text.trim();
    if (validateFen(value).ok) return load(value);
    const replay = replayPgn(value);
    if (!replay) return setError("That is neither a valid FEN nor a readable PGN.");
    setRoot(replay.fens[0]);
    setLine(replay.moves.map((m, i) => ({ fen: replay.fens[i + 1], san: m.san, from: m.from, to: m.to })));
    setIndex(replay.moves.length);
    setEditing(null);
    setError("");
  };

  const onMove = (from: string, to: string, promotion?: string) => {
    try {
      const c = new Chess(fen);
      const m = c.move({ from, to, promotion });
      setLine([...line.slice(0, index), { fen: c.fen(), san: m.san, from, to }]);
      setIndex(index + 1);
    } catch {
      // Ignore illegal moves safely.
    }
  };

  const finishEditing = () => {
    const check = validateFen(fen);
    if (!check.ok) return setError(`Illegal position: ${check.error}`);
    const flipped = fen.replace(turn === "w" ? " w " : " b ", turn === "w" ? " b " : " w ");
    if (validateFen(flipped).ok && new Chess(flipped).isCheck()) return setError("Illegal position: the side that just moved is in check.");
    load(fen);
  };

  const findThreat = async () => {
    const parts = fen.split(" ");
    parts[1] = parts[1] === "w" ? "b" : "w";
    parts[3] = "-";
    threatAbort.current?.abort();
    const controller = new AbortController();
    threatAbort.current = controller;
    setThreatBusy(true);
    try {
      if (new Chess(fen).isCheck()) return setError("The side to move is in check, which is the threat.");
      const r = await analyzePosition(parts.join(" "), { depth: 14, movetime: 700, engine: "analysis", signal: controller.signal });
      if (!controller.signal.aborted) setThreat(r.bestMove);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "No threat found.");
    } finally {
      if (threatAbort.current === controller) setThreatBusy(false);
    }
  };

  const save = async () => {
    if (!signedIn) return setError("Sign in to save positions to your account.");
    try {
      const r = await postJson<{ position: Saved }>("/api/positions", { name: name || undefined, fen });
      setSaved([r.position, ...saved]);
      setName("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  };

  const fresh = result?.fen === fen ? result : null;
  const staleSpeed = !!fresh && fresh.speed !== speed;
  const analyzing = !editing && !stopped && !error && (!fresh || staleSpeed);
  const visibleSaved = signedIn ? saved : [];
  const evalBarEval = editing ? null : fresh?.eval ?? null;
  const whiteShare = evalBarEval ? (evalBarEval.mate != null ? winChance(evalBarEval) : Math.max(3, Math.min(97, winChance(evalBarEval)))) : 50;
  const bar = !editing ? (
    <div className={`w-6 shrink-0 rounded-[3px] overflow-hidden bg-[#403d39] flex ${flip ? "flex-col" : "flex-col-reverse"} relative`} aria-label={evalBarEval ? `Evaluation ${formatEval(evalBarEval)}` : "Evaluation pending"}>
      <div className="bg-[#f9f9f9] transition-all duration-500 ease-out" style={{ height: `${whiteShare}%` }} />
      {evalBarEval && (
        <span className={`absolute inset-x-0 text-center text-[9px] font-extrabold tabular-nums ${(evalBarEval.cp >= 0) === !flip ? "bottom-1" : "top-1"} ${evalBarEval.cp >= 0 ? "text-black" : "text-white"}`}>
          {formatEval(evalBarEval).replace(/^\+/, "").replace(/(\.\d)\d$/, "$1")}
        </span>
      )}
    </div>
  ) : undefined;
  const arrows: Arrow[] = editing ? [] : threat ? [{ uci: threat, color: "#fa412d" }] : fresh?.bestMove ? [{ uci: fresh.bestMove, color: "#81b64c" }] : [];

  return (
    <BoardLayout
      bar={bar}
      board={
        <Board
          fen={fen}
          orientation={flip ? "b" : "w"}
          movable={editing ? null : "both"}
          onMove={onMove}
          lastMove={current}
          arrows={arrows}
          onSquare={editing ? (square) => {
            const next = { ...editing };
            if (brush === "x" || next[square] === brush) delete next[square];
            else next[square] = brush;
            setEditing(next);
          } : undefined}
        />
      }
      side={
        <>
          <div className="panel p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-xl font-extrabold">Analysis board</h1>
              <span className="rounded-md bg-panel2 border border-line px-2 py-0.5 text-[11px] font-bold text-muted">{posStatus}</span>
            </div>
            {editing ? (
              <>
                <p className="text-sm text-muted">Pick a piece, then click squares.</p>
                <div className="grid grid-cols-7 gap-1 mt-2">
                  {["K", "Q", "R", "B", "N", "P", "x", "k", "q", "r", "b", "n", "p"].map((p) => (
                    <button key={p} onClick={() => setBrush(p)} aria-label={p === "x" ? "Erase" : p} className={`aspect-square rounded bg-panel3 border-2 ${brush === p ? "border-gold" : "border-transparent"}`}>
                      {p === "x" ? "🗑" : <Piece code={`${p === p.toUpperCase() ? "w" : "b"}${p.toUpperCase()}`} className="w-full h-full" />}
                    </button>
                  ))}
                </div>
                <select className="input mt-3" value={turn} onChange={(e) => setTurn(e.target.value)}>
                  <option value="w">White to move</option>
                  <option value="b">Black to move</option>
                </select>
                <div className="grid grid-cols-3 gap-2 mt-3">
                  <button className="btn btn-gray" onClick={() => setEditing({})}>Clear</button>
                  <button className="btn btn-gray" onClick={() => { setEditing(null); setError(""); }}>Cancel</button>
                  <button className="btn btn-gold" onClick={finishEditing}>Done</button>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <p className="text-3xl font-extrabold tabular-nums">
                    {fresh ? formatEval(fresh.eval) : error ? "—" : "…"}
                  </p>
                  <span className="flex items-center gap-1.5 text-xs font-bold text-muted" aria-live="polite">
                    {analyzing && !stopped && <span className="w-2.5 h-2.5 rounded-full border-2 border-gold border-t-transparent animate-spin" aria-hidden="true" />}
                    {error
                      ? "Engine error"
                      : stopped
                        ? "Engine paused"
                        : analyzing && staleSpeed
                          ? `Re-analyzing (${speed})…`
                          : analyzing
                            ? "Stockfish is thinking…"
                            : fresh?.depth
                              ? `Stockfish depth ${fresh.depth}`
                              : fresh
                                ? "Game over"
                                : "Waiting for engine"}
                  </span>
                </div>
                {error && !editing && (
                  <button className="btn btn-gray" onClick={() => { setError(""); setStopped(false); setRetryNonce((n) => n + 1); }}>↻ Retry engine</button>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Chips value={speed} onChange={(s) => { setSpeed(s); setStopped(false); }} options={[["fast", "Fast"], ["standard", "Standard"], ["deep", "Deep"]] as const} />
                  {stopped ? (
                    <button className="btn btn-gold !py-1.5" onClick={() => setStopped(false)}>Resume</button>
                  ) : (
                    <button className="btn btn-gray !py-1.5" onClick={() => { getEngine("analysis").stop(); setStopped(true); }}>Stop</button>
                  )}
                </div>
                <div className="space-y-0.5 rounded-lg bg-panel2/60 p-1.5 border border-line/60">
                  {fresh?.lines.length ? fresh.lines.map((l, i) => (
                    <button key={`${i}-${l.pv[0] ?? ""}`} className="flex w-full gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-panel3 transition-colors" onClick={() => { const u = l.pv[0]; if (u) onMove(u.slice(0, 2), u.slice(2, 4), u[4]); }}>
                      <b className="w-14 shrink-0 tabular-nums text-gold">{formatEval(l.eval)}</b>
                      <span className="truncate text-muted">{lineToSan(fen, l.pv, 8).join(" ")}</span>
                    </button>
                  )) : (
                    <p className="px-2 py-1.5 text-xs text-muted">
                      {error ? "No engine lines available." : stopped ? "Resume the engine to calculate top lines." : fresh ? "Terminal position — no further moves." : "Calculating candidate lines…"}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  <button className="btn btn-gray !px-0" onClick={() => setIndex(0)} disabled={!index} aria-label="First move" title="Start">⏮</button>
                  <button className="btn btn-gray !px-0" onClick={() => setIndex(Math.max(0, index - 1))} disabled={!index} aria-label="Previous move" title="Back (←)">◀</button>
                  <button className="btn btn-gray !px-0" onClick={() => setIndex(Math.min(line.length, index + 1))} disabled={index >= line.length} aria-label="Next move" title="Forward (→)">▶</button>
                  <button className="btn btn-gray !px-0" onClick={() => setIndex(line.length)} disabled={index >= line.length} aria-label="Last move" title="Latest">⏭</button>
                  <button className="btn btn-gray !px-0" onClick={() => setFlip(!flip)} aria-label="Flip board" title="Flip (F)">⇅</button>
                  <button className={`btn !px-0 text-xs ${threat ? "btn-gold" : "btn-gray"}`} disabled={threatBusy} onClick={() => (threat ? setThreat(null) : findThreat())} title="Show opponent's threat">{threatBusy ? "…" : threat ? "Hide" : "Threat"}</button>
                </div>
                {line.length > 0 && (
                  <div className="max-h-36 overflow-y-auto rounded-lg bg-panel2/50 p-2 text-sm font-bold flex flex-wrap gap-x-1 gap-y-0.5">
                    {line.map((m, i) => {
                      const whiteMove = rootTurn ? i % 2 === 0 : i % 2 === 1;
                      const moveNo = rootTurn ? Math.floor(i / 2) + 1 : Math.floor((i + 1) / 2) + 1;
                      return (
                        <span key={i} className="inline-flex items-center gap-0.5">
                          {(whiteMove || i === 0) && <span className="text-muted font-normal text-xs ml-1">{moveNo}.{whiteMove ? "" : "…"}</span>}
                          <button onClick={() => setIndex(i + 1)} className={`rounded px-1.5 py-0.5 ${index === i + 1 ? "bg-panel3 text-gold" : "hover:bg-panel3/60"}`}>
                            <San san={m.san} color={whiteMove ? "w" : "b"} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn btn-gray" onClick={() => { setEditing(toSquares(fen)); setTurn(fen.split(" ")[1]); }}>✎ Set up board</button>
                  <button className="btn btn-gray" onClick={() => load(START_FEN)}>Reset</button>
                </div>
                <p className="text-[11px] text-muted">Tip: ← / → navigate moves · F flips the board · Standard is tuned for Chromebooks.</p>
              </>
            )}
            {error && <p className="text-sm text-danger" role="alert">{error}</p>}
          </div>
          <div className="panel p-4 space-y-2.5">
            <h2 className="text-sm font-extrabold">Load &amp; Save Position</h2>
            <textarea className="input font-mono text-xs" rows={2} placeholder="Paste a FEN or PGN…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Paste FEN or PGN" />
            <button className="btn btn-gray w-full" onClick={loadText} disabled={!text.trim()}>Load position</button>
            <input className="input font-mono !text-xs" readOnly value={fen} onFocus={(e) => e.target.select()} aria-label="Current FEN" />
            {signedIn ? (
              <div className="flex gap-2">
                <input className="input" placeholder="Position name" value={name} onChange={(e) => setName(e.target.value)} />
                <button className="btn btn-gold" onClick={save}>Save</button>
              </div>
            ) : (
              <p className="text-xs text-muted">
                <Link href="/auth/signup?next=%2Fanalysis" className="text-gold font-bold hover:underline">Create a free account</Link> or <Link href="/auth/login?next=%2Fanalysis" className="text-gold font-bold hover:underline">log in</Link> to save positions.
              </p>
            )}
            {visibleSaved.map((p) => (
              <div key={p.id} className="flex justify-between items-center text-sm rounded-lg px-2 py-1 hover:bg-panel2">
                <button className="font-bold truncate hover:text-gold" onClick={() => load(p.fen)}>{p.name}</button>
                <button className="text-muted hover:text-danger px-1" aria-label="Delete position" onClick={() => deleteJson(`/api/positions?id=${p.id}`).then(() => setSaved((s) => s.filter((x) => x.id !== p.id))).catch((e) => setError(e.message))}>✕</button>
              </div>
            ))}
          </div>
        </>
      }
    />
  );
}

export default function AnalysisPage() {
  return (
    <Suspense>
      <Analyzer />
    </Suspense>
  );
}
