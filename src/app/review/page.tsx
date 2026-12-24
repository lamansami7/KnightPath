"use client";

import { useGames, useAccount } from "@/components/account";
import GameRowView, { GameTableHead } from "@/components/GameRowView";
import { AuthPrompt, Empty, PageTitle } from "@/components/ui";

export default function ReviewIndex() {
  const { games, loading } = useGames();
  const { syncing, syncNote, user } = useAccount();
  if (!user || user.isAnonymous) {
    return (
      <div className="space-y-4">
        <PageTitle title="Game Review" sub="Stockfish rates every move: Brilliant, Great, Best… Mistake, Miss, Blunder." />
        <AuthPrompt>Reviews are saved with your games. Create a free account, import your Chess.com games, then review them here with real Stockfish analysis.</AuthPrompt>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <PageTitle title="Game Review" sub={syncNote || "Pick a game. Stockfish rates every move: Brilliant, Great, Best… Mistake, Miss, Blunder."} />
      {loading || (syncing && !games.length) ? (
        <p className="text-muted">Loading your games…</p>
      ) : !games.length ? (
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
