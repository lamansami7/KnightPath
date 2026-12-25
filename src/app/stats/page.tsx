"use client";

import { useMemo, useState } from "react";
import { useAccount, useGames } from "@/components/account";
import { Chips, ClassIcon, CountUp, Empty, ErrorState, PageTitle, Progress, Skeleton, Stat } from "@/components/ui";
import { BarChart, Donut, LineChart } from "@/components/charts";
import { useProgress } from "@/components/useProgress";
import { THEMES } from "@/lib/chess/puzzles";
import { lastSevenDays } from "@/lib/training/plan";
import { CLASSES, isReview, type Classification } from "@/lib/chess/review";
import { userRating, userResult, type GameRow } from "@/lib/types";

function summarize(games: GameRow[]) {
  const results = games.map(userResult);
  const count = (r: string) => results.filter((x) => x === r).length;
  const acc: number[] = [];
  const classes: Partial<Record<Classification, number>> = {};
  const end: number[] = [];
  for (const g of games) {
    if (!g.userColor || !isReview(g.analysis)) continue;
    acc.push(g.userColor === "w" ? g.analysis.accuracyWhite : g.analysis.accuracyBlack);
    for (const m of g.analysis.moves) {
      if (m.color !== g.userColor) continue;
      classes[m.cls] = (classes[m.cls] ?? 0) + 1;
      if (m.ply > 60) end.push(m.loss);
    }
  }
  const total = results.filter(Boolean).length;
  return {
    games: games.length,
    wins: count("win"),
    losses: count("loss"),
    draws: count("draw"),
    winRate: total ? Math.round((count("win") / total) * 100) : 0,
    accuracy: acc.length ? Math.round(acc.reduce((a, b) => a + b, 0) / acc.length) : null,
    reviewed: acc.length,
    classes,
    endgameSolid: end.length ? Math.round((end.filter((l) => l < 5).length / end.length) * 100) : null,
  };
}

function Bar({ label, games }: { label: string; games: GameRow[] }) {
  const s = summarize(games);
  const total = s.wins + s.draws + s.losses;
  if (!total) return null;
  return (
    <div className="mt-2">
      <p className="flex justify-between text-sm"><b className="truncate">{label}</b><span className="text-muted shrink-0">{total} game{total === 1 ? "" : "s"} · {s.winRate}% won{s.accuracy != null && ` · ${s.accuracy} accuracy`}</span></p>
      <div className="flex h-3 rounded overflow-hidden mt-1" role="img" aria-label={`${s.wins} wins, ${s.draws} draws, ${s.losses} losses`}>
        <div className="bg-success" style={{ width: `${(s.wins / total) * 100}%` }} />
        <div className="bg-draw" style={{ width: `${(s.draws / total) * 100}%` }} />
        <div className="bg-danger" style={{ width: `${(s.losses / total) * 100}%` }} />
      </div>
    </div>
  );
}

