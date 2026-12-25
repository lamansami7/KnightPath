// Run: node --experimental-transform-types --import ./tests/loader.mjs --test tests/migrations.test.mjs
//
// Migration-workflow tests against an isolated, in-memory Postgres (PGlite).
// No production, staging or user database is touched, and no network or
// Neon connection is used. These tests exercise the exact SQL files that
// `drizzle-kit migrate` applies, using the same migrator Drizzle Kit uses
// under the hood (drizzle-orm/pglite/migrator -> pg-core dialect.migrate).
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
  cpSync,
  mkdirSync,
  copyFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import os from "node:os";
import { loadJournalSnapshots, snapshotPathForEntry } from "../scripts/db-baseline-utils.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = join(root, "..", "migrations");

// Mirror the migrate contract: drizzle-orm computes the ledger hash as the
// sha256 of the raw SQL file and orders by the journal `when` timestamp.
function hashOf(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

async function newDb() {
  const client = new PGlite();
  await client.waitReady;
  return client;
}

async function migrateFolder(client, folder) {
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: folder });
  return db;
}

function copyMigrations(destFolder, { onlyTags = null } = {}) {
  cpSync(migrationsFolder, destFolder, { recursive: true });
  if (onlyTags) {
    const journal = JSON.parse(
      readFileSync(join(destFolder, "meta", "_journal.json"), "utf8"),
    );
    const keep = new Set(onlyTags);
    for (const entry of journal.entries) {
      if (!keep.has(entry.tag)) {
        rmSync(join(destFolder, `${entry.tag}.sql`), { force: true });
        rmSync(
          join(destFolder, "meta", `${String(entry.idx).padStart(4, "0")}_snapshot.json`),
          { force: true },
        );
      }
    }
    journal.entries = journal.entries.filter((e) => keep.has(e.tag));
    writeFileSync(
      join(destFolder, "meta", "_journal.json"),
      JSON.stringify(journal, null, 2),
    );
  }
  return destFolder;
}

async function tableExists(client, name, schema = "public") {
  const r = await client.query(
    `select 1 from information_schema.tables where table_schema = $1 and table_name = $2`,
    [schema, name],
  );
  return r.rowCount > 0;
}

async function listTables(client, schema = "public") {
  const r = await client.query(
    `select table_name from information_schema.tables where table_schema = $1 order by table_name`,
    [schema],
  );
  return r.rows.map((r) => r.table_name);
}

async function indexExists(client, name) {
  const r = await client.query(`select 1 from pg_indexes where indexname = $1`, [
    name,
  ]);
  return r.rowCount > 0;
}

const EXPECTED_TABLES = [
  "users",
  "sessions",
  "games",
  "puzzle_attempts",
  "exercise_progress",
  "training_logs",
  "saved_positions",
  "online_games",
];


test("baseline resolves numbered Drizzle snapshots and validates their journal chain", () => {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"),
  );

  const snapshots = loadJournalSnapshots(join(migrationsFolder, "meta"), journal);

  assert.equal(snapshots.length, journal.entries.length);
  for (let index = 0; index < journal.entries.length; index += 1) {
    const entry = journal.entries[index];
    assert.equal(
      snapshotPathForEntry(join(migrationsFolder, "meta"), entry),
      join(
        migrationsFolder,
        "meta",
        `${String(entry.idx).padStart(4, "0")}_snapshot.json`,
      ),
    );
    assert.equal(snapshots[index].dialect, journal.dialect);
    assert.equal(String(snapshots[index].version), String(journal.version));
    assert.equal(
      snapshots[index].prevId,
      index === 0 ? "00000000-0000-0000-0000-000000000000" : snapshots[index - 1].id,
    );
  }
});

