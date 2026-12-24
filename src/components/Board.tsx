"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { Chess, type Square } from "chess.js";
import { usePrefs } from "@/lib/prefs";
import { play } from "@/lib/sound";
import { CLASSES, type Classification } from "@/lib/chess/review";

export interface Arrow {
  uci: string;
  color?: string;
}

export interface Badge {
  square: string;
  cls?: Classification;
  symbol?: string;
  color?: string;
}

interface Props {
  fen: string;
  orientation?: "w" | "b";
  /** Which side the user may move. */
  movable?: "w" | "b" | "both" | null;
  /** Allow this side to queue a move while waiting for the opponent. */
  premove?: "w" | "b" | null;
  onMove?: (from: string, to: string, promotion?: string) => void;
  lastMove?: { from: string; to: string } | null;
  arrows?: Arrow[];
  badge?: Badge | null;
  badges?: Badge[];
  marks?: string[];
  /** Raw square clicks, used by the position editor. */
  onSquare?: (square: string) => void;
  overlay?: ReactNode;
  silent?: boolean;
  blindfold?: boolean;
}

const FILES = "abcdefgh";

export function Piece({ code, set, className = "", style }: { code: string; set?: string; className?: string; style?: CSSProperties }) {
  const prefs = usePrefs();
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/pieces/${set ?? prefs.pieces}/${code}.svg`} alt="" aria-hidden draggable={false} className={className} style={style} />;
}

/** Read piece placement directly so the editor can show incomplete positions. */
function placement(fen: string): Record<string, string> {
  const out: Record<string, string> = {};
  fen.split(" ")[0].split("/").forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else {
        out[`${FILES[f]}${8 - r}`] = `${ch === ch.toUpperCase() ? "w" : "b"}${ch.toUpperCase()}`;
        f++;
      }
    }
  });
  return out;
}

interface Item {
  id: number;
  code: string;
  square: string;
}

const distance = (a: string, b: string) => Math.hypot(a.charCodeAt(0) - b.charCodeAt(0), Number(a[1]) - Number(b[1]));
let nextId = 1;

/** Keep a stable identity for every piece so that it can glide between positions. */
function reconcile(previous: Item[], next: Record<string, string>, last?: { from: string; to: string } | null) {
  const free = new Set(previous);
  const items: Item[] = [];
  const pending: [string, string][] = [];
  const take = (item: Item, square: string, code: string) => {
    free.delete(item);
    items.push({ id: item.id, code, square });
  };
  // The piece that just moved gets first claim on its destination.
  if (last && next[last.to]) {
    const mover = previous.find((p) => p.square === last.from && p.code[0] === next[last.to][0]);
    if (mover && next[last.from] !== mover.code) take(mover, last.to, next[last.to]);
  }
  for (const [square, code] of Object.entries(next)) {
    if (items.some((i) => i.square === square)) continue;
    const same = previous.find((p) => free.has(p) && p.square === square && p.code === code);
    if (same) take(same, square, code);
    else pending.push([square, code]);
  }
  for (const [square, code] of pending) {
    let best: Item | null = null;
    for (const p of free) if (p.code === code && (!best || distance(p.square, square) < distance(best.square, square))) best = p;
    if (best) take(best, square, code);
    else items.push({ id: nextId++, code, square });
  }
  items.sort((a, b) => a.id - b.id);
  return { items, gone: [...free] };
}

export default function Board({ fen, orientation = "w", movable = null, premove = null, onMove, lastMove, arrows = [], badge, badges = [], marks = [], onSquare, overlay, silent, blindfold }: Props) {
  const prefs = usePrefs();
  const ref = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: string; x: number; y: number; over: string | null; moved: boolean; reselect: boolean; size: number } | null>(null);
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null);
  const [queued, setQueued] = useState<{ from: string; to: string } | null>(null);
  const [drawn, setDrawn] = useState<{ arrows: string[]; squares: string[] }>({ arrows: [], squares: [] });
  const rightFrom = useRef<string | null>(null);
  const [dropped, setDropped] = useState<string | null>(null);

  const pieces = useMemo(() => placement(fen), [fen]);
  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return null;
    }
  }, [fen]);

  // Piece identities are derived from the previous position, adjusted during render.
  const key = fen.split(" ")[0];
  const [store, setStore] = useState(() => ({ fen, key, ...reconcile([], pieces) }));
  if (store.fen !== fen) {
    setStore({ fen, ...(store.key === key ? store : { key, ...reconcile(store.items, pieces, lastMove) }) });
    setSelected(null);
    setPromo(null);
    setDrawn({ arrows: [], squares: [] });
    if (dropped && lastMove?.from !== dropped) setDropped(null);
  }
  const { items, gone } = store;
  if (queued && !premove) setQueued(null);

  const turn = chess?.turn();
  const canMove = !!onMove && !!chess && (movable === "both" || movable === turn);
  const canPremove = !!onMove && !!premove && !canMove;
  const legal = useMemo(() => (selected && chess && canMove ? chess.moves({ verbose: true, square: selected as Square }) : []), [selected, chess, canMove]);
  const checked = chess?.isCheck() ? chess.board().flat().find((p) => p?.type === "k" && p.color === turn)?.square : null;

  const previousFen = useRef(fen);
  useEffect(() => {
    const prev = previousFen.current;
    previousFen.current = fen;
    if (prev === fen || !lastMove || silent) return;
    const count = (f: string) => f.split(" ")[0].replace(/[^a-z]/gi, "").length;
    const moved = pieces[lastMove.to];
    if (chess?.isCheck()) play("check");
    else if (count(fen) < count(prev)) play("capture");
    else if (moved?.[1] === "K" && distance(lastMove.from, lastMove.to) === 2) play("castle");
    else play("move");
  }, [fen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Play the queued premove as soon as it becomes our turn.
  useEffect(() => {
    if (!queued || !canMove || !chess) return;
    const timer = setTimeout(() => {
      const move = chess.moves({ verbose: true }).find((m) => m.from === queued.from && m.to === queued.to);
      setQueued(null);
      if (move) onMove!(move.from, move.to, move.promotion ? "q" : undefined);
    }, 60);
    return () => clearTimeout(timer);
  }, [canMove, queued, chess]); // eslint-disable-line react-hooks/exhaustive-deps

  const cell = (square: string) => {
    const f = FILES.indexOf(square[0]);
    const r = Number(square[1]) - 1;
    return orientation === "w" ? { col: f, row: 7 - r } : { col: 7 - f, row: r };
  };
  const at = (col: number, row: number) => (orientation === "w" ? `${FILES[col]}${8 - row}` : `${FILES[7 - col]}${row + 1}`);
  const squareAt = (x: number, y: number) => {
    const box = ref.current!.getBoundingClientRect();
    const col = Math.floor(((x - box.left) / box.width) * 8);
    const row = Math.floor(((y - box.top) / box.height) * 8);
    return col < 0 || col > 7 || row < 0 || row > 7 ? null : at(col, row);
  };

  const attempt = (from: string, to: string) => {
    if (from === to) return false;
    if (canPremove) {
      setQueued({ from, to });
      setSelected(null);
      play("premove");
      return true;
    }
    const found = chess?.moves({ verbose: true, square: from as Square }).filter((m) => m.to === to) ?? [];
    if (!found.length) return false;
    setSelected(null);
    if (found[0].promotion) setPromo({ from, to });
    else onMove!(from, to);
    return true;
  };

  const mine = (square: string) => !!pieces[square] && ((canMove && pieces[square][0] === turn) || (canPremove && pieces[square][0] === premove));

  const down = (e: PointerEvent) => {
    const square = squareAt(e.clientX, e.clientY);
    if (!square || promo) return;
    if (e.button === 2) {
      rightFrom.current = square;
      setQueued(null);
      setSelected(null);
      return;
    }
    if (e.button !== 0) return;
    setDrawn({ arrows: [], squares: [] });
    if (onSquare) return onSquare(square);
    setQueued(null);
    if (selected && attempt(selected, square)) return;
    if (mine(square)) {
      ref.current!.setPointerCapture(e.pointerId);
      setDrag({ from: square, x: e.clientX, y: e.clientY, over: square, moved: false, reselect: selected === square, size: ref.current!.getBoundingClientRect().width });
      setSelected(square);
    } else setSelected(null);
  };
  const move = (e: PointerEvent) => {
    if (drag) setDrag({ ...drag, x: e.clientX, y: e.clientY, over: squareAt(e.clientX, e.clientY), moved: drag.moved || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 3 });
  };
  const up = (e: PointerEvent) => {
    const square = squareAt(e.clientX, e.clientY);
    if (e.button === 2 && rightFrom.current) {
      const from = rightFrom.current;
      rightFrom.current = null;
      if (!square) return;
      const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
      setDrawn((d) => (from === square ? { ...d, squares: toggle(d.squares, square) } : { ...d, arrows: toggle(d.arrows, from + square) }));
      return;
    }
    if (!drag) return;
    if (square && square !== drag.from) {
      setDropped(drag.moved ? drag.from : null);
      attempt(drag.from, square);
    } else if (drag.reselect && !drag.moved) setSelected(null);
    setDrag(null);
  };

  const squares = Array.from({ length: 64 }, (_, i) => ({ col: i % 8, row: Math.floor(i / 8), square: at(i % 8, Math.floor(i / 8)) }));
  const allArrows = [...arrows, ...drawn.arrows.map((uci) => ({ uci, color: "#f5a623" }))];
  const allBadges = badge ? [badge, ...badges] : badges;
  const place = (square: string): CSSProperties => {
    const c = cell(square);
    return { transform: `translate(${c.col * 100}%, ${c.row * 100}%)` };
  };

  return (
    <div className="board-wrap">
      <div ref={ref} role="img" aria-label={`Chessboard${chess ? `, ${turn === "w" ? "White" : "Black"} to move, position ${fen.split(" ")[0]}` : ""}`} className={`relative grid grid-cols-8 grid-rows-8 w-full aspect-square select-none rounded-[3px] overflow-hidden ${canMove || canPremove || onSquare ? "touch-none" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onContextMenu={(e) => e.preventDefault()}>
        {squares.map(({ col, row, square }) => {
          const light = (col + row) % 2 === 0;
          const target = legal.some((m) => m.to === square);
          const coord = { color: light ? "var(--sq-dark)" : "var(--sq-light)" };
          return (
            <div key={square} data-square={square} data-piece={pieces[square] ?? ""} className="relative" style={{ background: light ? "var(--sq-light)" : "var(--sq-dark)", cursor: onSquare || mine(square) || target ? "grab" : "default" }}>
              {(selected === square || lastMove?.from === square || lastMove?.to === square) && <div className="absolute inset-0 bg-[#f7f769]/50 fade-in" />}
              {(queued?.from === square || queued?.to === square) && <div className="absolute inset-0 bg-[#d9534f]/70" />}
              {(marks.includes(square) || drawn.squares.includes(square)) && <div className="absolute inset-0 bg-[#eb6150]/80 fade-in" />}
              {checked === square && <div className="absolute inset-0 check-glow" />}
              {prefs.coords && col === 0 && <span className="absolute left-[5%] top-[2%] text-[clamp(8px,2.3cqw,17px)] font-bold leading-tight" style={coord}>{square[1]}</span>}
              {prefs.coords && row === 7 && <span className="absolute right-[6%] bottom-[1%] text-[clamp(8px,2.3cqw,17px)] font-bold leading-tight" style={coord}>{square[0]}</span>}
            </div>
          );
        })}

        <div className={`absolute inset-0 pointer-events-none ${blindfold ? "invisible" : ""}`} key={orientation}>
          {gone.map((p) => (
            <div key={`x${p.id}-${key}`} className="absolute left-0 top-0 w-[12.5%] h-[12.5%] captured" style={place(p.square)}>
              <Piece code={p.code} className="w-full h-full" />
            </div>
          ))}
          {items.map((p) => (
            <div key={p.id} className={`absolute left-0 top-0 w-[12.5%] h-[12.5%] ${dropped && lastMove?.from === dropped && lastMove.to === p.square ? "" : "glide"}`} style={{ ...place(p.square), opacity: drag?.moved && drag.from === p.square ? 0.35 : 1, zIndex: lastMove?.to === p.square ? 2 : 1 }}>
              <Piece code={p.code} className="w-full h-full appear" />
            </div>
          ))}
        </div>

        <div className="absolute inset-0 pointer-events-none z-10 grid grid-cols-8 grid-rows-8">
          {squares.map(({ square }) => (
            <div key={square} className="relative">
              {prefs.dots && legal.some((m) => m.to === square) && (pieces[square] ? <div className="absolute inset-0 rounded-full border-[0.6cqw] border-black/20" /> : <div className="absolute inset-[33%] rounded-full bg-black/20" />)}
              {drag?.moved && drag.over === square && <div className="absolute inset-0 border-[0.6cqw] border-white/75" />}
            </div>
          ))}
        </div>

        {allArrows.length > 0 && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none z-20 fade-in" viewBox="0 0 8 8">
            {allArrows.filter((a) => a.uci.length >= 4).map((a, i) => {
              const p = cell(a.uci.slice(0, 2));
              const q = cell(a.uci.slice(2, 4));
              const len = Math.hypot(q.col - p.col, q.row - p.row);
              const angle = (Math.atan2(q.row - p.row, q.col - p.col) * 180) / Math.PI;
              return (
                <path key={i + a.uci} data-arrow={a.uci} fill={a.color ?? "#f5a623"} opacity={0.82} transform={`translate(${p.col + 0.5} ${p.row + 0.5}) rotate(${angle})`} d={`M0.36 -0.11 H${len - 0.44} V-0.27 L${len} 0 L${len - 0.44} 0.27 V0.11 H0.36 Z`} />
              );
            })}
          </svg>
        )}
      </div>

      {allBadges.map((b) => (
        <div
          key={`${b.square}${b.cls ?? b.symbol}${key}`}
          className="absolute z-30 flex items-center justify-center rounded-full font-extrabold text-white shadow-lg pointer-events-none badge-pop"
          style={{ width: "6.6%", aspectRatio: "1", left: `${Math.min(93.4, (cell(b.square).col + 1) * 12.5 - 4)}%`, top: `${Math.max(0, cell(b.square).row * 12.5 - 2.5)}%`, background: b.cls ? CLASSES[b.cls].color : b.color, fontSize: "3.1cqw" }}
          title={b.cls ? CLASSES[b.cls].label : undefined}
        >
          {b.cls ? CLASSES[b.cls].symbol : b.symbol}
        </div>
      ))}
      {drag?.moved && pieces[drag.from] && (
        <Piece code={pieces[drag.from]} className="fixed z-50 pointer-events-none drop-shadow-xl" style={{ width: drag.size / 7.4, height: drag.size / 7.4, left: drag.x - drag.size / 14.8, top: drag.y - drag.size / 14.8 }} />
      )}
      {promo && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 fade-in" onClick={() => setPromo(null)}>
          <div className="panel flex gap-1 p-2 pop" onClick={(e) => e.stopPropagation()}>
            {["q", "r", "b", "n"].map((p) => (
              <button key={p} aria-label={`Promote to ${p}`} className="w-16 h-16 rounded hover:bg-panel3" onClick={() => { onMove!(promo.from, promo.to, p); setPromo(null); play("promote"); }}>
                <Piece code={`${turn}${p.toUpperCase()}`} className="w-full h-full" />
              </button>
            ))}
          </div>
        </div>
      )}
      {overlay}
    </div>
  );
}
