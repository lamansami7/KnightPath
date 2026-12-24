"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useAccount, useGames, type Ratings } from "@/components/account";
import Landing from "@/components/Landing";
import { getJson } from "@/lib/api-client";
import Board from "@/components/Board";
import GameRowView, { GameTableHead } from "@/components/GameRowView";
import { BarChart, Donut, LineChart } from "@/components/charts";
import { Icons, type IconName } from "@/components/icons";
import { Chips, Skeleton } from "@/components/ui";
import { useProgress } from "@/components/useProgress";
import { LESSONS } from "@/lib/chess/lessons";
import { detectWeaknesses } from "@/lib/chess/weaknesses";
import { timeAgo } from "@/lib/format";
import { drillsFromGames } from "@/lib/training/drills";
import { dailyPlan, lastSevenDays, streak } from "@/lib/training/plan";
import { buildQueue } from "@/lib/training/queue";
import { userRating, userResult } from "@/lib/types";

const CLASSES = ["rapid", "blitz", "bullet"] as const;
type TimeClass = (typeof CLASSES)[number];

function Section({ title, action, children, className = "" }: { title: string; action?: [string, string]; children: ReactNode; className?: string }) {
  return (
    <section className={`panel p-4 rise ${className}`}>
      <div className="flex justify-between items-center gap-2 mb-3">
        <h2 className="font-extrabold">{title}</h2>
        {action && <Link href={action[1]} className="text-xs font-bold text-gold whitespace-nowrap">{action[0]} →</Link>}
      </div>
      {children}
    </section>
  );
}

const QUICK: [string, string, IconName][] = [["Play a bot", "/play", "play"], ["Puzzle Rush", "/rush", "puzzle"], ["Openings", "/openings", "openings"], ["Endgames", "/endgames", "endgames"], ["Lessons", "/lessons", "learn"], ["Analysis", "/analysis", "position"]];

/** Visitors see the public landing page; signed-in members see their dashboard. */
export default function HomePage() {
  const { user } = useAccount();
  if (!user || user.isAnonymous) return <Landing />;
  return <Dashboard />;
}

