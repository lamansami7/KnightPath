// Run: node --experimental-transform-types --import ./tests/loader.mjs --test tests/guest-merge.test.mjs
//
// Guest-to-account migration tests against an isolated in-memory Postgres
// (PGlite). No production or user database is touched.
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

const { mergeGuestData, MergeGuestError } = await import("@/lib/guest-merge");

const DDL = `
CREATE TYPE game_source AS ENUM ('chesscom', 'lichess', 'manual', 'file', 'local');
CREATE TYPE online_game_status AS ENUM ('waiting', 'active', 'finished');
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  password_hash text,
  name text NOT NULL DEFAULT 'Guest Player',
  chesscom_username text,
  lichess_username text,
  avatar text,
  timezone text DEFAULT 'UTC',
  daily_minutes integer DEFAULT 30,
  theme text DEFAULT 'dark',
  last_sync_at timestamptz,
  is_anonymous boolean DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source game_source NOT NULL DEFAULT 'manual',
  external_id text,
  pgn text NOT NULL,
  start_fen text,
  white_name text,
  black_name text,
  white_rating integer,
  black_rating integer,
  result text NOT NULL DEFAULT '*',
  termination text,
  time_control text,
  eco text,
  opening text,
  date timestamptz,
  move_count integer DEFAULT 0,
  analyzed boolean DEFAULT false,
  analysis jsonb,
  accuracy_white integer,
  accuracy_black integer,
  source_url text,
  user_color text,
  player_name text,
  time_class text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX games_user_external_unique ON games (user_id, external_id);
CREATE INDEX games_user_idx ON games (user_id);
CREATE INDEX games_user_date_idx ON games (user_id, date);
CREATE TABLE puzzle_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_id text NOT NULL,
  theme text,
  rating integer,
  solved boolean NOT NULL,
  attempts integer DEFAULT 1,
  time_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE exercise_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  item_id text NOT NULL,
  completed boolean DEFAULT false,
  score integer,
  best_result text,
  attempts integer DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX exercise_progress_unique ON exercise_progress (user_id, kind, item_id);
CREATE TABLE training_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity text NOT NULL,
  minutes integer DEFAULT 0,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE saved_positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Saved position',
  fen text NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE online_games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  white_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  black_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  white_name text NOT NULL,
  black_name text,
  pgn text NOT NULL DEFAULT '',
  fen text NOT NULL DEFAULT 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  status online_game_status NOT NULL DEFAULT 'waiting',
  result text DEFAULT '*',
  rematch_by uuid,
  rematch_code text,
  time_control text NOT NULL DEFAULT '10+0',
  white_time_ms integer DEFAULT 600000,
  black_time_ms integer DEFAULT 600000,
  last_move_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX puzzle_attempts_user_idx ON puzzle_attempts (user_id);
CREATE INDEX training_logs_user_idx ON training_logs (user_id);
CREATE INDEX saved_positions_user_idx ON saved_positions (user_id);
`;

async function setup() {
  const client = new PGlite();
  await client.waitReady;
  await client.exec(DDL);
  const db = drizzle(client);
  const guestId = await insertUser(client, { isAnonymous: true, name: "Guest" });
  const userId = await insertUser(client, { isAnonymous: false, email: "user@example.com", name: "User" });
  return { client, db, guestId, userId };
}

async function insertUser(client, { isAnonymous, email = null, name = "X" }) {
  const r = await client.query(`insert into users (is_anonymous, email, name) values ($1, $2, $3) returning id`, [isAnonymous, email, name]);
  return r.rows[0].id;
}

async function count(client, table, userId, extra = "") {
  const r = await client.query(`select count(*)::int as n from ${table} where user_id = $1 ${extra}`, [userId]);
  return r.rows[0].n;
}

async function insertGame(client, userId, externalId) {
  await client.query(`insert into games (user_id, external_id, pgn) values ($1, $2, '1. e4 e5 *')`, [userId, externalId]);
}

