"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAccount, useGames } from "@/components/account";
import MistakeDrill from "@/components/MistakeDrill";
import { BarChart } from "@/components/charts";
import { AuthPrompt, Empty, ErrorState, PageTitle, Progress, Skeleton } from "@/components/ui";
import { useProgress } from "@/components/useProgress";
import { detectWeaknesses } from "@/lib/chess/weaknesses";
import { drillsFromGames, type DrillItem } from "@/lib/training/drills";
import { dailyPlan, lastSevenDays, streak } from "@/lib/training/plan";
import { MASTERED, buildQueue } from "@/lib/training/queue";

export default function TrainingPage() {
  const { user } = useAccount();
  const { games, loading, error } = useGames(true);
  const { progress, logs, loaded, reload } = useProgress();
  const [focus, setFocus] = useState("all");
  const [session, setSession] = useState(0);

  const weaknesses = useMemo(() => detectWeaknesses(games), [games]);
  const drills = useMemo(() => drillsFromGames(games), [games]);
  const records = useMemo(() => progress.filter((p) => p.kind === "review"), [progress]);
  const { queue, scheduled, mastered } = buildQueue(drills, records);
  const streaks = Object.fromEntries(records.map((r) => [r.itemId, r.score ?? 0]));
  const byKey = new Map(drills.map((d) => [d.key, d]));

  // The list is frozen for a session so the board does not change under the player.
  const [frozen, setFrozen] = useState<{ id: string; items: DrillItem[] }>({ id: "", items: [] });
  const weakness = weaknesses.find((w) => w.id === focus);
  const wanted = weakness ? weakness.examples.map((e) => byKey.get(`${e.gameId}:${e.ply}`)).filter((d): d is DrillItem => !!d) : queue;
  const id = `${focus}:${session}:${drills.length}`;
  if (frozen.id !== id && !loading && loaded) setFrozen({ id, items: wanted });

  const plan = dailyPlan(logs, user?.dailyMinutes ?? 30, weaknesses[0]);
  const days = lastSevenDays(logs);
  const activeDays = days.filter((d) => d.value > 0).length;

  if (!user || user.isAnonymous) {
    return (
      <div className="space-y-4">
        <PageTitle title="Personalized training" sub="Built from the mistakes in your own reviewed games." />
        <AuthPrompt>Your training plan, drills and progress are personal — they come from your analysed games and are saved to your account. Import your games first, then your plan builds itself.</AuthPrompt>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageTitle title="Personalized training" sub="Built from the mistakes in your own reviewed games. It adapts as you play and solve." />
      {error && <ErrorState message={error} />}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="panel p-4">
          <h2 className="font-extrabold mb-2">Today · about {user?.dailyMinutes ?? 30} min</h2>
          {plan.map((item) => (
            <Link key={item.activity} href={item.href} className="mt-2 block rounded-lg bg-panel2 p-3 hover:bg-panel3">
              <span className="flex justify-between text-sm font-bold mb-1.5"><span>{item.done >= item.target ? "✓ " : ""}{item.label}</span><span className="text-muted">{Math.min(item.done, item.target)}/{item.target}</span></span>
              <Progress value={item.done} max={item.target} label={item.label} />
            </Link>
          ))}
          <p className="text-xs text-muted mt-2">Change your daily time in <Link href="/settings" className="underline">Settings</Link>. Missed days never lock anything.</p>
        </section>
        <section className="panel p-4">
          <h2 className="font-extrabold">{streak(logs)}-day streak</h2>
          <p className="text-sm text-muted mb-3">Weekly goal: train on 5 days. {activeDays}/5 so far.</p>
          <BarChart data={days} />
          <div className="mt-3"><Progress value={activeDays} max={5} label="Weekly goal" /></div>
        </section>
        <section className="panel p-4">
          <h2 className="font-extrabold">Exercise queue</h2>
          <div className="grid grid-cols-3 gap-2 mt-3 text-center">
            {[["To do now", queue.length], ["Scheduled", scheduled], ["Mastered", mastered]].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-panel2 py-3"><p className="text-2xl font-black">{value}</p><p className="text-xs text-muted">{label}</p></div>
            ))}
          </div>
          <div className="mt-3"><Progress value={mastered} max={drills.length} label="Positions mastered" /></div>
          <p className="text-xs text-muted mt-2">A missed position returns at once. Solved ones come back after 1, 3, 7 and 21 days; {MASTERED} clean solves in a row counts as mastered.</p>
        </section>
      </div>

      {loading ? (
        <Skeleton />
      ) : !drills.length ? (
        <Empty icon="🔍" title="No reviewed mistakes yet" href="/games" action="Review games">
          Open My Games and use “Analyze all unreviewed”. Your mistakes then appear here as exercises.
        </Empty>
      ) : (
        <>
          <section id="drill" className="scroll-mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 className="font-extrabold text-lg">{weakness ? `Drill: ${weakness.name}` : "Your training queue"}</h2>
              <div className="flex gap-3 text-sm font-bold">
                {weakness && <button className="text-gold" onClick={() => setFocus("all")}>Back to queue</button>}
                <button className="text-muted hover:text-ink" onClick={() => { reload(); setSession(session + 1); }}>Refresh queue</button>
              </div>
            </div>
            {frozen.items.length ? (
              <MistakeDrill key={frozen.id} items={frozen.items} streaks={streaks} onResult={reload} />
            ) : (
              <Empty icon="✓" title={weakness ? "No board drills for this pattern" : "Queue complete"} href={weakness?.href ?? "/tactics"} action="Practise similar exercises">
                {weakness ? weakness.advice : "Every position is scheduled for later. Come back tomorrow, or solve puzzles now."}
              </Empty>
            )}
          </section>

          <section className="panel p-4">
            <h2 className="font-extrabold">Weakness report</h2>
            {!weaknesses.length && <p className="text-sm text-muted mt-1">Nothing has repeated across two or more games yet. Review more games for a reliable picture.</p>}
            <div className="grid gap-3 md:grid-cols-2 mt-3">
              {weaknesses.map((w) => (
                <article key={w.id} className="rounded-lg bg-panel2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-extrabold">{w.name}</h3>
                    <span className={`text-xs font-bold rounded px-2 py-0.5 ${w.severity === "High" ? "bg-danger text-white" : w.severity === "Medium" ? "bg-gold text-black" : "bg-panel3"}`}>{w.severity}</span>
                  </div>
                  <p className="text-xs text-muted">{w.category} · {w.count} times in {w.games} games · {w.trend}</p>
                  <p className="text-sm mt-1.5">{w.description} <span className="text-muted">{w.advice}</span></p>
                  <div className="mt-2" title="Occurrences per reviewed game, oldest first">
                    <BarChart height={34} data={w.history.slice(-14).map((value) => ({ label: "", value }))} />
                  </div>
                  <div className="flex flex-wrap gap-2 text-sm">
                    <button className="btn btn-gold !py-1.5" onClick={() => { setFocus(w.id); document.getElementById("drill")?.scrollIntoView({ behavior: "smooth" }); }}>Drill my positions</button>
                    <Link className="btn btn-gray !py-1.5" href={w.href}>Recommended training</Link>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-xs">
                    <span className="text-muted">Examples:</span>
                    {w.examples.slice(0, 4).map((e) => <Link key={`${e.gameId}:${e.ply}`} href={`/review/${e.gameId}?ply=${e.ply}`} className="text-gold font-bold">{Math.ceil(e.ply / 2)}. {e.played}</Link>)}
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