test("baseline snapshot loader rejects a missing numbered snapshot", () => {
  const tmp = mkdtempSync(join(os.tmpdir(), "kp-baseline-missing-"));
  const meta = join(tmp, "meta");
  mkdirSync(meta, { recursive: true });

  const journalPath = join(migrationsFolder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  copyFileSync(journalPath, join(meta, "_journal.json"));
  copyFileSync(
    join(migrationsFolder, "meta", "0000_snapshot.json"),
    join(meta, "0000_snapshot.json"),
  );

  assert.throws(
    () => loadJournalSnapshots(meta, journal),
    /Missing snapshot for 0001_add_user_id_indexes.*0001_snapshot\.json/,
  );

  rmSync(tmp, { recursive: true, force: true });
});

test("1. a fresh database reaches the expected schema", async () => {
  const client = await newDb();
  await migrateFolder(client, migrationsFolder);

  const tables = await listTables(client);
  for (const t of EXPECTED_TABLES) {
    assert.ok(tables.includes(t), `expected table "${t}" to exist`);
  }
  // Enums
  const enums = await client.query(
    `select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = 'public' and t.typtype = 'e'`,
  );
  const enumNames = enums.rows.map((r) => r.typname).sort();
  assert.deepEqual(enumNames, ["game_source", "online_game_status"]);
  await client.close();
});

test("2. migrations apply in the correct order", async () => {
  const client = await newDb();
  await migrateFolder(client, migrationsFolder);

  const rows = await client.query(
    `select hash, created_at from "drizzle"."__drizzle_migrations" order by created_at asc`,
  );
  assert.equal(rows.rowCount, 2, "both migrations should be recorded");
  assert.ok(
    Number(rows.rows[0].created_at) < Number(rows.rows[1].created_at),
    "migrations must be recorded in chronological order",
  );
  for (const idx of [
    "puzzle_attempts_user_idx",
    "saved_positions_user_idx",
    "training_logs_user_idx",
  ]) {
    assert.ok(await indexExists(client, idx), `expected index "${idx}"`);
  }
  await client.close();
});

test("3. already-applied migrations are not applied again", async () => {
  const client = await newDb();
  await migrateFolder(client, migrationsFolder);
  await client.query(
    `insert into users (email, name, is_anonymous) values ('repeat@example.com', 'Repeat', false)`,
  );
  // Idempotent re-run: must not duplicate ledger rows or data.
  await migrateFolder(client, migrationsFolder);

  const rows = await client.query(
    `select count(*)::int as n from "drizzle"."__drizzle_migrations"`,
  );
  assert.equal(rows.rows[0].n, 2, "re-running must not add duplicate ledger rows");
  const users = await client.query(`select count(*)::int as n from users`);
  assert.equal(users.rows[0].n, 1, "data must survive a re-run of migrate");
  await client.close();
});

test("4. a failed migration reports an error and leaves no partial schema", async () => {
  const tmp = mkdtempSync(join(os.tmpdir(), "kp-migrate-"));
  copyMigrations(tmp);
  // Corrupt the first migration so it cannot apply.
  writeFileSync(
    join(tmp, "0000_initial_schema.sql"),
    "THIS STATEMENT IS NOT VALID SQL AND MUST FAIL;",
  );

  const client = await newDb();
  await assert.rejects(
    () => migrateFolder(client, tmp),
    "migrate must reject when a migration statement fails",
  );

  assert.equal(
    await tableExists(client, "users"),
    false,
    "failed migration must not leave partial tables",
  );
  const ledger = await client.query(
    `select count(*)::int as n from "drizzle"."__drizzle_migrations"`,
  );
  assert.equal(ledger.rows[0].n, 0, "a failed migration must not be recorded");
  await client.close();
  rmSync(tmp, { recursive: true, force: true });
});

test("5/6/7. existing records survive a non-destructive upgrade (users, games, PGN, progress)", async () => {
  const tmpBase = mkdtempSync(join(os.tmpdir(), "kp-upg-"));
  const tmpFull = mkdtempSync(join(os.tmpdir(), "kp-upg-full-"));
  copyMigrations(tmpBase, { onlyTags: ["0000_initial_schema"] });
  copyMigrations(tmpFull);

  const client = await newDb();
  // Apply only the initial schema (no per-user indexes yet).
  await migrateFolder(client, tmpBase);

  const userId = (
    await client.query(
      `insert into users (email, name, is_anonymous) values ('keep@example.com', 'Keep', false) returning id`,
    )
  ).rows[0].id;
  await client.query(
    `insert into games (user_id, pgn) values ($1, '1. e4 e5 2. Nf3 Nc6 *')`,
    [userId],
  );
  await client.query(
    `insert into puzzle_attempts (user_id, puzzle_id, solved) values ($1, 'p1', true)`,
    [userId],
  );
  await client.query(
    `insert into exercise_progress (user_id, kind, item_id, completed) values ($1, 'puzzle', 'p1', true)`,
    [userId],
  );
  await client.query(
    `insert into training_logs (user_id, activity, minutes) values ($1, 'tactics', 10)`,
    [userId],
  );
  await client.query(
    `insert into saved_positions (user_id, name, fen) values ($1, 'mid', '8/8/8/8/8/8/8/4K3 w - - 0 1')`,
    [userId],
  );

  // Now apply the full set: 0000 is skipped (already recorded), 0001 runs as a
  // non-destructive upgrade that adds indexes.
  await migrateFolder(client, tmpFull);

  assert.equal((await client.query(`select count(*)::int n from users`)).rows[0].n, 1);
  assert.equal((await client.query(`select count(*)::int n from games`)).rows[0].n, 1);
  const pgn = (
    await client.query(`select pgn from games where user_id = $1`, [userId])
  ).rows[0].pgn;
  assert.equal(pgn, "1. e4 e5 2. Nf3 Nc6 *");
  assert.equal(
    (await client.query(`select count(*)::int n from puzzle_attempts`)).rows[0].n,
    1,
  );
  assert.equal(
    (await client.query(`select count(*)::int n from exercise_progress`)).rows[0].n,
    1,
  );
  assert.equal(
    (await client.query(`select count(*)::int n from training_logs`)).rows[0].n,
    1,
  );
  assert.equal(
    (await client.query(`select count(*)::int n from saved_positions`)).rows[0].n,
    1,
  );
  assert.ok(await indexExists(client, "puzzle_attempts_user_idx"));
  assert.ok(await indexExists(client, "training_logs_user_idx"));
  assert.ok(await indexExists(client, "saved_positions_user_idx"));
  await client.close();
  rmSync(tmpBase, { recursive: true, force: true });
  rmSync(tmpFull, { recursive: true, force: true });
});

test("8. foreign keys continue working after migration", async () => {
  const client = await newDb();
  await migrateFolder(client, migrationsFolder);

  const userId = (
    await client.query(
      `insert into users (email, name, is_anonymous) values ('fk@example.com', 'FK', false) returning id`,
    )
  ).rows[0].id;
  await client.query(`insert into games (user_id, pgn) values ($1, '1. e4 *')`, [
    userId,
  ]);
  await assert.rejects(
    client.query(`insert into games (user_id, pgn) values ($1, '1. e4 *')`, [
      "00000000-0000-0000-0000-000000000000",
    ]),
    "foreign key violation must be enforced",
  );
  await client.query(`delete from users where id = $1`, [userId]);
  assert.equal(
    (await client.query(`select count(*)::int n from games`)).rows[0].n,
    0,
    "child rows must cascade-delete with their owner",
  );
  await client.close();
});

test("9. unique constraints behave correctly after migration", async () => {
  const client = await newDb();
  await migrateFolder(client, migrationsFolder);

  await client.query(
    `insert into users (email, name, is_anonymous) values ('dup@example.com', 'A', false)`,
  );
  await assert.rejects(
    client.query(
      `insert into users (email, name, is_anonymous) values ('dup@example.com', 'B', false)`,
    ),
    "duplicate email must be rejected",
  );
  // Null emails allowed (guests) — unique constraints ignore NULLs.
  await client.query(
    `insert into users (name, is_anonymous) values ('Guest1', true)`,
  );
  await client.query(
    `insert into users (name, is_anonymous) values ('Guest2', true)`,
  );

  const u = (
    await client.query(
      `insert into users (email, name, is_anonymous) values ('g@example.com', 'G', false) returning id`,
    )
  ).rows[0].id;
  await client.query(
    `insert into games (user_id, external_id, pgn) values ($1, 'ext-1', '1. e4 *')`,
    [u],
  );
  await assert.rejects(
    client.query(
      `insert into games (user_id, external_id, pgn) values ($1, 'ext-1', '1. e4 *')`,
      [u],
    ),
    "duplicate (user_id, external_id) must be rejected",
  );

  await client.query(
    `insert into sessions (user_id, token_hash, expires_at) values ($1, 'tok-a', now() + interval '1 day')`,
    [u],
  );
  await assert.rejects(
    client.query(
      `insert into sessions (user_id, token_hash, expires_at) values ($1, 'tok-a', now() + interval '1 day')`,
      [u],
    ),
    "duplicate token_hash must be rejected",
  );

  await client.query(
    `insert into online_games (code, white_user_id, white_name) values ('ABCD', $1, 'White')`,
    [u],
  );
  await assert.rejects(
    client.query(
      `insert into online_games (code, white_user_id, white_name) values ('ABCD', $1, 'White')`,
      [u],
    ),
    "duplicate online game code must be rejected",
  );
  await client.close();
});

test("10. applied schema matches the Drizzle schema the app uses", async () => {
  const client = await newDb();
  const db = await migrateFolder(client, migrationsFolder);

  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"),
  );
  const ledger = await client.query(
    `select count(*)::int n from "drizzle"."__drizzle_migrations"`,
  );
  assert.equal(ledger.rows[0].n, journal.entries.length);

  // Every table/column the application schema expects must exist. A no-op
  // select (limit 0) still forces Postgres to validate the columns; a missing
  // column would throw, proving the migration output matches the schema.
  const schema = await import("@/db/schema");
  const tables = [
    schema.users,
    schema.sessions,
    schema.games,
    schema.puzzleAttempts,
    schema.exerciseProgress,
    schema.trainingLogs,
    schema.savedPositions,
    schema.onlineGames,
  ];
  for (const table of tables) {
    await db.select().from(table).limit(0);
  }

  // The ledger hash matches what db:baseline / the migrator compute, proving
  // the baseline script and Drizzle Kit agree on bookkeeping.
  const rows = await client.query(
    `select hash, created_at from "drizzle"."__drizzle_migrations" order by created_at asc`,
  );
  for (let i = 0; i < journal.entries.length; i++) {
    const sql = readFileSync(
      join(migrationsFolder, `${journal.entries[i].tag}.sql`),
      "utf8",
    );
    assert.equal(
      rows.rows[i].hash,
      hashOf(sql),
      "ledger hash must be sha256 of the SQL",
    );
    assert.equal(
      Number(rows.rows[i].created_at),
      journal.entries[i].when,
      "ledger ordering must match the journal",
    );
  }
  await client.close();
});

test("migration SQL contains no destructive statements", async () => {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8"),
  );
  const forbidden =
    /\b(drop\s+table|drop\s+type|truncate|delete\s+from|alter\s+table[^;]*\bdrop\b)/i;
  for (const entry of journal.entries) {
    const sql = readFileSync(
      join(migrationsFolder, `${entry.tag}.sql`),
      "utf8",
    );
    assert.equal(
      forbidden.test(sql),
      false,
      `migration ${entry.tag} must not contain destructive statements`,
    );
  }
});