export default function StatsPage() {
  const { ratings } = useAccount();
  const { games, loading, error, reload } = useGames(true);
  const [days, setDays] = useState(0);
  const progress = useProgress();

  // "Previous" is the period of equal length just before the selected one.
  const [now] = useState(() => Date.now());
  const inRange = (g: GameRow, from: number, to: number) => !!g.date && +new Date(g.date) >= now - from * 86400000 && +new Date(g.date) < now - to * 86400000 + 86400000;
  const current = useMemo(() => (days ? games.filter((g) => inRange(g, days, 0)) : games), [games, days]); // eslint-disable-line react-hooks/exhaustive-deps
  const previous = days ? summarize(games.filter((g) => inRange(g, days * 2, days + 1))) : null;
  const s = summarize(current);
  const series = useMemo(() => {
    const reviewed = [...current].reverse().flatMap((g) => (g.userColor && isReview(g.analysis) ? [{ g, review: g.analysis, color: g.userColor }] : []));
    const themes = new Map<string, { theme: string; solved: number; total: number }>();
    for (const a of progress.attempts) {
      if (!a.theme) continue;
      const row = themes.get(a.theme) ?? { theme: a.theme, solved: 0, total: 0 };
      row.total++;
      if (a.solved) row.solved++;
      themes.set(a.theme, row);
    }
    return {
      accuracy: reviewed.map((r) => (r.color === "w" ? r.review.accuracyWhite : r.review.accuracyBlack)),
      errors: reviewed.slice(-14).map((r, i) => ({ label: String(i + 1), value: r.review.moves.filter((m) => m.color === r.color && ["mistake", "blunder", "miss"].includes(m.cls)).length })),
      themes: [...themes.values()].sort((a, b) => b.total - a.total).slice(0, 8),
    };
  }, [current, progress.attempts]);

  if (loading) return <div className="space-y-4"><PageTitle title="Statistics" sub="Loading your performance data." /><div className="panel p-4" aria-busy="true"><Skeleton rows={4} /></div></div>;
  if (error) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!games.length) return <Empty icon="📈" title="No statistics yet" href="/connect" action="Import games">Import at least one game to see ratings, accuracy, and training trends.</Empty>;

  const openings = [...new Set(current.map((g) => g.opening?.split(":")[0]).filter(Boolean) as string[])]
    .map((name) => ({ name, list: current.filter((g) => g.opening?.startsWith(name)) }))
    .sort((a, b) => b.list.length - a.list.length)
    .slice(0, 8);
  const delta = (a: number | null, b: number | null | undefined) => (previous && previous.games && a != null && b != null ? `${a - b >= 0 ? "▲" : "▼"} ${Math.abs(a - b)} vs previous` : "");
  const cards: [string, string | number, string][] = [
    ["Games", s.games, previous?.games ? `${previous.games} previous` : ""],
    ["Win rate", `${s.winRate}%`, delta(s.winRate, previous?.winRate)],
    ["Accuracy", s.accuracy ?? "—", delta(s.accuracy, previous?.accuracy) || `${s.reviewed} reviewed`],
    ["W / L / D", `${s.wins}/${s.losses}/${s.draws}`, ""],
  ];
  const solved = progress.attempts.filter((a) => a.solved).length;

  return (
    <div className="space-y-4">
      <PageTitle title="Statistics" sub="Calculated from your imported games.">
        <Chips label="Statistics period" value={days} onChange={setDays} options={[[0, "All time"], [7, "7 days"], [30, "30 days"], [90, "90 days"]]} />
      </PageTitle>
      {progress.error && <ErrorState message={progress.error} onRetry={progress.reload} />}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {cards.map(([label, value, note]) => (
          <Stat key={label} label={label} value={value} note={note} />
        ))}
      </div>

      {s.wins + s.draws + s.losses > 0 && (
        <div className="panel p-5 flex flex-wrap items-center gap-8 rise">
          <Donut wins={s.wins} draws={s.draws} losses={s.losses} size={160} />
          <div className="flex-1 min-w-48 grid grid-cols-3 gap-3 text-center">
            {(["Won-0", "Drawn-1", "Lost-2"] as const).map((spec) => {
              const [label, idx, color] = [spec.slice(0, spec.indexOf("-")), spec.slice(spec.indexOf("-") + 1), spec === "Won-0" ? "text-success" : spec === "Drawn-1" ? "text-muted" : "text-danger"];
              const n = idx === "0" ? s.wins : idx === "1" ? s.draws : s.losses;
              return (
                <div key={label} className="rounded-lg bg-panel2 py-4">
                  <p className={`text-3xl font-black ${color}`}><CountUp value={n} /></p>
                  <p className="text-sm font-bold text-muted">{label}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="panel p-4">
          <h2 className="font-extrabold">Accuracy estimate per reviewed game</h2>
          <p className="text-xs text-muted mb-2">Oldest to newest.</p>
          <LineChart values={series.accuracy} />
        </section>
        <section className="panel p-4">
          <h2 className="font-extrabold">Mistakes and blunders per game</h2>
          <p className="text-xs text-muted mb-2">The last {series.errors.length} reviewed games. Lower is better.</p>
          {series.errors.length ? <BarChart data={series.errors} /> : <p className="text-sm text-muted py-6 text-center">Review games to see this.</p>}
        </section>
        <section className="panel p-4">
          <h2 className="font-extrabold">Tactics by theme</h2>
          {!series.themes.length && <p className="text-sm text-muted mt-1">Solve puzzles to see which motifs you find.</p>}
          {series.themes.map((t) => (
            <div key={t.theme} className="mt-2">
              <p className="flex justify-between text-sm"><b>{THEMES[t.theme] ?? t.theme}</b><span className="text-muted">{t.solved}/{t.total}</span></p>
              <Progress value={t.solved} max={t.total} label={t.theme} />
            </div>
          ))}
        </section>
        <section className="panel p-4">
          <h2 className="font-extrabold">Training activity</h2>
          <p className="text-xs text-muted mb-2">Completed exercises in the last 7 days.</p>
          <BarChart data={lastSevenDays(progress.logs)} />
        </section>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {["rapid", "blitz", "bullet", "daily"].map((tc) => {
          const points = [...current].reverse().filter((g) => g.timeClass === tc && g.source === "chesscom" && userRating(g)).map((g) => userRating(g)!);
          if (!points.length) return null;
          return (
            <div key={tc} className="panel p-4">
              <p className="flex justify-between font-extrabold capitalize mb-2"><span>{tc} rating</span><span>{ratings?.[tc as "rapid"] ?? points.at(-1)}</span></p>
              <LineChart values={points} />
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="panel p-4">
          <h2 className="font-extrabold">By color and time control</h2>
          <Bar label="As White" games={current.filter((g) => g.userColor === "w")} />
          <Bar label="As Black" games={current.filter((g) => g.userColor === "b")} />
          {["rapid", "blitz", "bullet", "daily"].map((tc) => <Bar key={tc} label={tc[0].toUpperCase() + tc.slice(1)} games={current.filter((g) => g.timeClass === tc)} />)}
        </div>
        <div className="panel p-4">
          <h2 className="font-extrabold">Openings</h2>
          {openings.map((o) => <Bar key={o.name} label={o.name} games={o.list} />)}
        </div>
        <div className="panel p-4">
          <h2 className="font-extrabold">Your move quality</h2>
          {!s.reviewed && <p className="text-sm text-muted mt-1">Review games to see this.</p>}
          {s.reviewed > 0 && (Object.keys(CLASSES) as Classification[]).map((c) => (
            <p key={c} className="flex items-center gap-2 text-sm mt-1.5"><ClassIcon cls={c} />{CLASSES[c].label}<b className="ml-auto">{s.classes[c] ?? 0}</b></p>
          ))}
        </div>
        <div className="panel p-4 text-sm space-y-2">
          <h2 className="font-extrabold text-base">Tactics, endgames and training</h2>
          <p className="flex justify-between">Puzzles solved<b>{solved} of {progress.attempts.length}</b></p>
          <p className="flex justify-between">Puzzle success rate<b>{progress.attempts.length ? `${Math.round((solved / progress.attempts.length) * 100)}%` : "—"}</b></p>
          <p className="flex justify-between">Sound moves after move 30<b>{s.endgameSolid != null ? `${s.endgameSolid}%` : "—"}</b></p>
          {["endgame-Endgames completed", "lesson-Lessons completed", "opening-Opening lines learned", "review-Mistakes corrected"].map((pair) => {
            const dash = pair.indexOf("-");
            const k = pair.slice(0, dash);
            const l = pair.slice(dash + 1);
            return <p key={k} className="flex justify-between">{l}<b>{progress.progress.filter((p) => p.kind === k && p.completed).length}</b></p>;
          })}
        </div>
      </div>
    </div>
  );
}
