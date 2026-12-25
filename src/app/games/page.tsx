"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount, useGames } from "@/components/account";
import GameRowView, { GameTableHead } from "@/components/GameRowView";
import Modal from "@/components/Modal";
import { Chips, Empty, ErrorState, PageTitle, Skeleton } from "@/components/ui";
import { deleteJson, getJson, patchJson } from "@/lib/api-client";
import { disposeEngine } from "@/lib/chess/engine";
import { reviewGame } from "@/lib/chess/review";
import { opponentOf, opponentRating, userResult, type GameRow } from "@/lib/types";

const INITIAL = { time: "", result: "", color: "", status: "", from: "", to: "", sort: "newest" };

export default function GamesPage() {
  const { games, loading, error, reload } = useGames();
  const { bump, syncing, syncNote } = useAccount();
  const [f, setF] = useState(INITIAL);
  // The search box filters up to 1000 games on every keystroke; debouncing the
  // value keeps typing smooth on low-powered devices.
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [job, setJob] = useState("");
  const [shown, setShown] = useState(50);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    return () => {
      abort.current?.abort();
      disposeEngine("analysis");
    };
  }, []);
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
          (!qDebounced || `${opponentOf(g)} ${g.opening ?? ""}`.toLowerCase().includes(qDebounced.toLowerCase()))
        );
      });
      const sorter = sorters[f.sort];
      return sorter ? [...filtered].sort(sorter) : filtered;
  }, [games, f, qDebounced]);

  const analyze = async (targets: GameRow[]) => {
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    try {
      for (let i = 0; i < targets.length; i++) {
        const sourcePgn =
          targets[i].pgn || (await getJson<{ game: GameRow }>(`/api/games/${targets[i].id}`)).game.pgn;
        const review = await reviewGame(sourcePgn, {
          depth: 12,
          movetime: 400,
          signal: controller.signal,
          onProgress: (d, t) => setJob(`Game ${i + 1} of ${targets.length} · ${Math.round((d / t) * 100)}%`),
        });
        if (controller.signal.aborted || review.cancelled) break;
        await patchJson(`/api/games/${targets[i].id}`, { analysis: review, accuracyWhite: review.accuracyWhite, accuracyBlack: review.accuracyBlack });
        await reload();
      }
      setJob("");
    } catch (e) {
      setJob(controller.signal.aborted ? "" : e instanceof Error ? e.message : "Analysis failed");
    } finally {
      abort.current = null;
      setRunning(false);
      bump();
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await Promise.all([...selected].map((id) => deleteJson(`/api/games/${id}`)));
      setSelected(new Set());
      bump();
    } catch (e) {
      setJob(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const chosen = games.filter((g) => selected.has(g.id));
  const pending = list.filter((g) => !g.analyzed);

  return (
    <div className="space-y-4">
      <PageTitle title="My Games" sub={`${games.length} games · ${games.filter((g) => g.analyzed).length} reviewed${syncNote ? ` · ${syncNote}` : ""}`}>
        <Link href="/connect" className="btn btn-gold">+ Import games</Link>
      </PageTitle>

      <div className="panel p-3 space-y-2">
        <div className="flex flex-col sm:flex-row gap-2">
          <input className="input" placeholder="Search opponent or opening…" aria-label="Search games" value={q} onChange={(e) => { setQ(e.target.value); setShown(50); setSelected(new Set()); }} />
          <select className="input sm:!w-auto" value={f.sort} onChange={(e) => set({ sort: e.target.value })} aria-label="Sort games">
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
          From <input type="date" aria-label="Games from date" className="input !w-auto" value={f.from} onChange={(e) => set({ from: e.target.value })} />
          to <input type="date" aria-label="Games to date" className="input !w-auto" value={f.to} onChange={(e) => set({ to: e.target.value })} />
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
            <button className="btn btn-gray text-sm !text-danger" disabled={running || deleting} onClick={() => setConfirmDelete(true)}>Delete</button>
          </>
        ) : (
          <>
            <button className="btn btn-gray text-sm" disabled={running || !pending.length} onClick={() => analyze(pending)}>Analyze all unreviewed ({pending.length})</button>
            {games.length > 0 && <a download className="btn btn-gray text-sm" href="/api/games/export">Export all</a>}
          </>
        )}
        {job && <span className="text-sm font-bold text-gold" role={running ? "status" : "alert"}>{job}</span>}
        {running && <button className="text-sm text-muted underline" onClick={() => abort.current?.abort()}>Stop</button>}
      </div>

      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {loading || (syncing && !games.length) ? (
        <div className="panel p-4" aria-busy="true"><p className="text-sm font-bold text-muted mb-3" role="status">Loading games…</p><Skeleton rows={4} /></div>
      ) : error ? null : !list.length ? (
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

      {confirmDelete && (
        <Modal title="Delete games?" onClose={() => setConfirmDelete(false)}>
          <p className="text-sm text-muted">
            This permanently removes {selected.size} game{selected.size === 1 ? "" : "s"} and any saved analysis. This cannot be undone.
          </p>
          <div className="flex gap-2 mt-4">
            <button type="button" className="btn btn-gray flex-1" disabled={deleting} onClick={() => setConfirmDelete(false)}>Cancel</button>
            <button type="button" className="btn bg-danger text-on-danger flex-1" disabled={deleting} onClick={() => void remove()}>{deleting ? "Deleting…" : "Delete"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
