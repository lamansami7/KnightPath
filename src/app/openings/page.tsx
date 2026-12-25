"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Chess, type Move } from "chess.js";
import Board from "@/components/Board";
import { BoardLayout, Bubble, Chips, Progress } from "@/components/ui";
import { useProgress } from "@/components/useProgress";
import { useToast } from "@/components/Toast";
import { OPENINGS } from "@/lib/chess/openings";
import { postJson } from "@/lib/api-client";
import { play } from "@/lib/sound";

const OPENINGS_DONE = (learned: Set<string>, o: (typeof OPENINGS)[number]) => o.lines.every((_, i) => learned.has(`${o.id}:${i}`));

function Openings() {
  const toast = useToast();
  const query = useSearchParams().get("id");
  const [id, setId] = useState(OPENINGS.find((o) => o.id === query)?.id ?? OPENINGS[0].id);
  const [lineIdx, setLineIdx] = useState(0);
  const [mode, setMode] = useState<"learn" | "train">("learn");
  const [ply, setPly] = useState(0);
  const [message, setMessage] = useState("");
  const [mistakes, setMistakes] = useState(0);
  const { progress, reload } = useProgress();
  const learned = new Set(progress.filter((p) => p.kind === "opening" && p.completed).map((p) => p.itemId));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const opening = OPENINGS.find((o) => o.id === id)!;
  const line = opening.lines[lineIdx];
  const side = opening.color === "white" ? "w" : "b";

  const positions = (() => {
    const c = new Chess();
    const moves: Move[] = line.moves.map((s) => c.move(s));
    return { fens: [new Chess().fen(), ...moves.map((m) => m.after)], moves };
  })();

  const reset = (m: "learn" | "train") => {
    clearTimeout(timer.current);
    setMode(m);
    setPly(0);
    setMistakes(0);
    setMessage("");
  };

  // In training the opponent's book moves play themselves.
  useEffect(() => {
    if (mode !== "train" || ply >= line.moves.length || (ply % 2 === 0 ? "w" : "b") === side) return;
    timer.current = setTimeout(() => setPly((p) => p + 1), 550);
    return () => clearTimeout(timer.current);
  }, [mode, ply, line, side]);

  const done = ply >= line.moves.length;
  useEffect(() => {
    if (mode === "train" && done) {
      play("win");
      postJson("/api/progress", { kind: "opening", itemId: `${id}:${lineIdx}`, completed: true, score: Math.max(0, 100 - mistakes * 10), logTraining: true })
        .then(reload)
        .catch((e) => toast(e instanceof Error ? `Opening line completed locally, but progress could not be saved: ${e.message}` : "Opening line completed locally, but progress could not be saved.", "error"));
    }
  }, [done, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMove = (from: string, to: string, promotion?: string) => {
    const expected = positions.moves[ply];
    if (!expected) return;
    if (expected.from === from && expected.to === to && (expected.promotion ?? undefined) === (promotion || undefined)) {
      setPly(ply + 1);
      setMessage("✓ Book move!");
    } else {
      play("wrong");
      setMistakes(mistakes + 1);
      setMessage(mistakes % 2 === 1 ? `✕ Not quite. The move is ${expected.san}.` : "✕ That is not the book move. Try again.");
    }
  };

  return (
    <BoardLayout
      board={<Board fen={positions.fens[ply]} orientation={side} movable={mode === "train" && !done ? side : null} onMove={onMove} lastMove={ply ? positions.moves[ply - 1] : null} />}
      side={
        <>
          <div className="panel p-4">
            <h1 className="text-xl font-extrabold">Openings</h1>
            <select className="input mt-3 font-bold" aria-label="Opening" value={id} onChange={(e) => { setId(e.target.value); setLineIdx(0); reset("learn"); }}>
              {OPENINGS.map((o) => <option key={o.id} value={o.id}>{OPENINGS_DONE(learned, o) ? "✓ " : ""}{o.name} ({o.color === "white" ? "White" : "Black"}, {o.difficulty})</option>)}
            </select>
            <p className="text-sm text-muted mt-2">{opening.summary}</p>
            <p className="flex justify-between text-xs font-bold text-muted mt-3 mb-1"><span>Lines memorised</span><span>{opening.lines.filter((_, i) => learned.has(`${id}:${i}`)).length}/{opening.lines.length}</span></p>
            <Progress value={opening.lines.filter((_, i) => learned.has(`${id}:${i}`)).length} max={opening.lines.length} label="Lines memorised" />
            <div className="mt-3"><Chips value={lineIdx} onChange={(i) => { setLineIdx(i); reset(mode); }} options={opening.lines.map((l, i) => [i, `${learned.has(`${id}:${i}`) ? "✓ " : ""}${l.name}`] as const)} /></div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button className={`btn ${mode === "learn" ? "btn-gold" : "btn-gray"}`} onClick={() => reset("learn")}>Learn</button>
              <button className={`btn ${mode === "train" ? "btn-gold" : "btn-gray"}`} onClick={() => reset("train")}>Memory trainer</button>
            </div>
          </div>
          <div className="panel p-4">
            <p className="text-sm">{line.idea}</p>
            <p className="mt-3 flex flex-wrap gap-1 text-sm font-bold">
              {line.moves.map((m, i) => (
                <button key={i} disabled={mode === "train"} onClick={() => setPly(i + 1)} className={`rounded px-1.5 ${i + 1 === ply ? "bg-panel3" : ""}`}>
                  {i % 2 === 0 && <span className="text-muted font-normal">{i / 2 + 1}. </span>}
                  {mode === "train" && i >= ply ? "…" : m}
                </button>
              ))}
            </p>
            {mode === "learn" ? (
              <div className="grid grid-cols-3 gap-2 mt-3">
                <button className="btn btn-gray" onClick={() => setPly(0)}>⏮</button>
                <button className="btn btn-gray" onClick={() => setPly(Math.max(0, ply - 1))}>◀</button>
                <button className="btn btn-gold" onClick={() => setPly(Math.min(line.moves.length, ply + 1))}>▶</button>
              </div>
            ) : (
              <>
                <Bubble tone={done ? "success" : message.startsWith("✕") ? "danger" : "light"} live className="mt-3 text-sm font-bold">{done ? `Line complete with ${mistakes} mistake${mistakes === 1 ? "" : "s"}! 🎉` : message || `Play ${opening.color}'s moves from memory.`}</Bubble>
                <button className="btn btn-gray w-full mt-2" onClick={() => reset("train")}>Start over</button>
              </>
            )}
            {line.trap && <p className="text-sm mt-3"><b className="text-gold">Trap to know:</b> {line.trap}</p>}
          </div>
          <div className="panel p-4 text-sm space-y-3">
            {([["Ideas", opening.ideas], ["Common mistakes", opening.commonMistakes], ["Middlegame plans", opening.plans]] as const).map(([title, items]) => (
              <div key={title}>
                <h2 className="font-extrabold">{title}</h2>
                <ul className="list-disc pl-5 text-muted mt-1">{items.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            ))}
          </div>
        </>
      }
    />
  );
}

function Keyed() {
  return <Openings key={useSearchParams().get("id") ?? ""} />;
}

export default function OpeningsPage() {
  return (
    <Suspense>
      <Keyed />
    </Suspense>
  );
}
