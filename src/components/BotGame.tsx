"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { Chess } from "chess.js";
import Board, { Piece, type Arrow, type Badge } from "./Board";
import { BoardLayout, Captured, Chips, ClassIcon, PlayerStrip, San } from "./ui";
import GameOver from "./GameOver";
import { Icons } from "./icons";
import { useAccount } from "./account";
import { postJson } from "@/lib/api-client";
import { BOT_GROUPS, STYLE_LABEL, adaptiveBots, botMove, eloLevel, engineBot, findBot, levelElo, type Bot } from "@/lib/chess/bots";
import { identifyOpening } from "@/lib/chess/openings";
import { analyzePosition, formatEval, winChance, type Eval } from "@/lib/chess/engine";
import { CLASSES, type Classification } from "@/lib/chess/review";
import { play } from "@/lib/sound";

const TIMES = [["0", "No clock"], ["1+0", "1 min"], ["3+2", "3 | 2"], ["5+0", "5 min"], ["10+0", "10 min"], ["15+10", "15 | 10"]] as const;
const MARKS: [number, number][] = [[250, 1], [1000, 6], [1600, 12], [2000, 16], [2400, 20], [3200, 25]];
// The unfinished-game slot is scoped per account: on a shared Chromebook the
// next signed-in student must not inherit someone else's half-played bot game.
const SAVE_KEY = "kp-bot-game";
type Phase = "setup" | "playing" | "over";

