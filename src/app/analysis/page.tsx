"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Chess } from "chess.js";
import Board, { Piece, type Arrow } from "@/components/Board";
import { BoardLayout, San } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { Icons } from "@/components/icons";
import { analyzePosition, disposeEngine, formatEval, type Analysis } from "@/lib/chess/engine";
import { START_FEN, lineToSan, replayPgn } from "@/lib/chess/pgn";
import { applyLegalMove, validateLegalFen } from "@/lib/chess/rules";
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
  const boardPart = fen.split(" ")[0] ?? "";
  boardPart.split("/").forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else if (f < 8) out[`${"abcdefgh"[f++]}${8 - i}`] = ch;
    }
  });
  return out;
}

function Analyzer() {
  const toast = useToast();
  const param = useSearchParams().get("fen");
  const [root, setRoot] = useState(() => (param && validateLegalFen(param).ok ? param.trim() : START_FEN));
  const [line, setLine] = useState<{ fen: string; san: string; from: string; to: string }[]>([]);
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<(Analysis & { fen: string }) | null>(null);
  const [threat, setThreat] = useState<string | null>(null);
  const [flip, setFlip] = useState(false);
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const [turn, setTurn] = useState("w");
  const [brush, setBrush] = useState("P");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [name, setName] = useState("");

  const current = index ? line[index - 1] : null;
  const fen = editing ? fromSquares(editing, turn) : (current?.fen ?? root);
  const fenValidation = useMemo(() => (editing ? null : validateLegalFen(fen)), [fen, editing]);
  const fenError = fenValidation && !fenValidation.ok ? `Illegal position: ${fenValidation.error}` : "";
  const displayError = error || fenError;

  const rootTurn = useMemo<"w" | "b">(() => {
    const check = validateLegalFen(root);
    return check.ok ? check.chess.turn() : "w";
  }, [root]);

  useEffect(() => {
    getJson<{ positions: Saved[] }>("/api/positions")
      .then((r) => setSaved(r.positions))
      .catch((e) => toast(e instanceof Error ? `Could not load saved positions: ${e.message}` : "Could not load saved positions.", "error"));
    return () => disposeEngine("analysis");
  }, [toast]);

  const [seen, setSeen] = useState(fen);
  if (seen !== fen) {
    setSeen(fen);
    setThreat(null);
    setError("");
  }

  useEffect(() => {
    if (editing || !fenValidation?.ok) return;
    const controller = new AbortController();
    analyzePosition(fen, { depth: 18, movetime: 1500, multipv: 3, signal: controller.signal })
      .then((r) => {
        if (!controller.signal.aborted && !r.cancelled) setResult({ ...r, fen });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Engine error.");
      });
    return () => controller.abort();
  }, [fen, editing, fenValidation, retryTick]);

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
    const fenCheck = validateLegalFen(value);
    if (fenCheck.ok) return load(value);
    const replay = replayPgn(value);
    if (!replay) return setError(!value.includes("/") ? "That is neither a valid FEN nor a readable PGN." : `Illegal FEN: ${fenCheck.error}`);
    setRoot(replay.fens[0]);
    setLine(replay.moves.map((m, i) => ({ fen: replay.fens[i + 1], san: m.san, from: m.from, to: m.to })));
    setIndex(replay.moves.length);
    setEditing(null);
    setError("");
  };

  const onMove = (from: string, to: string, promotion?: string) => {
    const check = validateLegalFen(fen);
    if (!check.ok) {
      setError(`Illegal position: ${check.error}`);
      return;
    }
    const m = applyLegalMove(check.chess, `${from}${to}${promotion ?? ""}`);
    if (!m) return;
    setLine([...line.slice(0, index), { fen: check.chess.fen(), san: m.san, from, to }]);
    setIndex(index + 1);
  };

  const finishEditing = () => {
    const check = validateLegalFen(fen);
    if (!check.ok) return setError(`Illegal position: ${check.error}`);
    load(fen);
  };

  const findThreat = async () => {
    const check = validateLegalFen(fen);
    if (!check.ok) return setError(`Illegal position: ${check.error}`);
    if (check.chess.isCheck()) return setError("The side to move is in check, which is the threat.");
    const parts = fen.split(" ");
    parts[1] = parts[1] === "w" ? "b" : "w";
    parts[3] = "-";
    const probeFen = parts.join(" ");
    if (!validateLegalFen(probeFen).ok) return setError("Could not analyze threats from this position.");
    try {
      const r = await analyzePosition(probeFen, { depth: 14, movetime: 700 });
      if (!r.cancelled) setThreat(r.bestMove);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No threat found.");
    }
  };

  const save = async () => {
    const check = validateLegalFen(fen);
    if (!check.ok) return setError(`Cannot save illegal position: ${check.error}`);
    try {
      const r = await postJson<{ position: Saved }>("/api/positions", { name: name || undefined, fen });
      setSaved([r.position, ...saved]);
      setName("");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  };

  const fresh = result?.fen === fen ? result : null;
  const arrows: Arrow[] = editing ? [] : threat ? [{ uci: threat, color: "#fa412d" }] : fresh?.bestMove ? [{ uci: fresh.bestMove, color: "#81b64c" }] : [];

  return (
    <BoardLayout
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
          <div className="panel p-4">
            <h1 className="text-xl font-extrabold">Analysis board</h1>
            {editing ? (
              <>
                <p className="text-sm text-muted mt-1">Pick a piece, then click squares.</p>
                <div className="grid grid-cols-7 gap-1 mt-2">
                  {["K", "Q", "R", "B", "N", "P", "x", "k", "q", "r", "b", "n", "p"].map((p) => (
                    <button key={p} onClick={() => setBrush(p)} aria-label={p === "x" ? "Erase" : p} className={`aspect-square rounded bg-panel3 border-2 ${brush === p ? "border-gold" : "border-transparent"}`}>
                      {p === "x" ? Icons.trash(18) : <Piece code={`${p === p.toUpperCase() ? "w" : "b"}${p.toUpperCase()}`} className="w-full h-full" />}
                    </button>
                  ))}
                </div>
                <select className="input mt-3" aria-label="Side to move" value={turn} onChange={(e) => setTurn(e.target.value)}>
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
                <p className="text-3xl font-extrabold mt-2">{fresh ? formatEval(fresh.eval) : "…"} <span className="text-xs font-normal text-muted">{fresh?.depth ? `Stockfish depth ${fresh.depth}` : fresh ? "Game over" : "Stockfish is thinking"}</span></p>
                {fresh?.lines.map((l, i) => (
                  <button key={i} className="flex w-full gap-2 rounded px-1 py-1 text-left text-sm hover:bg-panel2" onClick={() => { const u = l.pv[0]; if (u) onMove(u.slice(0, 2), u.slice(2, 4), u[4]); }}>
                    <b className="w-14 shrink-0">{formatEval(l.eval)}</b>
                    <span className="truncate text-muted">{lineToSan(fen, l.pv, 8).join(" ")}</span>
                  </button>
                ))}
                <div className="grid grid-cols-4 gap-2 mt-3">
                  <button className="btn btn-gray !px-1" onClick={() => setIndex(Math.max(0, index - 1))} aria-label="Back">◀</button>
                  <button className="btn btn-gray !px-1" onClick={() => setIndex(Math.min(line.length, index + 1))} aria-label="Forward">▶</button>
                  <button className="btn btn-gray !px-1" onClick={() => setFlip(!flip)} aria-label="Flip">⇅</button>
                  <button className="btn btn-gray !px-1" onClick={() => (threat ? setThreat(null) : findThreat())}>{threat ? "Hide" : "Threat"}</button>
                </div>
                <p className="mt-2 text-sm font-bold flex flex-wrap gap-1">{line.map((m, i) => <button key={i} onClick={() => setIndex(i + 1)} className={`rounded px-1 ${index === i + 1 ? "bg-panel3" : ""}`}><San san={m.san} color={(rootTurn === "w") === (i % 2 === 0) ? "w" : "b"} /></button>)}</p>
                <div className="grid grid-cols-2 gap-2 mt-3">
                  <button className="btn btn-gray" onClick={() => { setEditing(toSquares(fen)); setTurn(fen.split(" ")[1]); }}>✎ Set up board</button>
                  <button className="btn btn-gray" onClick={() => load(START_FEN)}>Reset</button>
                </div>
              </>
            )}
            {displayError && (
              <p className="text-sm text-danger mt-2" role="alert">
                {displayError}{" "}
                {!editing && <button type="button" className="underline font-bold" onClick={() => { setError(""); setRetryTick((n) => n + 1); }}>Retry</button>}
              </p>
            )}
          </div>
          <div className="panel p-4 space-y-2">
            <textarea className="input font-mono" rows={3} placeholder="Paste a FEN or PGN…" aria-label="FEN or PGN to analyze" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn btn-gray w-full" onClick={loadText} disabled={!text.trim()}>Load</button>
            <input className="input font-mono !text-xs" readOnly value={fen} onFocus={(e) => e.target.select()} aria-label="Current FEN" />
            <div className="flex gap-2">
              <input className="input" placeholder="Position name" aria-label="Position name" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn btn-gold" disabled={!!editing} onClick={save}>Save</button>
            </div>
            {saved.map((p) => (
              <div key={p.id} className="flex justify-between text-sm">
                <button className="font-bold truncate hover:text-gold" onClick={() => load(p.fen)}>{p.name}</button>
                <button className="text-muted" aria-label="Delete position" onClick={() => deleteJson(`/api/positions?id=${p.id}`).then(() => setSaved((s) => s.filter((x) => x.id !== p.id))).catch((e) => setError(e instanceof Error ? e.message : "Delete failed."))}>✕</button>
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
