"use client";

import { useGames, useAccount } from "@/components/account";
import GameRowView, { GameTableHead } from "@/components/GameRowView";
import { Empty, ErrorState, PageTitle, Skeleton } from "@/components/ui";

export default function ReviewIndex() {
  const { games, loading, error, reload } = useGames();
  const { syncing, syncNote } = useAccount();
  return (
    <div className="space-y-4">
      <PageTitle title="Game Review" sub={syncNote || "Pick a game. Stockfish rates every move: Brilliant, Great, Best… Mistake, Miss, Blunder."} />
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {loading || (syncing && !games.length) ? (
        <div className="panel p-4" aria-busy="true"><p className="text-sm font-bold text-muted mb-3" role="status">Loading your games…</p><Skeleton rows={4} /></div>
      ) : error ? null : !games.length ? (
        <Empty icon="♟️" title="No games yet" href="/connect" action="Sync Chess.com" />
      ) : (
        <div className="panel overflow-hidden">
          <GameTableHead />
          {games.slice(0, 100).map((g) => <GameRowView key={g.id} game={g} />)}
        </div>
      )}
    </div>
  );
}
