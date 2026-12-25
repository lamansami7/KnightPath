"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { Chess } from "chess.js";
import Board, { Piece, type Arrow, type Badge } from "./Board";
import { BoardLayout, Bubble, Captured, Chips, ClassIcon, Clock, MoveHistory, PlayerStrip } from "./ui";
import GameOver from "./GameOver";
import { Icons } from "./icons";
import { useAccount } from "./account";
import { postJson } from "@/lib/api-client";
import { BOT_GROUPS, STYLE_LABEL, adaptiveBots, botMove, eloLevel, engineBot, findBot, levelElo, shouldBotAcceptDraw, type Bot } from "@/lib/chess/bots";
import { identifyOpening } from "@/lib/chess/openings";
import { analyzePosition, disposeEngine, formatEval, winChance, type Eval } from "@/lib/chess/engine";
import { CLASSES, type Classification } from "@/lib/chess/review";
import { adjudicateFlagFall, applyLegalMove, gameOutcome, validateLegalFen } from "@/lib/chess/rules";
import { formatClock, parseMinuteTimeControl, settleMoveClock, type ClockPair } from "@/lib/chess/clock";
import { buildGamePgn, canUndoBotTurn, parseBotSave, replaySans, serializeBotSave, undoTargetLength } from "@/lib/chess/game-state";
import { play } from "@/lib/sound";

const TIMES = [["0", "No clock"], ["1+0", "1 min"], ["3+2", "3 | 2"], ["5+0", "5 min"], ["10+0", "10 min"], ["15+10", "15 | 10"]] as const;
const MARKS: [number, number][] = [[250, 1], [1000, 6], [1600, 12], [2000, 16], [2400, 20], [3200, 25]];
const SAVE_KEY = "kp-bot-game";
// A finished game whose server save has not succeeded yet. Kept across
// reloads so a failed save (offline, 500) never loses the finished game.
const PENDING_SAVE_KEY = "kp-bot-game-finished";
type Phase = "setup" | "playing" | "over";

/** Bot avatar. The repo ships no bot portrait files, so every bot uses the built-in mark rather than a broken image. */
function Face({ bot, size }: { bot: Bot; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className="shrink-0" aria-hidden>
      {[11, 17, 23, 29, 35].map((p) => (
        <g key={p} fill="#c9c7c5">
          <rect x={p} y="1" width="2.5" height="7" /><rect x={p} y="40" width="2.5" height="7" /><rect x="1" y={p} width="7" height="2.5" /><rect x="40" y={p} width="7" height="2.5" />
        </g>
      ))}
      <rect x="7" y="7" width="34" height="34" rx="4" fill="#4a4845" stroke="#c9c7c5" strokeWidth="2" />
      <text x="24" y="31" textAnchor="middle" fontSize="19" fontWeight="900" fill="#d6d5d4">{eloLevel(bot.elo)}</text>
      <path d="M32 9h7v7z" fill="var(--success)" />
    </svg>
  );
}

