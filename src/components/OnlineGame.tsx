"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Chess, type Move } from "chess.js";
import Board from "./Board";
import { BoardLayout, Captured, Chips, Clock, MoveHistory, PlayerStrip, Skeleton } from "./ui";
import { ApiError, getJson, postJson } from "@/lib/api-client";
import { START_FEN, parseSanList } from "@/lib/chess/pgn";
import { formatClock, estimateServerNow, parseMinuteTimeControl, parseTimeControl } from "@/lib/chess/clock";
import { buildGamePgn } from "@/lib/chess/game-state";

const ACTIVE_GAME_KEY = "kp-online-active";

function standardTimeControl(tc: string): string {
  const byMinutes = parseMinuteTimeControl(tc);
  if (byMinutes.valid) return `${byMinutes.baseSec}+${byMinutes.incSec}`;
  const bySeconds = parseTimeControl(tc);
  return bySeconds.valid ? `${bySeconds.baseSec}+${bySeconds.incSec}` : tc;
}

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
  termination?: string | null;
  drawOffer?: "w" | "b" | null;
  turn?: "w" | "b";
  ply?: number;
  inCheck?: boolean;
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

function formatTermination(termination: string | null | undefined): string {
  if (!termination) return "";
  switch (termination) {
    case "checkmate":
      return "by checkmate";
    case "stalemate":
      return "by stalemate";
    case "threefold repetition":
      return "by repetition";
    case "insufficient material":
      return "by insufficient material";
    case "fifty-move rule":
      return "by fifty-move rule";
    case "resignation":
      return "by resignation";
    case "agreement":
      return "by agreement";
    case "time":
      return "on time";
    case "timeout vs insufficient material":
      return "timeout vs insufficient material";
    default:
      return `by ${termination}`;
  }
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
  const [connectionError, setConnectionError] = useState("");
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [inFlight, setInFlight] = useState(false);
  const inFlightRef = useRef(false);
  const restoredRef = useRef(false);
  const lastZeroPollRef = useRef(0);

  const game = state?.game ?? null;
  const you = state?.you ?? null;

  const persistCode = (c: string | null) => {
    try {
      if (c) localStorage.setItem(ACTIVE_GAME_KEY, c);
      else localStorage.removeItem(ACTIVE_GAME_KEY);
    } catch {
      // ignore storage errors
    }
  };

  const show = useCallback((r: Reply) => {
    if (r.game) {
      setState({ ...r, received: Date.now() });
      setClockNow(Date.now());
      setConnectionError("");
      persistCode(r.game.status === "finished" ? null : r.game.code);
    } else {
      setState(null);
      persistCode(null);
    }
  }, []);

  const lobby = useCallback(async () => {
    try {
      const r = await getJson<{ open: Row[]; mine: Row[] }>("/api/online");
      setOpen(Array.isArray(r.open) ? r.open : []);
      setMine(Array.isArray(r.mine) ? r.mine : []);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not load games.");
    } finally {
      setLobbyLoading(false);
    }
  }, []);

  const fail = useCallback((e: unknown) => {
    setMsg(e instanceof Error ? e.message : "Something went wrong.");
  }, []);

  const load = useCallback(
    async (c: string) => {
      const r = await getJson<Reply>(`/api/online/${encodeURIComponent(c)}`);
      show(r);
      return r;
    },
    [show]
  );

  const act = useCallback(async (c: string, action: string, extra?: object) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setInFlight(true);
    setMsg("");
    setNotice("");
    try {
      const r = await postJson<Reply>(`/api/online/${encodeURIComponent(c)}`, { action, ...extra });
      show(r);
      if (action === "cancel" || action === "join" || action === "rematch" || action === "resign" || action === "draw-accept") {
        void lobby();
      }
    } catch (e) {
      // If server returned an authoritative updated game on 409 (flag fall / state change), resync immediately!
      if (e instanceof ApiError && e.status === 409 && e.data && e.data.game && typeof e.data.game === "object") {
        show({
          game: e.data.game as Row,
          you: (e.data.you as "w" | "b" | null) ?? you,
          now: typeof e.data.now === "number" ? e.data.now : Date.now(),
        });
        if (typeof e.data.error === "string" && !e.data.error.toLowerCase().includes("time expired")) {
          setMsg(e.data.error);
        }
      } else {
        fail(e);
      }
    } finally {
      inFlightRef.current = false;
      setInFlight(false);
    }
  }, [show, lobby, you, fail]);

  const create = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setInFlight(true);
    setMsg("");
    setNotice("");
    try {
      const r = await postJson<{ game: Row }>("/api/online", { timeControl: tc });
      await load(r.game.code);
      void lobby();
    } catch (e) {
      fail(e);
    } finally {
      inFlightRef.current = false;
      setInFlight(false);
    }
  };

  const quickMatch = async () => {
    const found = open.find((g) => g.timeControl === tc);
    if (found) await act(found.code, "join");
    else await create();
  };

  // Restore active game across refresh / navigation, or handle ?join=CODE invite link cleanly
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    let cancelled = false;

    const restore = async () => {
      let savedCode: string | null = null;
      try {
        savedCode = localStorage.getItem(ACTIVE_GAME_KEY);
      } catch {
        savedCode = null;
      }

      const target = (invite ?? savedCode)?.trim().toUpperCase() || null;
      if (target) {
        try {
          const r = await getJson<Reply>(`/api/online/${encodeURIComponent(target)}`);
          if (cancelled) return;
          if (r.game && r.you) {
            // Already a participant (including creator reopening ?join=CODE or refreshing mid-game)
            show(r);
          } else if (r.game && r.game.status === "waiting") {
            // Invited player viewing open room: pre-fill code and show join prompt
            setCode(target);
            if (savedCode === target && !invite) persistCode(null);
          } else {
            if (savedCode === target) persistCode(null);
            if (invite) setMsg("This game is no longer available to join.");
          }
        } catch (e) {
          if (cancelled) return;
          const definitive =
            e instanceof ApiError && (e.status === 404 || e.status === 403 || e.status === 410);
          if (savedCode === target && !invite) {
            if (definitive) {
              persistCode(null);
              setMsg("Your previous online game is no longer available.");
            } else {
              // A transient network/server failure must not make the client
              // forget an otherwise valid active game during refresh.
              setMsg(
                e instanceof Error
                  ? `Could not restore your previous online game yet: ${e.message}`
                  : "Could not restore your previous online game yet. It is still saved in the lobby below.",
              );
            }
          } else if (invite) {
            setMsg(e instanceof Error ? e.message : "Could not load invited game.");
          }
        }
      }
      if (!cancelled) void lobby();
    };

    void restore();
    return () => {
      cancelled = true;
    };
  }, [invite, lobby, show]);

  // Lobby polling only while not inside a game (saves background CPU/network on Chromebooks)
  const current = game?.code;
  useEffect(() => {
    if (current) return;
    const t = setInterval(() => {
      void lobby();
    }, 5000);
    return () => clearInterval(t);
  }, [current, lobby]);

  const pollOnce = useCallback(async (c: string) => {
    try {
      const r = await load(c);
      // If this finished game now points at a rematch, follow it here as
      // well as in the rematch effect. Polling the old code then recovers
      // even if the first rematch load failed transiently.
      if (r.game?.rematchCode && r.game.rematchCode !== c) {
        await load(r.game.rematchCode);
      }
      setConnectionError("");
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 403 || e.status === 410)) {
        setState(null);
        persistCode(null);
        setMsg("This online game is no longer available.");
        return;
      }
      setConnectionError("Connection interrupted. Reconnecting…");
    }
  }, [load]);

  // Active game polling, smooth clock tick, and background-tab resync
  useEffect(() => {
    if (!current) return;
    const pollMs = game?.status === "active" ? 1500 : 2500;
    const poll = setInterval(() => {
      void pollOnce(current);
    }, pollMs);
    const tick = setInterval(() => setClockNow(Date.now()), 200);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        setClockNow(Date.now());
        void pollOnce(current);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [current, game?.status, pollOnce]);

  useEffect(() => {
    if (!game?.rematchCode) return;
    const rematchCode = game.rematchCode;
    const t = setTimeout(() => {
      void pollOnce(rematchCode);
    }, 0);
    return () => clearTimeout(t);
  }, [game?.rematchCode, pollOnce]);

  const moves = useMemo(() => parseSanList(game?.pgn), [game?.pgn]);
  const last = useMemo<Move | null>(() => {
    const c = new Chess();
    let m: Move | null = null;
    for (const s of moves) {
      try {
        m = c.move(s);
      } catch {
        break;
      }
    }
    return m;
  }, [moves]);

  const orientation = you ?? "w";
  const [reviewFor, setReviewFor] = useState<string | undefined>(current);
  if (reviewFor !== current) {
    setReviewFor(current);
    setReviewId(null);
    setConfirming(false);
  }

  const remainingMs = (color: "w" | "b") => {
    if (!game || !state) return 0;
    let ms = color === "w" ? game.whiteTimeMs : game.blackTimeMs;
    if (game.status === "active") {
      const turn = game.turn ?? game.fen.split(" ")[1];
      if (turn === color) {
        const serverNow = estimateServerNow(state.now, state.received, clockNow);
        const turnStartMs = typeof game.lastMoveAt === "string" ? new Date(game.lastMoveAt).getTime() : state.now;
        const elapsedSinceTurn = Math.max(0, serverNow - turnStartMs);
        ms = Math.max(0, ms - elapsedSinceTurn);
      }
    }
    return ms;
  };

  // Trigger authoritative server poll when local display reaches 0:00 (never adjudicate locally!)
  useEffect(() => {
    if (!game || game.status !== "active" || !current) return;
    const wMs = remainingMs("w");
    const bMs = remainingMs("b");
    if ((wMs <= 0 || bMs <= 0) && Date.now() - lastZeroPollRef.current > 1500) {
      lastZeroPollRef.current = Date.now();
      void pollOnce(current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clockNow, game?.status, game?.whiteTimeMs, game?.blackTimeMs, current]);

  const strip = (color: "w" | "b") => {
    const active = game?.status === "active" && (game.turn ?? game.fen.split(" ")[1]) === color;
    const ms = remainingMs(color);
    const time = formatClock(ms);
    const low = active && ms < 20000;
    return (
      <PlayerStrip
        color={color}
        active={active}
        extra={<Captured fen={game?.fen ?? START_FEN} color={color} />}
        name={(color === "w" ? game?.whiteName : game?.blackName) ?? "Opponent"}
        right={game && <Clock value={time} label={`${color === "w" ? "White" : "Black"} clock`} active={active} low={low} className="text-xl" />}
      />
    );
  };

  const review = async () => {
    if (!game || !moves.length) return;
    const myName = you === "w" ? `${game.whiteName} (you)` : `${game.blackName ?? "Black"} (you)`;
    const pgn = buildGamePgn({
      sans: moves,
      white: you === "w" ? myName : game.whiteName,
      black: you === "b" ? myName : (game.blackName ?? "?"),
      result: game.result,
      termination: game.termination ?? null,
      timeControl: standardTimeControl(game.timeControl),
      event: "KnightPath Online",
      date: new Date(),
    });
    try {
      const r = await postJson<{ latestId: string | null }>("/api/games", {
        source: "local",
        pgn,
        playerName: myName,
        externalId: `online:${game.id}`,
        userColor: you,
        result: game.result,
        termination: game.termination ?? null,
        timeControl: standardTimeControl(game.timeControl),
      });
      if (r.latestId) setReviewId(r.latestId);
      setNotice("Game saved to your history.");
    } catch (e) {
      fail(e);
    }
  };

  const oppColor = you === "w" ? "b" : "w";
  const drawOffered =
    game?.status === "active" &&
    (game.drawOffer === oppColor || (!game.drawOffer && game.result === `draw-offer-${oppColor}`));
  const drawOfferedByMe =
    game?.status === "active" &&
    (game.drawOffer === you || (!game.drawOffer && game.result === `draw-offer-${you}`));

  const currentTurn = game ? (game.turn ?? game.fen.split(" ")[1]) : null;
  const canMove = Boolean(game?.status === "active" && !inFlight && you && currentTurn === you);

  const side = (
    <>
      {tabs}
      {connectionError && (
        <div className="panel p-3 text-sm text-danger flex items-center justify-between gap-2" role="status">
          <span>{connectionError}</span>
          {current && (
            <button
              type="button"
              className="underline font-bold shrink-0"
              onClick={() => {
                setConnectionError("");
                void pollOnce(current);
              }}
            >
              Reconnect
            </button>
          )}
        </div>
      )}
      {msg && <p className="panel p-3 text-sm text-danger" role="alert">{msg}</p>}
      {notice && <p className="panel p-3 text-sm text-success" role="status">{notice}</p>}
      {game ? (
        <>
          <div className="panel p-4">
            <p className="font-extrabold text-lg">
              {game.status === "waiting"
                ? "Waiting for an opponent…"
                : game.status === "finished"
                  ? `Game over · ${game.result}${game.termination ? ` (${formatTermination(game.termination)})` : ""}`
                  : currentTurn === you
                    ? "Your move"
                    : "Opponent's move"}
            </p>
            {game.status === "waiting" && (
              <>
                <p className="text-sm text-muted mt-1">Invite a friend with code <b className="text-ink font-mono">{game.code}</b></p>
                <button
                  type="button"
                  className="btn btn-gray w-full mt-3"
                  onClick={() => {
                    setMsg("");
                    setNotice("");
                    navigator.clipboard
                      .writeText(`${location.origin}/play?join=${game.code}`)
                      .then(() => setNotice("Invite link copied."))
                      .catch(() => setMsg(`${location.origin}/play?join=${game.code}`));
                  }}
                >
                  Copy invite link
                </button>
                <button className="btn btn-gray w-full mt-2" disabled={inFlight} onClick={() => act(game.code, "cancel")}>Cancel game</button>
              </>
            )}
            {game.status === "active" && (
              <div className="grid grid-cols-2 gap-2 mt-3">
                <button
                  className={`btn ${confirming ? "!bg-danger text-on-danger" : "btn-gray"}`}
                  disabled={inFlight}
                  onClick={() => {
                    if (!confirming) return setConfirming(true);
                    setConfirming(false);
                    void act(game.code, "resign");
                  }}
                  onBlur={() => setConfirming(false)}
                >
                  {confirming ? "Sure?" : "🏳 Resign"}
                </button>
                {drawOffered ? (
                  <>
                    <button className="btn btn-gold" disabled={inFlight} onClick={() => act(game.code, "draw-accept")}>Accept draw</button>
                    <button className="btn btn-gray col-span-2" disabled={inFlight} onClick={() => act(game.code, "decline-draw")}>Decline draw</button>
                  </>
                ) : (
                  <button
                    className="btn btn-gray"
                    disabled={inFlight}
                    onClick={() => act(game.code, drawOfferedByMe ? "decline-draw" : "draw-offer")}
                  >
                    {drawOfferedByMe ? "Draw offered (cancel)" : "½ Offer draw"}
                  </button>
                )}
              </div>
            )}
            {game.status === "finished" && (
              <div className="space-y-2 mt-3">
                {game.hasOpponent && (
                  <button className="btn btn-gold w-full" disabled={inFlight || game.rematch === "mine"} onClick={() => act(game.code, "rematch")}>
                    {game.rematch === "mine" ? "Rematch offered…" : game.rematch === "theirs" ? "Accept rematch" : "Rematch"}
                  </button>
                )}
                {reviewId ? (
                  <Link className="btn btn-gold w-full" href={`/review/${reviewId}`}>Open Game Review</Link>
                ) : (
                  moves.length > 0 && <button className="btn btn-gray w-full" onClick={review}>Save for review</button>
                )}
                <button
                  className="btn btn-gray w-full"
                  onClick={() => {
                    setState(null);
                    persistCode(null);
                    setMsg("");
                    setNotice("");
                    void lobby();
                  }}
                >
                  Back to lobby
                </button>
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
            <button className="btn btn-gold btn-lg w-full" disabled={inFlight} onClick={quickMatch}>Quick match</button>
            <button className="btn btn-gray w-full" disabled={inFlight} onClick={create}>Create a game for a friend</button>
            <div className="flex gap-2">
              <input className="input font-mono uppercase" placeholder="Invite code" aria-label="Invite code" value={code} onChange={(e) => setCode(e.target.value)} />
              <button className="btn btn-gray" disabled={!code.trim() || inFlight} onClick={() => act(code.trim().toUpperCase(), "join")}>Join</button>
            </div>
            <p className="text-xs text-muted">Opponents are real people using this KnightPath site. If nobody is waiting, send the invite link to a friend or play a bot.</p>
          </div>
          <div className="panel p-4">
            <h2 className="font-extrabold">Open games</h2>
            {lobbyLoading ? <div className="mt-2" aria-busy="true"><Skeleton rows={2} /></div> : !open.length && <p className="text-sm text-muted mt-1">Nobody is waiting right now.</p>}
            {open.map((g) => (
              <div key={g.id} className="flex justify-between items-center mt-2 text-sm">
                <b>{g.whiteName} · {g.timeControl}</b>
                <button className="btn btn-gold !py-1.5" disabled={inFlight} onClick={() => act(g.code, "join")}>Join</button>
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

  // The board subtree is memoized so the 200 ms clock tick (which re-renders the
  // clocks and status text) no longer re-renders the 64-square grid on every tick.
  const onMove = useCallback(
    (from: string, to: string, p?: string) => {
      if (!game || !canMove) return;
      void act(game.code, "move", {
        uci: `${from}${to}${p ?? ""}`,
        expectedFen: game.fen,
        expectedPly: moves.length,
      });
    },
    [game, canMove, act, moves.length],
  );
  const boardNode = useMemo(
    () => (
      <Board
        fen={game?.fen ?? START_FEN}
        orientation={orientation}
        movable={canMove ? you : null}
        premove={game?.status === "active" && !inFlight ? you : null}
        lastMove={last}
        onMove={onMove}
      />
    ),
    [game, orientation, canMove, you, inFlight, last, onMove],
  );

  return (
    <BoardLayout
      top={strip(orientation === "w" ? "b" : "w")}
      bottom={strip(orientation)}
      board={boardNode}
      side={side}
    />
  );
}