function clock(ms: number) {
  if (ms < 20000) return `0:${(ms / 1000).toFixed(1).padStart(4, "0")}`;
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Bot portraits: no /bots/*.jpg files ship with KnightPath, so every named
 * bot's image 404s. Render the photo only if it actually loads; otherwise
 * fall back to the drawn avatar (elo badge) instead of a broken-image icon.
 */
function FaceSvg({ bot, size }: { bot: Bot; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className="shrink-0 rounded-lg" aria-hidden>
      {[11, 17, 23, 29, 35].map((p) => (
        <g key={p} fill="#c9c7c5">
          <rect x={p} y="1" width="2.5" height="7" /><rect x={p} y="40" width="2.5" height="7" /><rect x="1" y={p} width="7" height="2.5" /><rect x="40" y={p} width="7" height="2.5" />
        </g>
      ))}
      <rect x="7" y="7" width="34" height="34" rx="4" fill="#4a4845" stroke="#c9c7c5" strokeWidth="2" />
      <text x="24" y="31" textAnchor="middle" fontSize="19" fontWeight="900" fill="#d6d5d4">{eloLevel(bot.elo)}</text>
      <path d="M32 9h7v7z" fill="#81b64c" />
    </svg>
  );
}

function Face({ bot, size }: { bot: Bot; size: number }) {
  const [broken, setBroken] = useState(false);
  const [prevImage, setPrevImage] = useState(bot.image);
  if (prevImage !== bot.image) {
    setPrevImage(bot.image);
    setBroken(false);
  }
  if (bot.image && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={bot.image} alt="" className="rounded-lg object-cover shrink-0" style={{ width: size, height: size }} onError={() => setBroken(true)} />;
  }
  return <FaceSvg bot={bot} size={size} />;
}

/** Picker thumbnail with the same graceful fallback as Face. */
function BotThumb({ bot, className }: { bot: Bot; className?: string }) {
  const [broken, setBroken] = useState(false);
  const [prevImage, setPrevImage] = useState(bot.image);
  if (prevImage !== bot.image) {
    setPrevImage(bot.image);
    setBroken(false);
  }
  if (bot.image && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={bot.image} alt="" className={className} onError={() => setBroken(true)} />;
  }
  return (
    <span className={`flex items-center justify-center bg-panel3 font-black text-gold ${className ?? ""}`} aria-hidden>
      <FaceSvg bot={bot} size={48} />
    </span>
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
  const [clocks, setClocks] = useState({ w: 0, b: 0 });
  const [ending, setEnding] = useState<{ result: string; reason: string } | null>(null);
  const [overlay, setOverlay] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [evaluation, setEvaluation] = useState<Eval | null>(null);
  const [feedback, setFeedback] = useState<{ ply: number; cls: Classification; best: string | null } | null>(null);
  const [chat, setChat] = useState("");
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [retryBot, setRetryBot] = useState(0);
  const gameNo = useRef(0);

  const myName = user?.chesscomUsername ?? user?.name ?? "You";
  const saveKey = user && !user.isAnonymous ? `${SAVE_KEY}:${user.id}` : `${SAVE_KEY}:guest`;
  const chess = useMemo(() => {
    const c = new Chess();
    for (const s of sans) c.move(s);
    return c;
  }, [sans]);
  const history = useMemo(() => chess.history({ verbose: true }), [chess]);
  const fen = chess.fen();
  const viewing = view !== null && view < sans.length;
  const shownFen = viewing ? (view === 0 ? history[0].before : history[view - 1].after) : fen;
  const last = viewing ? (view === 0 ? null : history[view - 1]) : (history.at(-1) ?? null);
  const [base, inc] = time.split("+").map(Number);
  const timed = base > 0;

  // An unfinished game survives leaving the page or reloading.
  useEffect(() => {
    queueMicrotask(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(saveKey) ?? "null");
      if (saved?.sans?.length) {
        setBot(findBot(saved.name, saved.elo));
        setMe(saved.me);
        setColorPick(saved.me);
        setTime(saved.time);
        setSans(saved.sans);
        setClocks(saved.clocks);
        setTakebacks(saved.takebacks);
        setHints(saved.hints);
        setChat("Welcome back! It's still the same game.");
        setPhase("playing");
      }
    } catch {
      localStorage.removeItem(saveKey);
    }
    restored.current = true;
    });
    // Runs once on mount; saveKey is fixed by then because the app shell
    // only renders pages after the account request has settled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    if (phase === "playing" && sans.length) localStorage.setItem(saveKey, JSON.stringify({ name: bot.name, elo: bot.elo, me, time, sans, clocks, takebacks, hints }));
    else if (phase !== "setup") localStorage.removeItem(saveKey);
  }, [sans, clocks, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = async (result: string, reason: string) => {
    setPhase("over");
    setEnding({ result, reason });
    setOverlay(true);
    setView(null);
    const won = (result === "1-0" && me === "w") || (result === "0-1" && me === "b");
    play(won ? "win" : result === "1/2-1/2" ? "check" : "lose");
    setChat(result === "1/2-1/2" ? "A draw. Fair enough!" : won ? "Well played, you got me!" : "Good game! Want a rematch?");
    if (!sans.length) return;
    const record = new Chess();
    for (const s of sans) record.move(s);
    const botName = `${bot.name} (bot)`;
    const now = new Date().toISOString();
    record.header("Event", "KnightPath Bot Game", "Site", "KnightPath", "Date", now.slice(0, 10).replace(/-/g, "."), "UTCTime", now.slice(11, 19), "White", me === "w" ? myName : botName, "Black", me === "b" ? myName : botName, me === "w" ? "BlackElo" : "WhiteElo", String(bot.elo), "Result", result, "Termination", reason, "TimeControl", timed ? `${base * 60}+${inc}` : "-");
    try {
      const r = await postJson<{ latestId: string }>("/api/games", { source: "local", pgn: record.pgn(), playerName: myName });
      setReviewId(r.latestId);
      bump();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The game could not be saved.");
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
    if (phase !== "playing" || !chess.isGameOver()) return;
    if (chess.isCheckmate()) void finish(chess.turn() === "w" ? "0-1" : "1-0", "checkmate");
    else void finish("1/2-1/2", chess.isStalemate() ? "stalemate" : chess.isThreefoldRepetition() ? "repetition" : chess.isInsufficientMaterial() ? "insufficient material" : "the fifty-move rule");
    }, 0);
    return () => clearTimeout(timer);
  }, [sans, phase]); // eslint-disable-line react-hooks/exhaustive-deps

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

  useEffect(() => {
    if (phase !== "playing" || chess.turn() === me || chess.isGameOver()) return;
    let cancelled = false;
    const id = gameNo.current;
    const started = Date.now();
    botMove(fen, bot.elo, bot.style)
      .then(async (uci) => {
        const pause = 450 + Math.random() * 500;
        await new Promise((r) => setTimeout(r, Math.max(0, pause - (Date.now() - started))));
        if (cancelled || id !== gameNo.current) return;
        const next = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        setSans((s) => [...s, next.san]);
        setView(null);
        if (inc) setClocks((c) => ({ ...c, [next.color]: c[next.color] + inc * 1000 }));
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [fen, phase, me, retryBot]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase !== "playing" || !timed || !sans.length) return;
    let previous = Date.now();
    const turn = chess.turn();
    const t = setInterval(() => {
      const now = Date.now();
      const spent = now - previous;
      previous = now;
      setClocks((c) => ({ ...c, [turn]: Math.max(0, c[turn] - spent) }));
    }, 100);
    return () => clearInterval(t);
  }, [phase, timed, fen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setTimeout(() => {
    if (phase === "playing" && timed && (clocks.w === 0 || clocks.b === 0)) void finish(clocks.w === 0 ? "0-1" : "1-0", "time");
    }, 0);
    return () => clearTimeout(timer);
  }, [clocks, phase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!showEval || phase === "setup") return;
    const controller = new AbortController();
    analyzePosition(shownFen, { depth: 12, movetime: 300, signal: controller.signal })
      .then((r) => !controller.signal.aborted && setEvaluation(r.eval))
      .catch(() => {});
    return () => {
      controller.abort();
    };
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

  const start = () => {
    gameNo.current++;
    localStorage.removeItem(saveKey);
    setConfirming(false);
    const color = colorPick === "r" ? (Math.random() < 0.5 ? "w" : "b") : colorPick;
    setMe(color);
    setFlip(false);
    setSans([]);
    setView(null);
    setClocks({ w: base * 60000, b: base * 60000 });
    setEnding(null);
    setOverlay(false);
    setHint(null);
    setFeedback(null);
    setReviewId(null);
    setError("");
    setEvaluation(null);
    setChat(bot.line);
    setPhase("playing");
    play("start");
  };

  /** Coach mode: grade the move just played against the engine's choice. */
  const grade = async (before: string, after: string, uci: string, color: "w" | "b", ply: number) => {
    const id = gameNo.current;
    try {
      const a = await analyzePosition(before, { depth: 14, movetime: 600 });
      const b = await analyzePosition(after, { depth: 14, movetime: 600 });
      if (id !== gameNo.current) return;
      const chance = (e: Eval) => (color === "w" ? winChance(e) : 100 - winChance(e));
      const loss = uci === a.bestMove ? 0 : Math.max(0, chance(a.eval) - chance(b.eval));
      const cls: Classification = uci === a.bestMove ? "best" : loss < 2 ? "excellent" : loss < 5 ? "good" : loss < 10 ? "inaccuracy" : loss < 20 ? "mistake" : "blunder";
      setFeedback({ ply, cls, best: a.bestMove });
    } catch {
      // coaching is optional
    }
  };

  const onMove = (from: string, to: string, promotion?: string) => {
    const c = new Chess(fen);
    const made = c.move({ from, to, promotion });
    setHint(null);
    setFeedback(null);
    setSans((s) => [...s, made.san]);
    if (inc) setClocks((t) => ({ ...t, [made.color]: t[made.color] + inc * 1000 }));
    if (coach) void grade(fen, c.fen(), from + to + (promotion ?? ""), made.color, sans.length + 1);
  };

  const takeback = () => {
    gameNo.current++;
    const count = chess.turn() === me ? 2 : 1;
    setSans((s) => s.slice(0, Math.max(0, s.length - count)));
    setHint(null);
    setFeedback(null);
    setView(null);
  };

  const askHint = async () => {
    try {
      const r = await analyzePosition(fen, { depth: 14, movetime: 700 });
      setHint(r.bestMove);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No hint available.");
    }
  };

  const orientation = ((phase === "setup" ? (colorPick === "b" ? "b" : "w") : me) === "w") !== flip ? "w" : "b";
  const arrows: Arrow[] = hint && !viewing ? [{ uci: hint, color: "#81b64c" }] : [];
  const badges: Badge[] = [];
  if (feedback && !viewing && sans.length >= feedback.ply && sans.length <= feedback.ply + 1) badges.push({ square: history[feedback.ply - 1].to, cls: feedback.cls });
  if (ending && ending.result !== "1/2-1/2" && !viewing) {
    for (const p of chess.board().flat()) {
      if (p?.type === "k") badges.push({ square: p.square, symbol: (ending.result === "1-0") === (p.color === "w") ? "♛" : "#", color: (ending.result === "1-0") === (p.color === "w") ? "#81b64c" : "#fa412d" });
    }
  }

  const strip = (color: "w" | "b") => {
    const mine = color === (phase === "setup" ? (colorPick === "b" ? "b" : "w") : me);
    return (
      <PlayerStrip
        name={mine ? myName : bot.name}
        rating={mine ? (ratings?.rapid ?? null) : bot.elo}
        avatar={mine ? (user?.avatar ?? null) : <Face bot={bot} size={40} />}
        extra={phase !== "setup" && <Captured fen={shownFen} color={color} />}
        right={timed && phase !== "setup" && <span className={`inline-block min-w-24 text-right rounded px-3 py-1.5 text-2xl font-extrabold font-mono transition-colors ${chess.turn() === color && phase === "playing" ? (clocks[color] < 20000 ? "bg-[#fa412d] text-white" : "bg-white text-black") : "bg-panel text-muted"}`}>{clock(clocks[color])}</span>}
      />
    );
  };

  const groups = [{ title: "Adaptive", bots: adaptiveBots(ratings?.rapid ?? 800) }, ...BOT_GROUPS];
  const level = eloLevel(bot.elo);
  const opening = identifyOpening(sans);

  const side = (
    <div className="panel flex flex-col min-h-0 lg:h-full overflow-hidden">
      <div className="relative shrink-0">{tabs}</div>
      <div className="flex items-start gap-3 px-5 pt-4 pb-3">
        <div>
          <div key={bot.name} className="pop"><Face bot={bot} size={phase === "setup" ? 96 : 64} /></div>
          <p className="mt-2 text-[17px] font-extrabold whitespace-nowrap">{bot.name} <span className="ml-1 text-muted font-medium">{bot.elo}</span></p>
        </div>
        <div className="flex-1 min-w-0">
          <p key={chat || bot.line} className="relative rounded-xl rounded-tl-none bg-white px-3 py-2 text-sm text-[#262421] pop">{phase === "setup" ? bot.line : chat}</p>
          {bot.style && bot.image && <p className="mt-1.5 text-xs font-bold text-muted">{STYLE_LABEL[bot.style]}</p>}
        </div>
      </div>

      {phase === "setup" ? (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-1 space-y-1.5 max-lg:max-h-[50vh]">
            {groups.map((g) => (
              <div key={g.title} className="rounded-lg bg-panel2">
                <button className="flex w-full h-[50px] items-center gap-4 pl-0 pr-4 font-extrabold text-[15px] transition hover:brightness-125" onClick={() => setOpenGroup(openGroup === g.title ? null : g.title)} aria-expanded={openGroup === g.title}>
                  <BotThumb bot={g.bots[g.title === "Beginner" ? 0 : g.bots.length - 1]} className="h-[50px] w-[50px] shrink-0 rounded-l-lg overflow-hidden [&>svg]:w-full [&>svg]:h-full" />
                  <span className="flex-1 text-left">{g.title}</span>
                  <span className="text-sm font-medium text-muted">{g.bots.length} bots</span>
                </button>
                {openGroup === g.title && (
                  <div className="grid grid-cols-5 gap-1.5 p-2">
                    {g.bots.map((b, i) => (
                      <button key={b.name} onClick={() => { setBot(b); play("move"); }} aria-label={`${b.name} ${b.elo}`} title={`${b.name} · ${b.elo}`} style={{ animationDelay: `${i * 30}ms` }} className={`rise rounded-lg border-[3px] transition hover:-translate-y-1 ${bot.name === b.name && bot.elo === b.elo ? "border-gold" : "border-transparent"}`}>
                        <BotThumb bot={b} className="w-full aspect-square rounded-[5px] overflow-hidden [&>svg]:w-full [&>svg]:h-full" />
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
                {MARKS.map(([v, l]) => <span key={v} className="absolute top-[9px] h-2.5 w-px bg-[#81b64c]" style={{ left: `calc(14px + (100% - 28px) * ${(l - 1) / 24})` }} />)}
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
              <button className="btn btn-gray flex-1 !justify-between" onClick={() => setOptions(!options)} aria-expanded={options}><span>⏱ Options · {TIMES.find((t) => t[0] === time)![1]}</span><span>{options ? "▴" : "▾"}</span></button>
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
            <p className="px-2 pb-1 text-xs font-bold text-muted truncate">{opening?.name ?? (sans.length ? "Middlegame" : "Starting position")}</p>
            <div className="grid grid-cols-[2.5rem_1fr_1fr] gap-y-0.5 text-[15px] font-bold">
              {sans.map((san, i) => (
                <div key={i} className="contents">
                  {i % 2 === 0 && <span className="text-muted font-normal py-1">{i / 2 + 1}.</span>}
                  <button onClick={() => setView(i + 1)} className={`text-left rounded px-2 py-1 ${(view ?? sans.length) === i + 1 ? "bg-panel3" : "hover:bg-panel2"}`}><San san={san} color={i % 2 ? "b" : "w"} /></button>
                </div>
              ))}
            </div>
            {!sans.length && <p className="px-2 text-sm text-muted">{me === "w" ? "Your move. Drag or click a piece." : `${bot.name} moves first.`}</p>}
            {showEval && evaluation && <p className="text-sm text-muted mt-2">Evaluation: <b className="text-ink">{formatEval(evaluation)}</b></p>}
            {error && <p className="mt-2 text-sm text-danger">{error} <button className="underline font-bold" onClick={() => { setError(""); setRetryBot((n) => n + 1); }}>Retry</button></p>}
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
              <div className="grid grid-cols-3 gap-2">
                <button className="btn btn-gray" disabled={!takebacks || !sans.some((_, i) => (i % 2 === 0) === (me === "w"))} onClick={takeback}>↩ Undo</button>
                <button className="btn btn-gray" disabled={!hints || chess.turn() !== me} onClick={askHint}>💡 Hint</button>
                <button
                  className={`btn ${confirming ? "!bg-[#fa412d] text-white" : "btn-gray"}`}
                  onClick={() => {
                    if (!sans.length) return setPhase("setup");
                    if (!confirming) return setConfirming(true);
                    setConfirming(false);
                    void finish(me === "w" ? "0-1" : "1-0", "resignation");
                  }}
                >
                  {!sans.length ? "✕ Abort" : confirming ? "Sure?" : "🏳 Resign"}
                </button>
              </div>
            ) : (
              <>
                {reviewId && <Link href={`/review/${reviewId}`} className="btn btn-gold btn-lg w-full">Game Review</Link>}
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn btn-gray" onClick={start}>Rematch</button>
                  <button className="btn btn-gray" onClick={() => { setPhase("setup"); setSans([]); setEnding(null); setFeedback(null); }}>{Icons.bots(18)} New bot</button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );

  const won = !!ending && ((ending.result === "1-0" && me === "w") || (ending.result === "0-1" && me === "b"));

  return (
    <BoardLayout
      fill
      top={strip(orientation === "w" ? "b" : "w")}
      bottom={strip(orientation)}
      board={
        <Board
          fen={shownFen}
          orientation={orientation}
          movable={phase === "playing" && !viewing ? me : null}
          premove={phase === "playing" && !viewing ? me : null}
          onMove={onMove}
          lastMove={last}
          arrows={arrows}
          badges={badges}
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
      }
      side={side}
    />
  );
}