function Dashboard() {
  const { user, ratings, setRatings, syncing, syncNote, syncError, sync } = useAccount();

  // Ratings are public Chess.com stats for the signed-in user's own connected
  // name — fetched fresh, never cached across accounts in this browser.
  useEffect(() => {
    const name = user?.chesscomUsername;
    if (!name || ratings) return;
    let live = true;
    getJson<{ ratings: Ratings | null }>(`/api/chesscom/player?username=${encodeURIComponent(name)}`)
      .then((r) => live && r.ratings && setRatings(r.ratings))
      .catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.chesscomUsername]);
  const { games, loading } = useGames(true);
  const { progress, logs } = useProgress();
  const [picked, setPicked] = useState<TimeClass | null>(null);
  const [brokenAvatar, setBrokenAvatar] = useState(false);

  const weaknesses = useMemo(() => detectWeaknesses(games), [games]);
  const drills = useMemo(() => drillsFromGames(games), [games]);
  const { queue, mastered } = useMemo(() => buildQueue(drills, progress.filter((p) => p.kind === "review")), [drills, progress]);
  const plan = dailyPlan(logs, user?.dailyMinutes ?? 30, weaknesses[0]);

  const history = useMemo(() => {
    const out: Record<TimeClass, number[]> = { rapid: [], blitz: [], bullet: [] };
    for (const g of [...games].reverse()) {
      const rating = userRating(g);
      if (g.source === "chesscom" && rating && CLASSES.includes(g.timeClass as TimeClass)) out[g.timeClass as TimeClass].push(rating);
    }
    return out;
  }, [games]);
  const timeClass = picked ?? [...CLASSES].sort((a, b) => history[b].length - history[a].length)[0];

  const count = (r: string) => games.filter((g) => userResult(g) === r).length;
  const wins = count("win");
  const losses = count("loss");
  const draws = count("draw");
  const reviews = games.filter((g) => g.analyzed && g.userColor).slice(0, 4);
  const done = (kind: string) => progress.filter((p) => p.kind === kind && p.completed).length;
  const next = queue[0];
  const lesson = LESSONS.find((l) => !progress.some((p) => p.kind === "lesson" && p.itemId === l.id && p.completed)) ?? LESSONS[0];
  const unreviewed = games.find((g) => !g.analyzed);

  return (
    <div className="space-y-4">
      <header className="panel p-4 sm:p-5 flex flex-wrap items-center gap-4 rise">
        {user?.avatar && !brokenAvatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.avatar} alt="" className="w-16 h-16 rounded-xl ring-2 ring-gold/50 object-cover" onError={() => setBrokenAvatar(true)} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <span className="w-16 h-16 rounded-xl bg-panel3 border border-line p-1.5 flex items-center justify-center"><img src="/pieces/neo/wN.svg" alt="" /></span>
        )}
        <div className="flex-1 min-w-52">
          <p className="text-xs font-bold uppercase tracking-widest text-gold">Your personal chess coach. Your path to mastery.</p>
          <h1 className="text-2xl font-black tracking-tight">Welcome back{user?.username ?? user?.name ? `, ${user.username ?? user.name}` : ""}</h1>
          <p className="flex items-center gap-2 text-sm text-muted">
            <span className={`w-2 h-2 rounded-full ${syncError ? "bg-danger" : user?.chesscomUsername ? "bg-green" : "bg-muted"}`} />
            {syncError ? <span className="text-danger">{syncError}</span> : syncing ? syncNote : user?.chesscomUsername ? `Chess.com connected${user.lastSyncAt ? ` · synced ${timeAgo(user.lastSyncAt)}` : ""}` : "Chess.com not connected"}
          </p>
        </div>
        {ratings && CLASSES.filter((k) => ratings[k]).map((k) => (
          <div key={k} className="rounded-lg bg-panel2 border border-line px-5 py-2 text-center">
            <p className="text-2xl font-black tabular-nums">{ratings[k]}</p>
            <p className="text-xs text-muted capitalize">{k}</p>
          </div>
        ))}
        {user?.chesscomUsername ? (
          <button className="btn btn-gray" disabled={syncing} onClick={() => sync(user.chesscomUsername!, 2)}>{syncing ? "Syncing…" : syncError ? "Retry" : "Sync"}</button>
        ) : (
          <Link className="btn btn-gold" href="/connect">Connect Chess.com</Link>
        )}
      </header>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Section title="Today's training" action={["Full plan", "/training"]}>
          {plan.map((item) => (
            <Link key={item.activity} href={item.href} className="mb-2 last:mb-0 flex items-center gap-3 rounded-lg bg-panel2 p-3 hover:bg-panel3">
              <span className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-xs font-black ${item.done >= item.target ? "bg-green text-white" : "border-2 border-gold/50"}`}>{item.done >= item.target ? "✓" : ""}</span>
              <span className="flex-1 text-sm font-bold">{item.label}</span>
              <span className="text-xs text-muted">{Math.min(item.done, item.target)}/{item.target}</span>
            </Link>
          ))}
        </Section>

        <Section title="Biggest weaknesses" action={["Details", "/training"]}>
          {weaknesses.slice(0, 3).map((w) => (
            <Link key={w.id} href={w.href} className="mb-2 last:mb-0 block rounded-lg bg-panel2 p-3 hover:bg-panel3">
              <span className="flex justify-between gap-2 text-sm"><b>{w.name}</b><span className={w.severity === "High" ? "text-danger font-bold" : "text-gold font-bold"}>{w.severity}</span></span>
              <span className="text-xs text-muted">{w.count} times in {w.games} games · {w.trend}</span>
            </Link>
          ))}
          {!weaknesses.length && <p className="text-sm text-muted">Review at least two games. A weakness is only reported when it repeats across games.</p>}
        </Section>

        <Section title="Recommended exercise" className="md:col-span-2 xl:col-span-1">
          {next ? (
            <Link href="/training#drill" className="block max-w-[260px] mx-auto">
              <div className="pointer-events-none"><Board silent fen={next.fen} orientation={next.color} /></div>
              <p className="mt-2 text-sm font-bold text-center">You played {next.played} vs {next.opponent}. Find better.</p>
            </Link>
          ) : (
            <Link href={drills.length ? "/tactics" : unreviewed ? `/review/${unreviewed.id}` : "/tactics"} className="block max-w-[260px] mx-auto">
              <div className="pointer-events-none"><Board silent fen={lesson.exampleFen} /></div>
              <p className="mt-2 text-sm font-bold text-center">{drills.length ? "All caught up. Try some puzzles." : unreviewed ? "Review a game to get exercises from your mistakes." : `Next lesson: ${lesson.title}`}</p>
            </Link>
          )}
        </Section>

        <Section title="Rating progress" action={["Performance", "/stats"]}>
          <Chips value={timeClass} onChange={setPicked} options={CLASSES.map((c) => [c, c[0].toUpperCase() + c.slice(1)] as const)} />
          <div className="mt-3">
            {history[timeClass].length > 1 ? <LineChart values={history[timeClass]} /> : <p className="text-sm text-muted py-6 text-center">Import at least two {timeClass} games to see a chart.</p>}
          </div>
        </Section>

        <Section title="Results">
          {wins + losses + draws ? (
            <div className="flex items-center gap-5">
              <Donut wins={wins} draws={draws} losses={losses} />
              <dl className="flex-1 text-sm space-y-1">
                {[["Wins", wins], ["Draws", draws], ["Losses", losses], ["Win rate", `${Math.round((wins / (wins + draws + losses)) * 100)}%`]].map(([k, v]) => (
                  <div key={k} className="flex justify-between"><dt className="text-muted">{k}</dt><dd className="font-extrabold">{v}</dd></div>
                ))}
              </dl>
            </div>
          ) : (
            <p className="text-sm text-muted">No games yet.</p>
          )}
        </Section>

        <Section title="Training progress" className="md:col-span-2 xl:col-span-1">
          <BarChart data={lastSevenDays(logs)} height={70} />
          <div className="grid grid-cols-4 gap-2 mt-3 text-center">
            {[["Streak", streak(logs)], ["Lessons", done("lesson")], ["Endgames", done("endgame")], ["Mastered", mastered]].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-panel2 py-2"><p className="text-lg font-black">{v}</p><p className="text-[11px] text-muted">{k}</p></div>
            ))}
          </div>
        </Section>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start">
        <section className="panel overflow-hidden">
          <div className="flex justify-between items-center px-4 py-3 border-b border-line">
            <h2 className="font-extrabold">Recent games</h2>
            <Link href="/games" className="text-xs font-bold text-gold">All {games.length || ""} games →</Link>
          </div>
          {loading || (syncing && !games.length) ? (
            <div className="p-3"><Skeleton rows={4} /></div>
          ) : games.length ? (
            <>
              <GameTableHead />
              {games.slice(0, 6).map((g) => <GameRowView key={g.id} game={g} />)}
            </>
          ) : (
            <p className="p-4 text-sm text-muted">No games imported yet. <Link href="/connect" className="text-gold font-bold">Connect Chess.com</Link></p>
          )}
        </section>
        <div className="space-y-4">
          <Section title="Recent reviews" action={["Review", "/review"]}>
            {reviews.map((g) => (
              <Link key={g.id} href={`/review/${g.id}`} className="mb-2 last:mb-0 flex items-center gap-3 rounded-lg bg-panel2 p-3 text-sm hover:bg-panel3">
                <span className="rounded bg-gold/15 text-gold px-2 py-1 font-black">{g.userColor === "w" ? g.accuracyWhite : g.accuracyBlack}</span>
                <span className="flex-1 truncate font-bold">vs {g.userColor === "w" ? g.blackName : g.whiteName}</span>
                <span className="text-xs text-muted capitalize">{userResult(g) ?? ""}</span>
              </Link>
            ))}
            {!reviews.length && <p className="text-sm text-muted">{unreviewed ? <Link className="text-gold font-bold" href={`/review/${unreviewed.id}`}>Review your latest game →</Link> : "No reviews yet."}</p>}
          </Section>
          <Section title="Quick access">
            <div className="grid grid-cols-3 gap-2">
              {QUICK.map(([label, href, icon]) => (
                <Link key={href} href={href} className="flex flex-col items-center gap-1.5 rounded-lg bg-panel2 py-3 text-xs font-bold hover:bg-panel3 hover:text-gold">{Icons[icon](22)}{label}</Link>
              ))}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
