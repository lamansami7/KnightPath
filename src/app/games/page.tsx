"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount, useGames } from "@/components/account";
import GameRowView, { GameTableHead } from "@/components/GameRowView";
import { AuthPrompt, Chips, Empty, PageTitle, Progress } from "@/components/ui";
import { deleteJson, patchJson } from "@/lib/api-client";
import { reviewGame } from "@/lib/chess/review";
import { opponentOf, opponentRating, userResult, type GameRow } from "@/lib/types";

const INITIAL = { time: "", result: "", color: "", status: "", q: "", from: "", to: "", sort: "newest" };

export default function GamesPage() {
  const { games, loading, error, reload } = useGames();
  const { bump, syncing, syncNote, user } = useAccount();
  const [f, setF] = useState(INITIAL);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [job, setJob] = useState("");
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; gameIndex: number; gameTotal: number; pct: number } | null>(null);
  const [failedGames, setFailedGames] = useState<GameRow[]>([]);
  const [shown, setShown] = useState(50);
  const abort = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => () => abort.current?.abort(), []);
  const set = (patch: Partial<typeof INITIAL>) => { setF({ ...f, ...patch }); setShown(50); setSelected(new Set()); };

  const list = useMemo(() => {
      const accuracy = (g: GameRow) => (g.userColor === "b" ? g.accuracyBlack : g.accuracyWhite) ?? -1;
      const sorters: Record<string, ((a: GameRow, b: GameRow) => number) | null> = {
        newest: null,
        oldest: (a, b) => (a.date ?? "").localeCompare(b.date ?? ""),
        opponent: (a, b) => (opponentRating(b) ?? 0) - (opponentRating(a) ?? 0),
        accuracy: (a, b) => accuracy(b) - accuracy(a),
        longest: (a, b) => (b.moveCount ?? 0) - (a.moveCount ?? 0),
        shortest: (a, b) => (a.moveCount ?? 0) - (b.moveCount ?? 0),
      };
      const filtered = games.filter((g) => {
        const day = g.date?.slice(0, 10) ?? "";
        return (
          (!f.time || g.timeClass === f.time) &&
          (!f.result || userResult(g) === f.result) &&
          (!f.color || g.userColor === f.color) &&
          (!f.status || (f.status === "yes") === g.analyzed) &&
          (!f.from || day >= f.from) &&
          (!f.to || day <= f.to) &&
          (!f.q || `${opponentOf(g)} ${g.opening ?? ""}`.toLowerCase().includes(f.q.toLowerCase()))
        );
      });
      const sorter = sorters[f.sort];
      return sorter ? [...filtered].sort(sorter) : filtered;
  }, [games, f]);

  const analyze = async (targets: GameRow[]) => {
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setFailedGames([]);
    let doneCount = 0;
    const failed: GameRow[] = [];
    try {
      for (let i = 0; i < targets.length; i++) {
        if (controller.signal.aborted) break;
        setBatchProgress({ done: doneCount, total: targets.length, gameIndex: i + 1, gameTotal: targets.length, pct: 0 });
        try {
          const review = await reviewGame(targets[i].pgn, {
            depth: 12,
            movetime: 400,
            signal: controller.signal,
            onProgress: (d, t) => {
              const pct = t > 0 ? Math.round((d / t) * 100) : 0;
              setBatchProgress({ done: doneCount, total: targets.length, gameIndex: i + 1, gameTotal: targets.length, pct });
              setJob(`Game ${i + 1} of ${targets.length} · ${pct}%`);
            },
          });
          await patchJson(`/api/games/${targets[i].id}`, { analysis: review, accuracyWhite: review.accuracyWhite, accuracyBlack: review.accuracyBlack });
          doneCount++;
        } catch (e) {
          if (controller.signal.aborted) break;
          // One bad game must not abandon the rest of the batch.
          failed.push(targets[i]);
          setJob(`Game ${i + 1} of ${targets.length} failed (${e instanceof Error ? e.message : "unknown error"}) — continuing…`);
        }
      }
      setFailedGames(failed);
      if (doneCount > 0) await reload();
      setBatchProgress(null);
      setJob(
        controller.signal.aborted
          ? `Stopped after ${doneCount} of ${targets.length} game${targets.length === 1 ? "" : "s"}.`
          : failed.length
            ? `Reviewed ${doneCount} of ${targets.length}. ${failed.length} failed.`
            : targets.length
              ? `${doneCount} game${doneCount === 1 ? "" : "s"} reviewed.`
              : "",
      );
    } finally {
      abort.current = null;
      setRunning(false);
      bump();
    }
  };

  const remove = async () => {
    if (!confirm(`Delete ${selected.size} game(s)?`)) return;
    try {
      await Promise.all([...selected].map((id) => deleteJson(`/api/games/${id}`)));
    } catch (e) {
      setJob(e instanceof Error ? e.message : "Delete failed");
    }
    setSelected(new Set());
    bump();
  };

  const chosen = games.filter((g) => selected.has(g.id));
  const pending = list.filter((g) => !g.analyzed);

  if (!user || user.isAnonymous) {
    return (
      <div className="space-y-4">
        <PageTitle title="My Games" />
        <AuthPrompt>Your imported games are stored under your own account — never shared with anyone else. Create a free account (or log in), then import from Chess.com, Lichess or a PGN file.</AuthPrompt>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageTitle title="My Games" sub={`${games.length} games · ${games.filter((g) => g.analyzed).length} reviewed${syncNote ? ` · ${syncNote}` : ""}`}>
        <Link href="/connect" className="btn btn-gold">+ Import games</Link>
      </PageTitle>

      <div className="panel p-3 space-y-2">
        <div className="flex gap-2">
          <input className="input" placeholder="Search opponent or opening…" aria-label="Search games" value={f.q} onChange={(e) => set({ q: e.target.value })} />
          <select className="input !w-auto" value={f.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort games">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="opponent">Strongest opponent</option>
            <option value="accuracy">Highest accuracy</option>
            <option value="longest">Longest</option>
            <option value="shortest">Shortest</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <Chips value={f.time} onChange={(time) => set({ time })} options={[["", "All"], ["rapid", "Rapid"], ["blitz", "Blitz"], ["bullet", "Bullet"], ["daily", "Daily"]]} />
          <Chips value={f.result} onChange={(result) => set({ result })} options={[["", "Any result"], ["win", "Wins"], ["loss", "Losses"], ["draw", "Draws"]]} />
          <Chips value={f.color} onChange={(color) => set({ color })} options={[["", "Both colors"], ["w", "White"], ["b", "Black"]]} />
          <Chips value={f.status} onChange={(status) => set({ status })} options={[["", "All"], ["yes", "Reviewed"], ["no", "Not reviewed"]]} />
        </div>
        <div className="flex flex-wrap gap-2 items-center text-sm text-muted">
          From <input type="date" className="input !w-auto" value={f.from} onChange={(e) => set({ from: e.target.value })} />
          to <input type="date" className="input !w-auto" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm font-bold mr-2">
          <input type="checkbox" className="w-4 h-4 accent-gold" checked={list.length > 0 && list.every((g) => selected.has(g.id))} onChange={(e) => setSelected(new Set(e.target.checked ? list.map((g) => g.id) : []))} />
          Select all ({list.length})
        </label>
        {selected.size > 0 ? (
          <>
            <button className="btn btn-gold text-sm" disabled={running} onClick={() => analyze(chosen)}>Analyze selected ({selected.size})</button>
            <a download className="btn btn-gray text-sm" href={`/api/games/export?ids=${[...selected].join(",")}`}>Export PGN</a>
            <button className="btn btn-gray text-sm !text-danger" disabled={running} onClick={remove}>Delete</button>
          </>
        ) : (
          <>
            <button className="btn btn-gray text-sm" disabled={running || !pending.length} onClick={() => analyze(pending)}>Analyze all unreviewed ({pending.length})</button>
            {games.length > 0 && <a download className="btn btn-gray text-sm" href="/api/games/export">Export all</a>}
          </>
        )}
        {job && <span className={`text-sm font-bold ${failedGames.length ? "text-danger" : "text-gold"}`}>{job}</span>}
        {running && <button className="text-sm text-muted underline" onClick={() => abort.current?.abort()}>Stop</button>}
        {!running && failedGames.length > 0 && (
          <button className="btn btn-gray !py-1.5 text-xs" onClick={() => analyze(failedGames)}>Retry failed ({failedGames.length})</button>
        )}
      </div>
      {batchProgress && (
        <div className="panel p-3 space-y-1.5" role="status">
          <div className="flex justify-between text-xs font-bold">
            <span>Analyzing game {batchProgress.gameIndex} of {batchProgress.gameTotal}</span>
            <span className="tabular-nums text-gold">{batchProgress.pct}%</span>
          </div>
          <Progress value={batchProgress.pct} max={100} label="Batch game review progress" />
        </div>
      )}

      {error && <p className="text-danger">{error}</p>}
      {loading || (syncing && !games.length) ? (
        <p className="text-muted">Loading games…</p>
      ) : !list.length ? (
        <Empty icon="♟️" title={games.length ? "No games match these filters" : "No games yet"} href="/connect" action="Import games" />
      ) : (
        <div className="panel overflow-hidden">
          <GameTableHead leading />
          {list.slice(0, shown).map((g) => (
            <GameRowView
              key={g.id}
              game={g}
              leading={
                <input type="checkbox" className="w-4 h-4 accent-gold" aria-label="Select game" checked={selected.has(g.id)} onChange={() => { const next = new Set(selected); if (!next.delete(g.id)) next.add(g.id); setSelected(next); }} />
              }
            />
          ))}
          {list.length > shown && <button className="w-full py-3 font-bold text-gold" onClick={() => setShown(shown + 100)}>Show more ({list.length - shown})</button>}
        </div>
      )}
    </div>
  );
}
