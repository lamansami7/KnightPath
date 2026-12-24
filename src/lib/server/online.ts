import type { onlineGames } from "@/db/schema";

/** Strip account ids before an online game is sent to a browser. */
export function publicGame(game: typeof onlineGames.$inferSelect, userId: string) {
  const { whiteUserId, blackUserId, rematchBy, ...rest } = game;
  void whiteUserId;
  return { ...rest, hasOpponent: !!blackUserId, rematch: rematchBy ? (rematchBy === userId ? ("mine" as const) : ("theirs" as const)) : null };
}