export default function BotGame({ tabs }: { tabs: ReactNode }) {
  const { user, ratings, bump } = useAccount();
  const [bot, setBot] = useState<Bot>(() => BOT_GROUPS[0].bots[2]);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [colorPick, setColorPick] = useState<"w" | "b" | "r">("w");
  const [time, setTime] = useState<string>("0");
  const [takebacks, setTakebacks] = useState(true);
  const [hints, setHints] = useState(true);
  const [showEval, setShowEval] = useState(false);
  const [coach, setCoach] = useState(false);
  const [options, setOptions] = useState(false);
  const [blindfold, setBlindfold] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const restored = useRef(false);
  const [phase, setPhase] = useState<Phase>("setup");
  const [me, setMe] = useState<"w" | "b">("w");
  const [flip, setFlip] = useState(false);
  const [sans, setSans] = useState<string[]>([]);
  const [view, setView] = useState<number | null>(null);
  const [clocks, setClocks] = useState<ClockPair>({ w: 0, b: 0 });
  const [botThinking, setBotThinking] = useState(false);
  const [ending, setEnding] = useState<{ result: string; reason: string } | null>(null);
  const [overlay, setOverlay] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<Eval | null>(null);
  const [feedback, setFeedback] = useState<{ ply: number; cls: Classification; best: string | null } | null>(null);
  const [chat, setChat] = useState("");
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [retryBot, setRetryBot] = useState(0);
  const [retrySaveTick, setRetrySaveTick] = useState(0);
  const [hasPendingSave, setHasPendingSave] = useState(false);

  const gameNo = useRef(0);
  const finishedRef = useRef(false);
  const externalIdRef = useRef<string>("");
  const pendingSaveRef = useRef<{ pgn: string; result: string; reason: string; me: "w" | "b"; bot: Bot; myName: string; externalId: string } | null>(null);
  const botAbortRef = useRef<AbortController | null>(null);

  // Authoritative clock state (no 100ms drift, no 10Hz localStorage writes)
  const clocksRef = useRef<ClockPair>({ w: 0, b: 0 });
  const clockHistoryRef = useRef<ClockPair[]>([{ w: 0, b: 0 }]);
  const turnStartedAtRef = useRef<number>(0);
  const phaseRef = useRef<Phase>("setup");
  const timeRef = useRef<string>("0");
  const sansRef = useRef<string[]>([]);
  const meRef = useRef<"w" | "b">("w");
  const botRef = useRef<Bot>(bot);
  const takebacksRef = useRef<boolean>(takebacks);
  const hintsRef = useRef<boolean>(hints);
  const turnRef = useRef<"w" | "b">("w");

  const myName = user?.chesscomUsername ?? user?.name ?? "You";
  const myNameRef = useRef<string>(myName);

  const chess = useMemo(() => {
    const replayed = replaySans(sans);
    return replayed ? replayed.chess : new Chess();
  }, [sans]);
  const history = useMemo(() => chess.history({ verbose: true }), [chess]);
  const fen = chess.fen();

  const viewing = view !== null && view < sans.length;
  const shownFen = viewing ? (view === 0 ? history[0].before : history[view - 1].after) : fen;
  const last = viewing ? (view === 0 ? null : history[view - 1]) : (history.at(-1) ?? null);
  const parsedTc = time === "0" ? null : parseMinuteTimeControl(time);
  const timed = Boolean(parsedTc?.valid);
  const base = timed && parsedTc?.valid ? parsedTc.baseSec : 0;
  const inc = timed && parsedTc?.valid ? parsedTc.incSec : 0;

  const persistNow = () => {
    if (!restored.current) return;
    try {
      if (phaseRef.current === "playing") {
        localStorage.setItem(
          SAVE_KEY,
          serializeBotSave({
            version: 1,
            name: botRef.current.name,
            elo: botRef.current.elo,
            me: meRef.current,
            time: timeRef.current,
            sans: sansRef.current,
            clocks: clocksRef.current,
            takebacks: takebacksRef.current,
            hints: hintsRef.current,
            savedAt: Date.now(),
          })
        );
      } else if (phaseRef.current !== "setup") {
        localStorage.removeItem(SAVE_KEY);
      }
    } catch {
      // Ignore storage quota / disabled storage errors
    }
  };

  // Sync latest values to refs outside render
  useEffect(() => {
    myNameRef.current = myName;
    botRef.current = bot;
    takebacksRef.current = takebacks;
    hintsRef.current = hints;
    phaseRef.current = phase;
    timeRef.current = time;
    sansRef.current = sans;
    meRef.current = me;
    turnRef.current = chess.turn();
  }, [myName, bot, takebacks, hints, phase, time, sans, me, chess]);

  // Cleanup Stockfish workers when leaving /play (Chromebook memory hygiene)
  useEffect(() => {
    return () => {
      botAbortRef.current?.abort();
      disposeEngine("play");
      disposeEngine("analysis");
    };
  }, []);

  // An unfinished game survives leaving the page or reloading.
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const raw = localStorage.getItem(SAVE_KEY);
        const saved = parseBotSave(raw);
        if (saved) {
          const foundBot = findBot(saved.name, saved.elo);
          setBot(foundBot);
          botRef.current = foundBot;
          setMe(saved.me);
          meRef.current = saved.me;
          setColorPick(saved.me);
          setTime(saved.time);
          timeRef.current = saved.time;
          setSans(saved.sans);
          sansRef.current = saved.sans;
          setTakebacks(saved.takebacks);
          takebacksRef.current = saved.takebacks;
          setHints(saved.hints);
          hintsRef.current = saved.hints;
          clocksRef.current = saved.clocks;
          clockHistoryRef.current = [saved.clocks];
          turnStartedAtRef.current = Date.now();
          setClocks(saved.clocks);
          finishedRef.current = false;
          externalIdRef.current = `bot:restored:${Date.now()}`;
          setChat("Welcome back! It's still the same game.");
          phaseRef.current = "playing";
          setPhase("playing");
        } else if (raw) {
          localStorage.removeItem(SAVE_KEY);
        }
        if (!saved) {
          // No live game to restore: retry any finished game that never
          // reached the server (saved in the outbox by finish()).
          try {
            const pendingRaw = localStorage.getItem(PENDING_SAVE_KEY);
            if (pendingRaw) {
              const pending = JSON.parse(pendingRaw) as Record<string, unknown>;
              const valid =
                typeof pending.pgn === "string" && pending.pgn.length > 0 &&
                (pending.result === "1-0" || pending.result === "0-1" || pending.result === "1/2-1/2") &&
                (pending.me === "w" || pending.me === "b") &&
                typeof pending.externalId === "string" && pending.externalId.length > 0;
              if (valid) {
                pendingSaveRef.current = {
                  pgn: pending.pgn as string,
                  result: pending.result as string,
                  reason: typeof pending.reason === "string" ? pending.reason : "completed",
                  me: pending.me as "w" | "b",
                  bot: botRef.current,
                  myName: typeof pending.myName === "string" ? pending.myName : myNameRef.current,
                  externalId: pending.externalId as string,
                };
                setHasPendingSave(true);
                setRetrySaveTick((n) => n + 1);
              } else {
                localStorage.removeItem(PENDING_SAVE_KEY);
              }
            }
          } catch {
            try {
              localStorage.removeItem(PENDING_SAVE_KEY);
            } catch {
              // ignore
            }
          }
        }
      } catch {
        try {
          localStorage.removeItem(SAVE_KEY);
        } catch {
          // ignore
        }
      }
      restored.current = true;
    });
  }, []);

  // Save on game transitions (moves, phase change, options change) — NEVER every 100ms!
  useEffect(() => {
    persistNow();
  }, [sans, phase, bot.name, bot.elo, me, time, takebacks, hints]);

  // Save when tab hides or page unloads so elapsed wall time is accounted for on resume.
  useEffect(() => {
    const onHide = () => persistNow();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        persistNow();
      } else if (phaseRef.current === "playing" && timeRef.current !== "0" && turnStartedAtRef.current > 0) {
        const now = Date.now();
        const turn = turnRef.current;
        const currentMs = turn === "w" ? clocksRef.current.w : clocksRef.current.b;
        const elapsed = Math.max(0, now - turnStartedAtRef.current);
        const remaining = Math.max(0, currentMs - elapsed);
        const nextClocks: ClockPair = { ...clocksRef.current, [turn]: remaining };
        clocksRef.current = nextClocks;
        turnStartedAtRef.current = now;
        setClocks(nextClocks);
      }
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const saveFinishedGame = useCallback(async (payload: NonNullable<typeof pendingSaveRef.current>) => {
    try {
      const r = await postJson<{ latestId: string | null }>("/api/games", {
        source: "local",
        pgn: payload.pgn,
        playerName: payload.myName,
        externalId: payload.externalId,
        userColor: payload.me,
        result: payload.result,
        termination: payload.reason,
      });
      if (r.latestId) setReviewId(r.latestId);
      try {
        localStorage.removeItem(PENDING_SAVE_KEY);
      } catch {
        // ignore
      }
      pendingSaveRef.current = null;
      setHasPendingSave(false);
      setError("");
      bump();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The game could not be saved.");
    }
  }, [bump]);

  useEffect(() => {
    if (!retrySaveTick || !pendingSaveRef.current) return;
    void saveFinishedGame(pendingSaveRef.current);
  }, [retrySaveTick, saveFinishedGame]);

  const finish = useCallback((result: string, reason: string, currentSans = sansRef.current) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    gameNo.current++;
    botAbortRef.current?.abort();
    setBotThinking(false);
    setPhase("over");
    setEnding({ result, reason });
    setOverlay(true);
    setView(null);
    const won = (result === "1-0" && meRef.current === "w") || (result === "0-1" && meRef.current === "b");
    play(won ? "win" : result === "1/2-1/2" ? "check" : "lose");
    setChat(result === "1/2-1/2" ? "A draw. Fair enough!" : won ? "Well played, you got me!" : "Good game! Want a rematch?");

    if (!currentSans.length) {
      try {
        localStorage.removeItem(SAVE_KEY);
      } catch {
        // ignore
      }
      return;
    }
    const botName = `${botRef.current.name} (bot)`;
    const currentMe = meRef.current;
    const tc = timeRef.current === "0" ? null : parseMinuteTimeControl(timeRef.current);
    const pgn = buildGamePgn({
      sans: currentSans,
      white: currentMe === "w" ? myNameRef.current : botName,
      black: currentMe === "b" ? myNameRef.current : botName,
      whiteElo: currentMe === "w" ? null : botRef.current.elo,
      blackElo: currentMe === "b" ? null : botRef.current.elo,
      result,
      termination: reason,
      timeControl: tc?.valid ? `${tc.baseSec}+${tc.incSec}` : "-",
      event: "KnightPath Bot Game",
      date: new Date(),
    });
    const extId = externalIdRef.current || `bot:${Date.now()}`;
    externalIdRef.current = extId;
    const payload = {
      pgn,
      result,
      reason,
      me: currentMe,
      bot: botRef.current,
      myName: myNameRef.current,
      externalId: extId,
    };
    pendingSaveRef.current = payload;
    setHasPendingSave(true);
    // Persist the finished game until the server confirms the save. The
    // in-progress save is dropped only now that the outbox copy exists, so
    // a reload between finish and a failed POST cannot lose the game.
    try {
      localStorage.setItem(
        PENDING_SAVE_KEY,
        JSON.stringify({
          pgn: payload.pgn,
          result: payload.result,
          reason: payload.reason,
          me: payload.me,
          myName: payload.myName,
          externalId: payload.externalId,
        })
      );
    } catch {
      // Storage unavailable/full: the in-memory retry path still applies.
    }
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // ignore
    }
    void saveFinishedGame(payload);
  }, [saveFinishedGame]);

  const clockExpired = useCallback(() => {
    if (phaseRef.current !== "playing" || finishedRef.current || !timed) return;
    const turn = turnRef.current;
    const now = Date.now();
    const currentMs = turn === "w" ? clocksRef.current.w : clocksRef.current.b;
    const elapsed = turnStartedAtRef.current > 0 ? Math.max(0, now - turnStartedAtRef.current) : 0;
    const remaining = Math.max(0, currentMs - elapsed);
    if (remaining > 0) return;
    const nextClocks: ClockPair = { ...clocksRef.current, [turn]: 0 };
    clocksRef.current = nextClocks;
    setClocks(nextClocks);
    const adj = adjudicateFlagFall(chess, turn);
    finish(adj.result, adj.termination);
  }, [chess, timed, finish]);

  const commitMove = useCallback((nextSan: string, mover: "w" | "b") => {
    if (phaseRef.current !== "playing" || finishedRef.current) return;
    const now = Date.now();
    let nextClocks = clocksRef.current;
    if (timed && turnStartedAtRef.current > 0) {
      const elapsed = Math.max(0, now - turnStartedAtRef.current);
      const settled = settleMoveClock(clocksRef.current, mover, elapsed, inc * 1000);
      if (settled.flagged) {
        clocksRef.current = settled.next;
        setClocks(settled.next);
        const adj = adjudicateFlagFall(chess, mover);
        finish(adj.result, adj.termination);
        return;
      }
      nextClocks = settled.next;
    }
    turnStartedAtRef.current = now;
    clocksRef.current = nextClocks;
    clockHistoryRef.current = [...clockHistoryRef.current, nextClocks];
    setClocks(nextClocks);

    const nextSans = [...sansRef.current, nextSan];
    sansRef.current = nextSans;
    setSans(nextSans);
    setView(null);

    // Check terminal conditions immediately on the resulting board
    const nextReplay = replaySans(nextSans);
    if (nextReplay) {
      const outcome = gameOutcome(nextReplay.chess);
      if (outcome.over) {
        const reasonLabel =
          outcome.termination === "threefold repetition"
            ? "repetition"
            : outcome.termination ?? "draw";
        finish(outcome.result, reasonLabel, nextSans);
      }
    }
  }, [chess, timed, inc, finish]);

  // Detect terminal position on replayed state (safety net)
  useEffect(() => {
    if (phase !== "playing" || finishedRef.current || !chess.isGameOver()) return;
    const outcome = gameOutcome(chess);
    if (outcome.over) {
      const timer = setTimeout(() => {
        if (phaseRef.current !== "playing" || finishedRef.current) return;
        const reasonLabel =
          outcome.termination === "threefold repetition"
            ? "repetition"
            : outcome.termination ?? "draw";
        finish(outcome.result, reasonLabel, sans);
      }, 0);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sans, phase]);

  // Table talk.
  useEffect(() => {
    const timer = setTimeout(() => {
      const m = history.at(-1);
      if (!m || phase !== "playing") return;
      const botMoved = m.color !== me;
      if (m.promotion) setChat(botMoved ? "A new queen for me!" : "Uh oh, a new queen.");
      else if (chess.isCheck()) setChat(botMoved ? "Check!" : "My king! Careful there.");
      else if (m.captured === "q") setChat(botMoved ? "I'll take that queen, thank you." : "Not my queen!");
      else if (m.captured && m.captured !== "p") setChat(botMoved ? "Mine now." : "Hey, I needed that.");
      else if (m.flags.includes("k") || m.flags.includes("q")) setChat(botMoved ? "Safety first." : "Nicely castled.");
    }, 0);
    return () => clearTimeout(timer);
  }, [sans.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bot turn execution with AbortSignal, legality re-verification, and thinking indicator.
  useEffect(() => {
    if (phase !== "playing" || finishedRef.current || chess.turn() === me || chess.isGameOver()) {
      setBotThinking(false);
      return;
    }
    const controller = new AbortController();
    botAbortRef.current?.abort();
    botAbortRef.current = controller;
    let cancelled = false;
    const id = gameNo.current;
    const started = Date.now();
    setBotThinking(true);

    botMove(fen, bot.elo, bot.style, { signal: controller.signal })
      .then(async (uci) => {
        if (!uci || cancelled || id !== gameNo.current || finishedRef.current) return;
        const pause = 450 + Math.random() * 450;
        const waitMs = Math.max(0, pause - (Date.now() - started));
        if (waitMs > 0) {
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, waitMs);
            controller.signal.addEventListener("abort", () => {
              clearTimeout(t);
              resolve();
            }, { once: true });
          });
        }
        if (cancelled || id !== gameNo.current || finishedRef.current || controller.signal.aborted) return;
        const check = validateLegalFen(fen);
        if (!check.ok || check.chess.isGameOver()) return;
        const made = applyLegalMove(check.chess, uci);
        if (!made) {
          setError(`${bot.name} could not complete its move. Tap Retry.`);
          setBotThinking(false);
          return;
        }
        setBotThinking(false);
        commitMove(made.san, made.color);
      })
      .catch((e) => {
        if (!cancelled && id === gameNo.current && !controller.signal.aborted && !finishedRef.current) {
          setBotThinking(false);
          setError(e instanceof Error ? e.message : "Computer opponent encountered an error.");
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, phase, me, bot.name, bot.elo, retryBot]);

  // Smooth authoritative clock ticker for BOTH players starting immediately when game starts!
  useEffect(() => {
    if (phase !== "playing" || !timed || finishedRef.current) return;
    if (turnStartedAtRef.current === 0) {
      turnStartedAtRef.current = Date.now();
    }
    const turn = chess.turn();
    const tick = setInterval(() => {
      if (phaseRef.current !== "playing" || finishedRef.current) return;
      const now = Date.now();
      const currentMs = turn === "w" ? clocksRef.current.w : clocksRef.current.b;
      const elapsed = Math.max(0, now - turnStartedAtRef.current);
      const remaining = Math.max(0, currentMs - elapsed);
      setClocks((prev) => (prev[turn] === remaining ? prev : { ...prev, [turn]: remaining }));
      if (remaining <= 0) {
        clearInterval(tick);
        clockExpired();
      }
    }, 100);
    return () => clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, timed, fen]);

  // Live evaluation bar (cancelled via AbortController on rapid navigation or unmount)
  useEffect(() => {
    if (!showEval || phase === "setup") return;
    const controller = new AbortController();
    analyzePosition(shownFen, { depth: 12, movetime: 300, signal: controller.signal })
      .then((r) => {
        if (!controller.signal.aborted && !r.cancelled) setEvaluation(r.eval);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [shownFen, showEval, phase]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (phase === "setup" || (e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "ArrowLeft") setView((v) => Math.max(0, (v ?? sans.length) - 1));
      else if (e.key === "ArrowRight") setView((v) => (v === null ? null : Math.min(sans.length, v + 1)));
      else if (e.key === "f") setFlip((f) => !f);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [phase, sans.length]);

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3500);
    return () => clearTimeout(t);
  }, [confirming]);

  const start = useCallback(() => {
    gameNo.current++;
    botAbortRef.current?.abort();
    finishedRef.current = false;
    setBotThinking(false);
    try {
      localStorage.removeItem(SAVE_KEY);
      localStorage.removeItem(PENDING_SAVE_KEY);
    } catch {
      // ignore
    }
    setConfirming(false);
    const color = colorPick === "r" ? (Math.random() < 0.5 ? "w" : "b") : colorPick;
    // `base` is `parsedTc.baseSec` (seconds), so the initial clock is seconds × 1000.
    const initMs = timed ? base * 1000 : 0;
    const initialClocks: ClockPair = { w: initMs, b: initMs };
    externalIdRef.current = `bot:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    pendingSaveRef.current = null;
    setHasPendingSave(false);
    setMe(color);
    meRef.current = color;
    setFlip(false);
    setSans([]);
    sansRef.current = [];
    setView(null);
    clocksRef.current = initialClocks;
    clockHistoryRef.current = [initialClocks];
    turnStartedAtRef.current = Date.now();
    setClocks(initialClocks);
    setEnding(null);
    setOverlay(false);
    setHint(null);
    setFeedback(null);
    setReviewId(null);
    setError("");
    setEvaluation(null);
    setChat(bot.line);
    setPhase("playing");
    phaseRef.current = "playing";
    play("start");
  }, [colorPick, timed, base, bot]);

  /** Coach mode: grade the move just played against the engine's choice. */
  const grade = useCallback(async (before: string, after: string, uci: string, color: "w" | "b", ply: number) => {
    const id = gameNo.current;
    const controller = new AbortController();
    try {
      const a = await analyzePosition(before, { depth: 14, movetime: 600, signal: controller.signal });
      if (id !== gameNo.current || a.cancelled) return;
      const b = await analyzePosition(after, { depth: 14, movetime: 600, signal: controller.signal });
      if (id !== gameNo.current || b.cancelled) return;
      const chance = (e: Eval) => (color === "w" ? winChance(e) : 100 - winChance(e));
      const loss = uci === a.bestMove ? 0 : Math.max(0, chance(a.eval) - chance(b.eval));
      const cls: Classification = uci === a.bestMove ? "best" : loss < 2 ? "excellent" : loss < 5 ? "good" : loss < 10 ? "inaccuracy" : loss < 20 ? "mistake" : "blunder";
      setFeedback({ ply, cls, best: a.bestMove });
    } catch {
      // coaching is optional
    }
  }, []);

  const onMove = useCallback((from: string, to: string, promotion?: string) => {
    if (phase !== "playing" || viewing || finishedRef.current || botThinking || chess.turn() !== me || chess.isGameOver()) {
      return;
    }
    const c = new Chess(fen);
    const made = applyLegalMove(c, `${from}${to}${promotion ?? ""}`);
    if (!made) return;
    setHint(null);
    setFeedback(null);
    setError("");
    commitMove(made.san, made.color);
    if (coach && phaseRef.current === "playing") {
      void grade(fen, c.fen(), `${from}${to}${made.promotion ?? ""}`, made.color, sans.length + 1);
    }
  }, [phase, viewing, botThinking, chess, me, fen, coach, commitMove, grade, sans.length]);

  const takeback = () => {
    if (phase !== "playing" || finishedRef.current || !takebacks) return;
    if (!canUndoBotTurn(sans.length, chess.turn(), me)) return;
    gameNo.current++;
    botAbortRef.current?.abort();
    setBotThinking(false);
    const targetLen = undoTargetLength(sans.length, chess.turn(), me);
    const nextSans = sans.slice(0, targetLen);
    const replayed = replaySans(nextSans);
    if (!replayed) return;
    setTakebacks(false);
    sansRef.current = nextSans;
    setSans(nextSans);
    setHint(null);
    setFeedback(null);
    setView(null);
    setError("");

    // Restore clocks to their exact values at `targetLen`
    const restoredClocks = clockHistoryRef.current[Math.min(targetLen, clockHistoryRef.current.length - 1)] ?? clocksRef.current;
    clockHistoryRef.current = clockHistoryRef.current.slice(0, targetLen + 1);
    clocksRef.current = restoredClocks;
    turnStartedAtRef.current = Date.now();
    setClocks(restoredClocks);
  };

  const offerDraw = () => {
    if (phase !== "playing" || finishedRef.current) return;
    const whiteEvalCp = evaluation?.mate != null
      ? (evaluation.mate > 0 ? 10000 : -10000)
      : (evaluation?.cp);
    if (shouldBotAcceptDraw(fen, bot.elo, whiteEvalCp)) {
      finish("1/2-1/2", "draw by agreement");
    } else {
      setChat("Not yet! Let's keep playing.");
    }
  };

  const askHint = async () => {
    if (phase !== "playing" || chess.turn() !== me || botThinking) return;
    const id = gameNo.current;
    try {
      const r = await analyzePosition(fen, { depth: 14, movetime: 700 });
      if (id !== gameNo.current || r.cancelled) return;
      setHint(r.bestMove);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No hint available.");
    }
  };

  const orientation = ((phase === "setup" ? (colorPick === "b" ? "b" : "w") : me) === "w") !== flip ? "w" : "b";

  const strip = (color: "w" | "b") => {
    const mine = color === (phase === "setup" ? (colorPick === "b" ? "b" : "w") : me);
    const active = phase === "playing" && chess.turn() === color;
    return (
      <PlayerStrip
        name={mine ? myName : bot.name}
        rating={mine ? (ratings?.rapid ?? null) : bot.elo}
        avatar={mine ? (user?.avatar ?? null) : <Face bot={bot} size={40} />}
        color={color}
        active={active}
        extra={phase !== "setup" && <Captured fen={shownFen} color={color} />}
        right={timed && phase !== "setup" && <Clock value={formatClock(clocks[color])} label={`${mine ? "Your" : `${bot.name}'s`} clock`} active={active} low={clocks[color] < 20000} />}
      />
    );
  };

  const groups = [{ title: "Adaptive", bots: adaptiveBots(ratings?.rapid ?? 800) }, ...BOT_GROUPS];
  const level = eloLevel(bot.elo);
  const opening = identifyOpening(sans);
  const statusLine = botThinking
    ? `${bot.name} is thinking…`
    : (opening?.name ?? (sans.length ? "Middlegame" : "Starting position"));

  const side = (
    <div className="panel flex flex-col min-h-0 lg:h-full overflow-hidden">
      <div className="relative shrink-0">{tabs}</div>
      <div className="flex items-start gap-3 px-5 pt-4 pb-3">
        <div>
          <div key={bot.name} className="pop"><Face bot={bot} size={phase === "setup" ? 96 : 64} /></div>
          <p className="mt-2 text-[17px] font-extrabold whitespace-nowrap">{bot.name} <span className="ml-1 text-muted font-medium">{bot.elo}</span></p>
        </div>
        <div className="flex-1 min-w-0">
          <Bubble key={chat || bot.line} tone="light" tail live className="relative px-3 py-2 text-sm pop">{phase === "setup" ? bot.line : chat}</Bubble>
          {bot.style && bot.image && <p className="mt-1.5 text-xs font-bold text-muted">{STYLE_LABEL[bot.style]}</p>}
        </div>
      </div>

      {phase === "setup" ? (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-1 space-y-1.5 max-lg:max-h-[50vh]">
            {groups.map((g) => (
              <div key={g.title} className="rounded-lg bg-panel2">
                <button className="flex w-full h-[50px] items-center gap-4 pl-0 pr-4 font-extrabold text-[15px] transition hover:brightness-125" onClick={() => setOpenGroup(openGroup === g.title ? null : g.title)} aria-expanded={openGroup === g.title}>
                  <span className="h-[50px] w-[50px] shrink-0 flex items-center justify-center rounded-l-lg bg-panel3 p-1"><Face bot={g.bots[g.title === "Beginner" ? 0 : g.bots.length - 1]} size={42} /></span>
                  <span className="flex-1 text-left">{g.title}</span>
                  <span className="text-sm font-medium text-muted">{g.bots.length} bots</span>
                </button>
                {openGroup === g.title && (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 p-2">
                    {g.bots.map((b, i) => (
                      <button key={b.name} onClick={() => { setBot(b); play("move"); }} aria-label={`${b.name} ${b.elo}`} title={`${b.name} · ${b.elo}`} style={{ animationDelay: `${i * 30}ms` }} className={`rise rounded-lg border-[3px] transition hover:-translate-y-1 ${bot.name === b.name && bot.elo === b.elo ? "border-gold" : "border-transparent"}`}>
                        <span className="flex w-full aspect-square items-center justify-center rounded-[5px] bg-panel3 p-1"><Face bot={b} size={40} /></span>
                        <span className="block text-[11px] font-bold text-muted">{b.elo}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div className="rounded-lg bg-panel2 px-4 py-3">
              <p className="flex justify-between font-extrabold"><span>Engine</span><span className="text-sm font-medium text-muted">25 bots</span></p>
              <div className="relative mt-4 h-8">
                {MARKS.map(([v, l]) => <span key={v} className="absolute top-[9px] h-2.5 w-px bg-success" style={{ left: `calc(14px + (100% - 28px) * ${(l - 1) / 24})` }} />)}
                <input type="range" min={1} max={25} value={level} onChange={(e) => { setBot(engineBot(Number(e.target.value))); play("tick"); }} className="rating-slider absolute top-3" style={{ "--fill": `${((level - 1) / 24) * 100}%` } as CSSProperties} aria-label="Engine level" aria-valuetext={`Level ${level}, rating ${levelElo(level)}`} />
              </div>
              <div className="relative h-4 text-[11px] text-muted">
                {MARKS.map(([v, l], i) => <span key={v} className="absolute" style={{ left: `calc(14px + (100% - 28px) * ${(l - 1) / 24})`, transform: `translateX(${i === 0 ? "-14px" : i === MARKS.length - 1 ? "calc(-100% + 14px)" : "-50%"})` }}>{v}</span>)}
              </div>
            </div>
          </div>
          <div className="p-3 space-y-3">
            {options && (
              <div className="rounded-lg bg-panel2 p-3 space-y-3 pop">
                <Chips value={time} onChange={setTime} options={TIMES} />
                <div className="grid grid-cols-2 gap-1.5 text-sm font-bold">
                  {([["Takebacks", takebacks, setTakebacks], ["Hints", hints, setHints], ["Eval bar", showEval, setShowEval], ["Coach my moves", coach, setCoach], ["Blindfold", blindfold, setBlindfold]] as const).map(([label, on, set]) => (
                    <label key={label} className="flex items-center gap-2"><input type="checkbox" className="w-4 h-4 accent-gold" checked={on} onChange={(e) => set(e.target.checked)} />{label}</label>
                  ))}
                </div>
                <p className="text-xs text-muted">Bot ratings are approximate.</p>
              </div>
            )}
            <div className="flex gap-2">
              <button className="btn btn-gray flex-1 !justify-between" onClick={() => setOptions(!options)} aria-expanded={options}><span className="inline-flex items-center gap-2">{Icons.timer(16)}Options · {TIMES.find((t) => t[0] === time)![1]}</span><span>{options ? "▴" : "▾"}</span></button>
              {([["w", "wK"], ["r", "?"], ["b", "bK"]] as const).map(([v, code]) => (
                <button key={v} onClick={() => setColorPick(v)} aria-pressed={colorPick === v} aria-label={v === "r" ? "Random color" : v === "w" ? "Play white" : "Play black"} className={`w-11 h-11 rounded-md bg-panel3 border-2 text-xl font-extrabold transition hover:brightness-125 ${colorPick === v ? "border-gold" : "border-transparent"}`}>
                  {code === "?" ? "?" : <Piece code={code} className="w-full h-full" />}
                </button>
              ))}
            </div>
            <button className="btn btn-gold btn-lg w-full !h-16" onClick={start}>Play</button>
          </div>
        </>
      ) : (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto px-3 max-lg:max-h-60">
            {feedback && (
              <div className="mb-2 flex items-center gap-2 rounded-lg bg-panel2 p-2.5 text-sm font-bold pop">
                <ClassIcon cls={feedback.cls} />
                <span className="flex-1">Coach: {sans[feedback.ply - 1]} · {CLASSES[feedback.cls].label}</span>
                {["mistake", "blunder"].includes(feedback.cls) && takebacks && phase === "playing" && <button className="underline" onClick={takeback}>Take back</button>}
              </div>
            )}
            <p className="px-2 pb-1 text-xs font-bold text-muted truncate">{statusLine}</p>
            <MoveHistory moves={sans} selected={view ?? sans.length} onSelect={setView} empty={me === "w" ? "Your move. Drag or click a piece." : `${bot.name} moves first.`} className="text-[15px]" />
            {showEval && evaluation && <p className="text-sm text-muted mt-2">Evaluation: <b className="text-ink">{formatEval(evaluation)}</b></p>}
            {error && (
              <div className="mt-2 rounded-lg border border-danger/40 p-3 text-sm text-danger" role="alert">
                <p>{error}</p>
                <div className="mt-1 flex gap-3">
                  {hasPendingSave && <button type="button" className="underline font-bold" onClick={() => setRetrySaveTick((n) => n + 1)}>Retry save</button>}
                  {phase === "playing" && <button type="button" className="underline font-bold" onClick={() => { setError(""); setRetryBot((n) => n + 1); }}>Retry</button>}
                </div>
              </div>
            )}
          </div>
          <div className="p-3 space-y-2">
            <div className="grid grid-cols-5 gap-1.5">
              <button className="btn btn-gray !px-0" aria-label="First move" onClick={() => setView(0)} disabled={!sans.length}>⏮</button>
              <button className="btn btn-gray !px-0" aria-label="Previous move" onClick={() => setView(Math.max(0, (view ?? sans.length) - 1))} disabled={!sans.length}>◀</button>
              <button className="btn btn-gray !px-0" aria-label="Next move" onClick={() => setView(view === null ? null : Math.min(sans.length, view + 1))} disabled={!viewing}>▶</button>
              <button className="btn btn-gray !px-0" aria-label="Latest move" onClick={() => setView(null)} disabled={!viewing}>⏭</button>
              <button className="btn btn-gray !px-0" aria-label="Flip board" onClick={() => setFlip(!flip)}>⇅</button>
            </div>
            {phase === "playing" ? (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  <button className="btn btn-gray" disabled={!takebacks || !canUndoBotTurn(sans.length, chess.turn(), me)} onClick={takeback}>↩ Undo</button>
                  <button className="btn btn-gray" disabled={!hints || chess.turn() !== me || botThinking} onClick={askHint}>💡 Hint</button>
                  <button
                    className={`btn ${confirming ? "!bg-danger text-on-danger" : "btn-gray"}`}
                    onClick={() => {
                      if (!sans.length) {
                        gameNo.current++;
                        botAbortRef.current?.abort();
                        setBotThinking(false);
                        try {
                          localStorage.removeItem(SAVE_KEY);
                        } catch {
                          // ignore
                        }
                        setPhase("setup");
                        return;
                      }
                      if (!confirming) return setConfirming(true);
                      setConfirming(false);
                      finish(me === "w" ? "0-1" : "1-0", "resignation");
                    }}
                  >
                    {!sans.length ? "✕ Abort" : confirming ? "Sure?" : "🏳 Resign"}
                  </button>
                </div>
                {sans.length >= 4 && (
                  <button className="btn btn-gray w-full text-sm" onClick={offerDraw}>½ Offer draw</button>
                )}
              </div>
            ) : (
              <>
                {reviewId && <Link href={`/review/${reviewId}`} className="btn btn-gold btn-lg w-full">Game Review</Link>}
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn btn-gray" onClick={start}>Rematch</button>
                  <button className="btn btn-gray" onClick={() => { gameNo.current++; try { localStorage.removeItem(SAVE_KEY); } catch {} setPhase("setup"); setSans([]); sansRef.current = []; setEnding(null); setFeedback(null); }}>{Icons.bots(18)} New bot</button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );

  const won = !!ending && ((ending.result === "1-0" && me === "w") || (ending.result === "0-1" && me === "b"));

  // The board subtree is memoized so the 100 ms clock tick (which re-renders the
  // clocks and side panel) no longer re-renders the 64-square grid on every tick.
  // All inputs below are stable between ticks; they change only on real events.
  const boardNode = useMemo(() => {
    const arrowsNow: Arrow[] = hint && !viewing ? [{ uci: hint, color: "#81b64c" }] : [];
    const badgesNow: Badge[] = [];
    if (feedback && !viewing && sans.length >= feedback.ply && sans.length <= feedback.ply + 1 && history[feedback.ply - 1]) {
      badgesNow.push({ square: history[feedback.ply - 1].to, cls: feedback.cls });
    }
    if (ending && ending.result !== "1/2-1/2" && !viewing) {
      for (const p of chess.board().flat()) {
        if (p?.type === "k") badgesNow.push({ square: p.square, symbol: (ending.result === "1-0") === (p.color === "w") ? "♛" : "#", color: (ending.result === "1-0") === (p.color === "w") ? "#81b64c" : "#fa412d" });
      }
    }
    const canAct = phase === "playing" && !viewing && !botThinking && chess.turn() === me;
    return (
      <Board
        fen={shownFen}
        orientation={orientation}
        movable={canAct ? me : null}
        premove={canAct ? me : null}
        onMove={onMove}
        lastMove={last}
        arrows={arrowsNow}
        badges={badgesNow}
        blindfold={blindfold && phase === "playing"}
        overlay={overlay && ending && (
          <GameOver
            title={ending.result === "1/2-1/2" ? "Draw" : won ? "You Won!" : "You Lost"}
            subtitle={`by ${ending.reason}`}
            celebrate={won}
            onClose={() => setOverlay(false)}
          >
            <div className="flex items-center justify-center gap-4 my-3"><Face bot={bot} size={56} /><span className="font-extrabold text-lg">{ending.result}</span></div>
            {reviewId && <Link href={`/review/${reviewId}`} className="btn btn-gold w-full">Game Review</Link>}
            <button className="btn btn-gray w-full mt-2" onClick={start}>Rematch</button>
          </GameOver>
        )}
      />
    );
  }, [shownFen, orientation, phase, viewing, botThinking, chess, me, onMove, last, hint, feedback, sans, history, ending, blindfold, overlay, won, reviewId, bot, start]);

  return (
    <BoardLayout
      fill
      top={strip(orientation === "w" ? "b" : "w")}
      bottom={strip(orientation)}
      board={boardNode}
      side={side}
    />
  );
}
