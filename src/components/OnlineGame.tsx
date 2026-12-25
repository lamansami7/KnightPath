"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Chess } from "chess.js";
import Board from "./Board";
import { BoardLayout, Captured, Chips, Clock, MoveHistory, PlayerStrip, Skeleton } from "./ui";
import { getJson, postJson } from "@/lib/api-client";
import { START_FEN } from "@/lib/chess/pgn";

interface Row {
  id: string;
  code: string;
  whiteName: string;
  blackName: string | null;
  hasOpponent: boolean;
  pgn: string;
  fen: string;
  status: "waiting" | "active" | "finished";
  result: string;
  rematch: "mine" | "theirs" | null;
  rematchCode: string | null;
  timeControl: string;
  whiteTimeMs: number;
  blackTimeMs: number;
  lastMoveAt: string;
}
interface Reply {
  game: Row | null;
  you: "w" | "b" | null;
  now: number;
}

export default function OnlineGame({ tabs, invite }: { tabs: ReactNode; invite: string | null }) {
  const [state, setState] = useState<(Reply & { received: number }) | null>(null);
  const [open, setOpen] = useState<Row[]>([]);
  const [mine, setMine] = useState<Row[]>([]);
  const [tc, setTc] = useState("10+0");
  const [code, setCode] = useState(invite ?? "");
  const [msg, setMsg] = useState("");
  const [notice, setNotice] = useState("");
  const [lobbyLoading, setLobbyLoading] = useState(true);
  const [clockNow, setClockNow] = useState(0);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const game = state?.game ?? null;
  const you = state?.you ?? null;

  const show = useCallback((r: Reply) => setState(r.game ? { ...r, received: Date.now() } : null), []);
  const lobby = useCallback(async () => {
    try {
      const r = await getJson<{ open: Row[]; mine: Row[] }>("/api/online");
      setOpen(r.open);
      setMine(r.mine);
      setMsg("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not load games.");
    } finally {
      setLobbyLoading(false);
    }
  }, []);
  const fail = (e: unknown) => setMsg(e instanceof Error ? e.message : "Something went wrong.");

  const load = useCallback(async (c: string) => show(await getJson<Reply>(`/api/online/${c}`)), [show]);
  const act = async (c: string, action: string, extra?: object) => {
    setMsg("");
    setNotice("");
    try {
      show(await postJson<Reply>(`/api/online/${c}`, { action, ...extra }));
    } catch (e) {
      fail(e);
    }
    void lobby();
  };
  const create = async () => {
    try {
      const r = await postJson<{ game: Row }>("/api/online", { timeControl: tc });
      await load(r.game.code);
      void lobby();
    } catch (e) {
      fail(e);
    }
  };
  const quickMatch = async () => {
    const found = open.find((g) => g.timeControl === tc);
    if (found) await act(found.code, "join");
    else await create();
  };

  useEffect(() => {
    const first = setTimeout(lobby, 0);
    const t = setInterval(lobby, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [lobby]);

  const current = game?.code;
  useEffect(() => {
    if (!current) return;
    const poll = setInterval(() => load(current).catch(() => {}), 1500);
    const tick = setInterval(() => setClockNow(Date.now()), 250);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [current, load]);

  useEffect(() => {
    if (!game?.rematchCode) return;
    const t = setTimeout(() => load(game.rematchCode!).catch(() => {}), 0);
    return () => clearTimeout(t);
  }, [game?.rematchCode, load]);

  const moves = useMemo(() => game?.pgn.split(" ").filter(Boolean) ?? [], [game?.pgn]);
  const last = useMemo(() => {
    const c = new Chess();
    let m = null;
    for (const s of moves) m = c.move(s);
    return m;
  }, [moves]);
  const orientation = you ?? "w";
  const [reviewFor, setReviewFor] = useState<string | undefined>(current);
  if (reviewFor !== current) {
    setReviewFor(current);
    setReviewId(null);
  }

  const remaining = (color: "w" | "b") => {
    if (!game || !state) return "";
    let ms = color === "w" ? game.whiteTimeMs : game.blackTimeMs;
    if (game.status === "active" && game.fen.split(" ")[1] === color) ms -= state.now - new Date(game.lastMoveAt).getTime() + Math.max(0, clockNow - state.received);
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const strip = (color: "w" | "b") => {
    const active = game?.status === "active" && game.fen.split(" ")[1] === color;
    const time = remaining(color);
    const low = active && time.startsWith("0:") && Number(time.slice(2)) < 20;
    return <PlayerStrip color={color} active={active} extra={<Captured fen={game?.fen ?? START_FEN} color={color} />} name={(color === "w" ? game?.whiteName : game?.blackName) ?? "Opponent"} right={game && <Clock value={time} label={`${color === "w" ? "White" : "Black"} clock`} active={active} low={low} className="text-xl" />} />;
  };

  const review = async () => {
    if (!game) return;
    const c = new Chess();
    for (const s of moves) c.move(s);
    const myName = you === "w" ? `${game.whiteName} (you)` : `${game.blackName} (you)`;
    c.header("Event", "KnightPath Online", "White", you === "w" ? myName : game.whiteName, "Black", you === "b" ? myName : (game.blackName ?? "?"), "Result", game.result, "Date", new Date().toISOString().slice(0, 10).replace(/-/g, "."));
    try {
      const r = await postJson<{ latestId: string }>("/api/games", { source: "local", pgn: c.pgn(), playerName: myName });
      setReviewId(r.latestId);
    } catch (e) {
      fail(e);
    }
  };

  const drawOffered = game?.status === "active" && game.result === `draw-offer-${you === "w" ? "b" : "w"}`;

  const side = (
    <>
      {tabs}
      {msg && <p className="panel p-3 text-sm text-danger" role="alert">{msg}</p>}
      {notice && <p className="panel p-3 text-sm text-success" role="status">{notice}</p>}
      {game ? (
        <>
          <div className="panel p-4">
            <p className="font-extrabold text-lg">
              {game.status === "waiting" ? "Waiting for an opponent…" : game.status === "finished" ? `Game over · ${game.result}` : game.fen.split(" ")[1] === you ? "Your move" : "Opponent's move"}
            </p>
            {game.status === "waiting" && (
              <>
                <p className="text-sm text-muted mt-1">Invite a friend with code <b className="text-ink font-mono">{game.code}</b></p>
                <button type="button" className="btn btn-gray w-full mt-3" onClick={() => { setMsg(""); setNotice(""); navigator.clipboard.writeText(`${location.origin}/play?join=${game.code}`).then(() => setNotice("Invite link copied.")).catch(() => setMsg(`${location.origin}/play?join=${game.code}`)); }}>Copy invite link</button>
                <button className="btn btn-gray w-full mt-2" onClick={() => act(game.code, "cancel")}>Cancel game</button>
              </>
            )}
            {game.status === "active" && (
              <div className="grid grid-cols-2 gap-2 mt-3">
                <button className={`btn ${confirming ? "!bg-danger text-on-danger" : "btn-gray"}`} onClick={() => { if (!confirming) return setConfirming(true); setConfirming(false); void act(game.code, "resign"); }} onBlur={() => setConfirming(false)}>{confirming ? "Sure?" : "🏳 Resign"}</button>
                {drawOffered ? (
                  <>
                    <button className="btn btn-gold" onClick={() => act(game.code, "draw-accept")}>Accept draw</button>
                    <button className="btn btn-gray col-span-2" onClick={() => act(game.code, "decline-draw")}>Decline draw</button>
                  </>
                ) : (
                  <button className="btn btn-gray" disabled={game.result.startsWith("draw")} onClick={() => act(game.code, "draw-offer")}>{game.result.startsWith("draw") ? "Draw offered" : "½ Offer draw"}</button>
                )}
              </div>
            )}
            {game.status === "finished" && (
              <div className="space-y-2 mt-3">
                {game.hasOpponent && <button className="btn btn-gold w-full" disabled={game.rematch === "mine"} onClick={() => act(game.code, "rematch")}>{game.rematch === "mine" ? "Rematch offered…" : game.rematch === "theirs" ? "Accept rematch" : "Rematch"}</button>}
                {reviewId ? <Link className="btn btn-gold w-full" href={`/review/${reviewId}`}>Open Game Review</Link> : moves.length > 0 && <button className="btn btn-gray w-full" onClick={review}>Save for review</button>}
                <button className="btn btn-gray w-full" onClick={() => setState(null)}>Back to lobby</button>
              </div>
            )}
          </div>
          <div className="panel p-3 text-sm font-bold max-h-48 overflow-y-auto">
            <h2 className="px-2 pb-2 text-xs font-extrabold uppercase tracking-wider text-muted">Move history</h2>
            <MoveHistory moves={moves} empty="No moves yet." />
          </div>
        </>
      ) : (
        <>
          <div className="panel p-4 space-y-3">
            <Chips value={tc} onChange={setTc} options={[["1+0", "1 min"], ["3+2", "3 | 2"], ["5+0", "5 min"], ["10+0", "10 min"]]} />
            <button className="btn btn-gold btn-lg w-full" onClick={quickMatch}>Quick match</button>
            <button className="btn btn-gray w-full" onClick={create}>Create a game for a friend</button>
            <div className="flex gap-2">
              <input className="input font-mono uppercase" placeholder="Invite code" aria-label="Invite code" value={code} onChange={(e) => setCode(e.target.value)} />
              <button className="btn btn-gray" disabled={!code.trim()} onClick={() => act(code.trim().toUpperCase(), "join")}>Join</button>
            </div>
            <p className="text-xs text-muted">Opponents are real people using this KnightPath site. If nobody is waiting, send the invite link to a friend or play a bot.</p>
          </div>
          <div className="panel p-4">
            <h2 className="font-extrabold">Open games</h2>
            {lobbyLoading ? <div className="mt-2" aria-busy="true"><Skeleton rows={2} /></div> : !open.length && <p className="text-sm text-muted mt-1">Nobody is waiting right now.</p>}
            {open.map((g) => (
              <div key={g.id} className="flex justify-between items-center mt-2 text-sm">
                <b>{g.whiteName} · {g.timeControl}</b>
                <button className="btn btn-gold !py-1.5" onClick={() => act(g.code, "join")}>Join</button>
              </div>
            ))}
          </div>
          {mine.length > 0 && (
            <div className="panel p-4">
              <h2 className="font-extrabold">Your online games</h2>
              {mine.map((g) => (
                <button key={g.id} className="flex w-full justify-between mt-2 text-sm hover:text-gold" onClick={() => load(g.code).catch(fail)}>
                  <span>{g.whiteName} vs {g.blackName ?? "…"}</span>
                  <span className="text-muted">{g.status === "finished" ? g.result : g.status}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );

  return (
    <BoardLayout
      top={strip(orientation === "w" ? "b" : "w")}
      bottom={strip(orientation)}
      board={<Board fen={game?.fen ?? START_FEN} orientation={orientation} movable={game?.status === "active" ? you : null} premove={game?.status === "active" ? you : null} lastMove={last} onMove={(from, to, p) => game && act(game.code, "move", { uci: from + to + (p ?? "") })} />}
      side={side}
    />
  );
}
