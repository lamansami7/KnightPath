import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  exerciseProgress,
  games,
  onlineGames,
  puzzleAttempts,
  savedPositions,
  sessions,
  trainingLogs,
  users,
} from "@/db/schema";
import type * as schema from "@/db/schema";

/**
 * Guest-to-account data migration.
 *
 * Every user-owned learning table is considered here:
 * - games, puzzle_attempts, training_logs, saved_positions: moved as-is.
 * - exercise_progress: moved with conflict-aware merging (see below).
 * - online_games: intentionally NOT migrated. Live games belong to the
 *   guest identity (clocks, seats, rematch state); transferring a seat to
 *   another account would confuse the opponent. The guest's own waiting
 *   (open) games are cancelled instead, and active/finished games keep
 *   referencing the guest row, which is therefore only deleted when no
 *   online game references it.
 * - sessions: guest sessions are deleted so the old guest cookie stops
 *   working; the login route creates a fresh session for the destination.
 * - users (profile fields): NOT merged. The destination profile wins;
 *   the guest row is removed once it owns no data and no online game.
 *
 * Conflict-resolution rules (documented, never silent):
 * - games: a guest game whose external_id already exists on the
 *   destination is a duplicate (imports dedupe on external_id). The
 *   destination copy wins and the guest duplicate is deleted; the count
 *   is reported in the result. Games with a NULL external_id cannot
 *   conflict (Postgres treats NULLs as distinct) and are always moved.
 * - exercise_progress: unique on (user_id, kind, item_id). On conflict:
 *   completed = OR (progress is never un-completed by a merge),
 *   score = max (NULL loses), attempts = sum (total effort),
 *   best_result = the value from the most recently updated row
 *   (falling back to the other row when one side is NULL),
 *   updated_at = max.
 *
 * The whole transfer runs in a single transaction: it either commits
 * completely or rolls back completely. Re-running after a rollback is
 * safe; re-running after a commit finds no guest data left to move
 * (the guest row is gone, or empty when online games keep it alive).
 */

export type MergeExecutor = NodePgDatabase<Record<string, never>>;

export type MergeGuestErrorCode =
  | "INVALID_ID"
  | "SAME_ACCOUNT"
  | "GUEST_NOT_FOUND"
  | "DESTINATION_NOT_FOUND"
  | "GUEST_NOT_ANONYMOUS"
  | "DESTINATION_ANONYMOUS";

export class MergeGuestError extends Error {
  readonly code: MergeGuestErrorCode;

  constructor(code: MergeGuestErrorCode, message: string) {
    super(message);
    this.name = "MergeGuestError";
    this.code = code;
  }
}

export interface MergeGuestResult {
  gamesMoved: number;
  gamesDuplicatesRemoved: number;
  puzzleAttemptsMoved: number;
  trainingLogsMoved: number;
  savedPositionsMoved: number;
  exerciseProgressInserted: number;
  exerciseProgressMerged: number;
  onlineWaitingGamesCancelled: number;
  guestSessionsRemoved: number;
  guestAccountRemoved: boolean;
}