async function insertExercise(client, userId, { kind, itemId, completed, score, bestResult, attempts, updatedAt }) {
  await client.query(
    `insert into exercise_progress (user_id, kind, item_id, completed, score, best_result, attempts, updated_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [userId, kind, itemId, completed, score, bestResult, attempts, updatedAt],
  );
}

async function seedGuestLearningData(client, guestId) {
  await insertGame(client, guestId, "game-1");
  await client.query(`insert into puzzle_attempts (user_id, puzzle_id, solved) values ($1, 'p1', true)`, [guestId]);
  await client.query(`insert into training_logs (user_id, activity, minutes) values ($1, 'tactics', 5)`, [guestId]);
  await client.query(`insert into saved_positions (user_id, name, fen) values ($1, 'Mine', '8/8/8/8/8/8/8/4K3 w - - 0 1')`, [guestId]);
  await insertExercise(client, guestId, { kind: "puzzle", itemId: "p1", completed: true, score: 80, bestResult: "solved", attempts: 2, updatedAt: "2026-03-01T00:00:00Z" });
}

test("guest logs into an existing account: all learning data is transferred", async () => {
  const { client, db, guestId, userId } = await setup();
  await seedGuestLearningData(client, guestId);
  const result = await mergeGuestData(db, guestId, userId);
  assert.equal(result.gamesMoved, 1);
  assert.equal(result.puzzleAttemptsMoved, 1);
  assert.equal(result.trainingLogsMoved, 1);
  assert.equal(result.savedPositionsMoved, 1);
  assert.equal(result.exerciseProgressInserted, 1);
  assert.equal(await count(client, "games", userId), 1);
  assert.equal(await count(client, "puzzle_attempts", userId), 1);
  assert.equal(await count(client, "training_logs", userId), 1);
  assert.equal(await count(client, "saved_positions", userId), 1);
  assert.equal(await count(client, "exercise_progress", userId), 1);
  assert.equal(await count(client, "games", guestId), 0);
  assert.equal(await count(client, "exercise_progress", guestId), 0);
  await client.close();
});

test("puzzle attempts, training logs and saved positions are transferred", async () => {
  const { client, db, guestId, userId } = await setup();
  await client.query(`insert into puzzle_attempts (user_id, puzzle_id, solved, attempts) values ($1, 'a', true, 1), ($1, 'b', false, 3)`, [guestId]);
  await client.query(`insert into training_logs (user_id, activity, minutes) values ($1, 'tactics', 10), ($1, 'review', 4)`, [guestId]);
  await client.query(`insert into saved_positions (user_id, name, fen) values ($1, 'A', '8/8/8/8/8/8/8/4K3 w - - 0 1'), ($1, 'B', '8/8/8/8/8/8/8/4K3 b - - 0 1')`, [guestId]);
  const result = await mergeGuestData(db, guestId, userId);
  assert.equal(result.puzzleAttemptsMoved, 2);
  assert.equal(result.trainingLogsMoved, 2);
  assert.equal(result.savedPositionsMoved, 2);
  assert.equal(await count(client, "puzzle_attempts", userId), 2);
  assert.equal(await count(client, "training_logs", userId), 2);
  assert.equal(await count(client, "saved_positions", userId), 2);
  assert.equal(await count(client, "puzzle_attempts", guestId), 0);
  await client.close();
});

test("existing destination progress is preserved and merged, not overwritten", async () => {
  const { client, db, guestId, userId } = await setup();
  // Destination is ahead on score but not completed; guest is completed with a lower score.
  await insertExercise(client, userId, { kind: "lesson", itemId: "l1", completed: false, score: 90, bestResult: "dest-best", attempts: 3, updatedAt: "2026-03-05T00:00:00Z" });
  await insertExercise(client, guestId, { kind: "lesson", itemId: "l1", completed: true, score: 70, bestResult: "guest-best", attempts: 2, updatedAt: "2026-03-01T00:00:00Z" });
  // Guest-only row is inserted as-is.
  await insertExercise(client, guestId, { kind: "puzzle", itemId: "p9", completed: true, score: 55, bestResult: null, attempts: 1, updatedAt: "2026-03-02T00:00:00Z" });
  const result = await mergeGuestData(db, guestId, userId);
  assert.equal(result.exerciseProgressMerged, 1);
  assert.equal(result.exerciseProgressInserted, 1);
  const rows = (await client.query(`select kind, item_id, completed, score, best_result, attempts, updated_at from exercise_progress where user_id = $1 order by item_id`, [userId])).rows;
  assert.equal(rows.length, 2);
  const merged = rows.find((r) => r.item_id === "l1");
  assert.equal(merged.completed, true); // OR: never un-complete
  assert.equal(merged.score, 90); // max
  assert.equal(merged.attempts, 5); // sum
  assert.equal(merged.best_result, "dest-best"); // destination row is newer
  assert.equal(new Date(merged.updated_at).toISOString(), "2026-03-05T00:00:00.000Z"); // max
  const inserted = rows.find((r) => r.item_id === "p9");
  assert.equal(inserted.completed, true);
  assert.equal(inserted.score, 55);
  assert.equal(await count(client, "exercise_progress", guestId), 0);
  await client.close();
});

test("duplicate games are not inserted; the destination copy wins", async () => {
  const { client, db, guestId, userId } = await setup();
  await insertGame(client, userId, "shared");
  await insertGame(client, guestId, "shared");
  await insertGame(client, guestId, "guest-only");
  const result = await mergeGuestData(db, guestId, userId);
  assert.equal(result.gamesMoved, 1);
  assert.equal(result.gamesDuplicatesRemoved, 1);
  assert.equal(await count(client, "games", userId), 2);
  assert.equal(await count(client, "games", userId, "and external_id = 'shared'"), 1);
  assert.equal(await count(client, "games", guestId), 0);
  await client.close();
});

test("games with a null external_id are moved, not treated as duplicates", async () => {
  const { client, db, guestId, userId } = await setup();
  await insertGame(client, userId, null);
  await insertGame(client, guestId, null);
  const result = await mergeGuestData(db, guestId, userId);
  assert.equal(result.gamesMoved, 1);
  assert.equal(result.gamesDuplicatesRemoved, 0);
  assert.equal(await count(client, "games", userId), 2);
  await client.close();
});

test("a failed migration rolls back all changes", async () => {
  const { client, db, guestId, userId } = await setup();
  await seedGuestLearningData(client, guestId);
  // Force the exercise upsert (a late step) to fail.
  await client.exec(`
    CREATE OR REPLACE FUNCTION fail_merge() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END; $$ LANGUAGE plpgsql;
    CREATE TRIGGER fail_exercise_insert BEFORE INSERT ON exercise_progress FOR EACH ROW WHEN (NEW.item_id = 'p1') EXECUTE FUNCTION fail_merge();
  `);
  // Drizzle wraps the database error, so only assert that it rejects.
  await assert.rejects(() => mergeGuestData(db, guestId, userId));
  // Nothing moved: games, attempts, logs, positions and progress are still the guest's.
  assert.equal(await count(client, "games", guestId), 1);
  assert.equal(await count(client, "puzzle_attempts", guestId), 1);
  assert.equal(await count(client, "training_logs", guestId), 1);
  assert.equal(await count(client, "saved_positions", guestId), 1);
  assert.equal(await count(client, "exercise_progress", guestId), 1);
  assert.equal(await count(client, "games", userId), 0);
  assert.equal(await count(client, "exercise_progress", userId), 0);
  await client.close();
});

test("a guest cannot merge into an unrelated account without authorization", async () => {
  const { client, db, guestId, userId } = await setup();
  await seedGuestLearningData(client, guestId);
  const otherId = await insertUser(client, { isAnonymous: false, email: "other@example.com", name: "Other" });

  // A registered account is not a guest: its data cannot be stolen.
  await assert.rejects(
    () => mergeGuestData(db, userId, otherId),
    (err) => err instanceof MergeGuestError && err.code === "GUEST_NOT_ANONYMOUS",
  );
  // An anonymous destination is not a registered account.
  const anonId = await insertUser(client, { isAnonymous: true, name: "Anon" });
  await assert.rejects(
    () => mergeGuestData(db, guestId, anonId),
    (err) => err instanceof MergeGuestError && err.code === "DESTINATION_ANONYMOUS",
  );
  // No self-merge, no missing accounts, no empty ids.
  await assert.rejects(() => mergeGuestData(db, guestId, guestId), (err) => err.code === "SAME_ACCOUNT");
  await assert.rejects(() => mergeGuestData(db, "00000000-0000-0000-0000-000000000000", userId), (err) => err.code === "GUEST_NOT_FOUND");
  await assert.rejects(() => mergeGuestData(db, guestId, "00000000-0000-0000-0000-000000000000"), (err) => err.code === "DESTINATION_NOT_FOUND");
  await assert.rejects(() => mergeGuestData(db, "", userId), (err) => err.code === "INVALID_ID");
  // All failed attempts left the guest data untouched.
  assert.equal(await count(client, "games", guestId), 1);
  assert.equal(await count(client, "games", userId), 0);
  assert.equal(await count(client, "games", otherId), 0);
  await client.close();
});

test("repeated migration attempts do not duplicate data", async () => {
  const { client, db, guestId, userId } = await setup();
  await seedGuestLearningData(client, guestId);
  await mergeGuestData(db, guestId, userId);
  const before = await count(client, "games", userId);
  // The guest row is gone after the first merge, so a retry reports it
  // instead of moving (or duplicating) anything again.
  await assert.rejects(() => mergeGuestData(db, guestId, userId), (err) => err.code === "GUEST_NOT_FOUND");
  assert.equal(await count(client, "games", userId), before);
  assert.equal(await count(client, "exercise_progress", userId), 1);
  assert.equal(await count(client, "puzzle_attempts", userId), 1);
  await client.close();
});

test("the session belongs to the destination account after successful login", async () => {
  const { client, db, guestId, userId } = await setup();
  await seedGuestLearningData(client, guestId);
  await client.query(`insert into sessions (user_id, token_hash, expires_at) values ($1, 'guest-token', now() + interval '30 days')`, [guestId]);
  await mergeGuestData(db, guestId, userId);
  // The guest session is gone, so the old guest cookie no longer works.
  assert.equal(await count(client, "sessions", guestId), 0);
  // The login route creates a fresh session for the destination account
  // after a successful merge; simulate that step here.
  await client.query(`insert into sessions (user_id, token_hash, expires_at) values ($1, 'dest-token', now() + interval '30 days')`, [userId]);
  const rows = (await client.query(`select user_id from sessions`)).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, userId);
  await client.close();
});

test("online games are not migrated; waiting games are cancelled and the guest row is kept when referenced", async () => {
  const { client, db, guestId, userId } = await setup();
  const opponentId = await insertUser(client, { isAnonymous: false, email: "opp@example.com", name: "Opp" });
  // Guest's own open game: cancelled.
  await client.query(`insert into online_games (code, white_user_id, white_name, status) values ('OPEN1', $1, 'Guest', 'waiting')`, [guestId]);
  // Active game where the guest is black: kept as-is (not transferred).
  await client.query(`insert into online_games (code, white_user_id, white_name, black_user_id, black_name, status) values ('ACT1', $1, 'Opp', $2, 'Guest', 'active')`, [opponentId, guestId]);
  const result = await mergeGuestData(db, guestId, userId);
  assert.equal(result.onlineWaitingGamesCancelled, 1);
  assert.equal(result.guestAccountRemoved, false);
  const open = await client.query(`select count(*)::int as n from online_games where code = 'OPEN1'`);
  assert.equal(open.rows[0].n, 0);
  const active = (await client.query(`select white_user_id, black_user_id from online_games where code = 'ACT1'`)).rows[0];
  assert.equal(active.white_user_id, opponentId);
  assert.equal(active.black_user_id, guestId); // not transferred to the destination
  await client.close();
});

test("the guest account is removed when no online game references it", async () => {
  const { client, db, guestId, userId } = await setup();
  await seedGuestLearningData(client, guestId);
  const result = await mergeGuestData(db, guestId, userId);
  assert.equal(result.guestAccountRemoved, true);
  const rows = await client.query(`select count(*)::int as n from users where id = $1`, [guestId]);
  assert.equal(rows.rows[0].n, 0);
  await client.close();
});