/** Move all of a guest account's learning data into an existing account. */
export async function mergeGuestData(
  executor: MergeExecutor,
  guestId: string,
  userId: string,
): Promise<MergeGuestResult> {
  if (!guestId || !userId) {
    throw new MergeGuestError("INVALID_ID", "Both guest and destination account ids are required.");
  }
  if (guestId === userId) {
    throw new MergeGuestError("SAME_ACCOUNT", "A guest account cannot be merged into itself.");
  }

  return await executor.transaction(async (tx) => {
    // Lock both account rows in id order so concurrent logins cannot
    // interleave and a guest can only be merged once.
    const [firstId, secondId] = [guestId, userId].sort();
    const rows = await tx
      .select()
      .from(users)
      .where(inArray(users.id, [firstId, secondId]))
      .for("update");
    const guest = rows.find((r) => r.id === guestId);
    const destination = rows.find((r) => r.id === userId);
    if (!guest) throw new MergeGuestError("GUEST_NOT_FOUND", "Guest account not found.");
    if (!destination) throw new MergeGuestError("DESTINATION_NOT_FOUND", "Destination account not found.");
    // is_anonymous defaults to true; a NULL value means anonymous.
    if (guest.isAnonymous === false) {
      throw new MergeGuestError("GUEST_NOT_ANONYMOUS", "Only anonymous guest accounts can be merged.");
    }
    if (destination.isAnonymous !== false) {
      throw new MergeGuestError("DESTINATION_ANONYMOUS", "Guest data can only be merged into a registered account.");
    }

    const countOf = async (query: Promise<{ n: number }[]>) => (await query)[0]?.n ?? 0;

    // ---- games: move non-duplicates, delete duplicates -----------------
    const gamesMoved = await countOf(
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(games)
        .where(
          and(
            eq(games.userId, guestId),
            sql`not exists (select 1 from games x where x.user_id = ${userId} and x.external_id = games.external_id)`,
          ),
        ),
    );
    const gamesDuplicatesRemoved = await countOf(
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(games)
        .where(
          and(
            eq(games.userId, guestId),
            sql`exists (select 1 from games x where x.user_id = ${userId} and x.external_id = games.external_id)`,
          ),
        ),
    );
    await tx
      .update(games)
      .set({ userId })
      .where(
        and(
          eq(games.userId, guestId),
          sql`not exists (select 1 from games x where x.user_id = ${userId} and x.external_id = games.external_id)`,
        ),
      );
    await tx
      .delete(games)
      .where(
        and(
          eq(games.userId, guestId),
          sql`exists (select 1 from games x where x.user_id = ${userId} and x.external_id = games.external_id)`,
        ),
      );

    // ---- simple moves (no unique constraints) --------------------------
    const puzzleAttemptsMoved = await countOf(
      tx.select({ n: sql<number>`count(*)::int` }).from(puzzleAttempts).where(eq(puzzleAttempts.userId, guestId)),
    );
    const trainingLogsMoved = await countOf(
      tx.select({ n: sql<number>`count(*)::int` }).from(trainingLogs).where(eq(trainingLogs.userId, guestId)),
    );
    const savedPositionsMoved = await countOf(
      tx.select({ n: sql<number>`count(*)::int` }).from(savedPositions).where(eq(savedPositions.userId, guestId)),
    );
    await tx.update(puzzleAttempts).set({ userId }).where(eq(puzzleAttempts.userId, guestId));
    await tx.update(trainingLogs).set({ userId }).where(eq(trainingLogs.userId, guestId));
    await tx.update(savedPositions).set({ userId }).where(eq(savedPositions.userId, guestId));

    // ---- exercise progress: upsert with merge rules --------------------
    const exerciseTotal = await countOf(
      tx.select({ n: sql<number>`count(*)::int` }).from(exerciseProgress).where(eq(exerciseProgress.userId, guestId)),
    );
    const exerciseProgressMerged = await countOf(
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(exerciseProgress)
        .where(
          and(
            eq(exerciseProgress.userId, guestId),
            sql`exists (select 1 from exercise_progress x where x.user_id = ${userId} and x.kind = exercise_progress.kind and x.item_id = exercise_progress.item_id)`,
          ),
        ),
    );
    await tx.execute(sql`
      insert into exercise_progress (user_id, kind, item_id, completed, score, best_result, attempts, updated_at)
      select ${userId}, kind, item_id, completed, score, best_result, attempts, updated_at
      from exercise_progress
      where user_id = ${guestId}
      on conflict (user_id, kind, item_id) do update set
        completed = coalesce(exercise_progress.completed, false) or coalesce(excluded.completed, false),
        score = case
          when excluded.score is null then exercise_progress.score
          when exercise_progress.score is null then excluded.score
          else greatest(exercise_progress.score, excluded.score) end,
        best_result = case
          when excluded.best_result is not null and excluded.updated_at > exercise_progress.updated_at then excluded.best_result
          else coalesce(exercise_progress.best_result, excluded.best_result) end,
        attempts = coalesce(exercise_progress.attempts, 0) + coalesce(excluded.attempts, 0),
        updated_at = greatest(exercise_progress.updated_at, excluded.updated_at)
    `);
    await tx.delete(exerciseProgress).where(eq(exerciseProgress.userId, guestId));

    // ---- online games: cancel the guest's own open games ---------------
    const onlineWaitingGamesCancelled = await countOf(
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(onlineGames)
        .where(and(eq(onlineGames.whiteUserId, guestId), eq(onlineGames.status, "waiting"))),
    );
    await tx
      .delete(onlineGames)
      .where(and(eq(onlineGames.whiteUserId, guestId), eq(onlineGames.status, "waiting")));

    // ---- sessions: the guest cookie must stop working ------------------
    const guestSessionsRemoved = await countOf(
      tx.select({ n: sql<number>`count(*)::int` }).from(sessions).where(eq(sessions.userId, guestId)),
    );
    await tx.delete(sessions).where(eq(sessions.userId, guestId));

    // ---- guest account: remove it unless online games still need it ----
    const onlineRefs = await countOf(
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(onlineGames)
        .where(or(eq(onlineGames.whiteUserId, guestId), eq(onlineGames.blackUserId, guestId))),
    );
    let guestAccountRemoved = false;
    if (onlineRefs === 0) {
      await tx.delete(users).where(eq(users.id, guestId));
      guestAccountRemoved = true;
    }

    return {
      gamesMoved,
      gamesDuplicatesRemoved,
      puzzleAttemptsMoved,
      trainingLogsMoved,
      savedPositionsMoved,
      exerciseProgressInserted: exerciseTotal - exerciseProgressMerged,
      exerciseProgressMerged,
      onlineWaitingGamesCancelled,
      guestSessionsRemoved,
      guestAccountRemoved,
    };
  });
}
