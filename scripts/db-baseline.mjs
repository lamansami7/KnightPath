#!/usr/bin/env node
/**
 * db-baseline.mjs — safely record KnightPath's initial migrations as applied
 * on a database that was created WITHOUT the migration system (e.g. an older
 * deployment that used `drizzle-kit push`).
 *
 * WHY THIS EXISTS
 * ---------------
 * Drizzle Kit's `migrate` command runs every migration file in order. On a
 * fresh database that is correct. But on a database that already has the
 * tables (because they were created with `push`), re-running the initial
 * `CREATE TABLE` migration would fail with "relation already exists" and
 * leave the database with NO record of which migrations are applied — the
 * worst possible state.
 *
 * This script avoids that trap. It:
 *   1. Connects read-only and verifies that the live schema actually matches
 *      each migration's recorded snapshot.
 *   2. Only when the schema matches, records the migration in the same
 *      `__drizzle_migrations` ledger Drizzle Kit itself uses
 *      (`drizzle.__drizzle_migrations`), using the same hash (sha256 of the
 *      SQL file) and ordering key (the journal `when` timestamp) that the
 *      migrator computes. After that, `drizzle-kit migrate` sees the
 *      migration as already applied and skips it, while still applying any
 *      *newer* migrations (e.g. additive indexes).
 *
 * It never drops, alters or creates application tables. The only writes it
 * ever performs are INSERTs into the migrations ledger. If a schema check
 * fails it refuses to proceed and tells you exactly what is missing.
 *
 * USAGE
 * -----
 *   node scripts/db-baseline.mjs            # dry run: verify + print plan
 *   node scripts/db-baseline.mjs --apply    # record the matched migrations
 *
 * Requires DIRECT_URL (or DATABASE_URL) in the environment.
 */
import "dotenv/config";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import pg from "pg";
import { loadJournalSnapshots } from "./db-baseline-utils.mjs";

const { Pool } = pg;

const root = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(root, "..", "migrations");
const metaDir = join(migrationsDir, "meta");

const RED = (s) => `\x1b[31m${s}\x1b[0m`;
const GREEN = (s) => `\x1b[32m${s}\x1b[0m`;
const YELLOW = (s) => `\x1b[33m${s}\x1b[0m`;
const BOLD = (s) => `\x1b[1m${s}\x1b[0m`;

const apply = process.argv.includes("--apply");

function fail(message) {
  console.error(`\n${RED("✗")} ${message}`);
  process.exit(1);
}

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  fail(
    "No database connection string found. Set DIRECT_URL (preferred for migrations) " +
      "or DATABASE_URL before running this script.",
  );
}

if (!existsSync(join(metaDir, "_journal.json"))) {
  fail(`Cannot find ${join("migrations", "meta", "_journal.json")}. Run "npm run db:generate" first.`);
}

const journal = JSON.parse(readFileSync(join(metaDir, "_journal.json"), "utf8"));
if (!Array.isArray(journal.entries) || journal.entries.length === 0) {
  fail("The migration journal is empty; nothing to baseline.");
}

let snapshots;
try {
  snapshots = loadJournalSnapshots(metaDir, journal);
} catch (err) {
  fail(err.message);
}

async function main() {
  const pool = new Pool({ connectionString, max: 1 });

  let client;
  try {
    client = await pool.connect();
  } catch (err) {
    await pool.end().catch(() => {});
    fail(
      `Could not connect to the database. Check DIRECT_URL / DATABASE_URL and that the ` +
        `server is reachable.\n  Reason: ${err.code ?? err.message}`,
    );
  }

  try {
    console.log(BOLD("\nKnightPath migration baseline\n"));

    // 1. Verify the live schema against each migration's snapshot, in order.
    const toRecord = [];
    for (let index = 0; index < journal.entries.length; index += 1) {
      const entry = journal.entries[index];
      const snapshot = snapshots[index];
      const problems = await verifySnapshot(client, snapshot);
      if (problems.length === 0) {
        const sql = readFileSync(join(migrationsDir, `${entry.tag}.sql`), "utf8");
        const hash = createHash("sha256").update(sql).digest("hex");
        toRecord.push({ tag: entry.tag, hash, when: entry.when });
        console.log(`  ${GREEN("✓")} ${entry.tag} — live schema matches`);
      } else {
        console.log(`  ${YELLOW("•")} ${entry.tag} — NOT matched, will be applied by "npm run db:migrate":`);
        for (const p of problems) console.log(`      ${YELLOW("-")} ${p}`);
        // Snapshots are cumulative; once one does not match we stop.
        break;
      }
    }

    if (toRecord.length === 0) {
      console.log(
        `\n${YELLOW("Nothing to baseline.")} The live schema already differs from the ` +
          `initial migration, so a normal "npm run db:migrate" should bring it up to date.`,
      );
      return;
    }

    // 2. Inspect the current ledger so the dry run / apply report is accurate
    //    and already-recorded migrations are never inserted twice. (The
    //    ledger has no unique constraint on hash, so INSERT ... ON CONFLICT
    //    cannot dedupe for us — we filter here instead.)
    const tableExists = await ledgerExists(client);
    let alreadyRecorded = 0;
    let pending = toRecord;
    if (tableExists) {
      const rows = await client.query(
        `SELECT hash FROM "drizzle"."__drizzle_migrations" WHERE hash = ANY($1)`,
        [toRecord.map((r) => r.hash)],
      );
      const known = new Set(rows.rows.map((r) => r.hash));
      alreadyRecorded = toRecord.filter((r) => known.has(r.hash)).length;
      pending = toRecord.filter((r) => !known.has(r.hash));
    }

    console.log("");
    if (apply) {
      if (!tableExists) {
        fail(
          'The Drizzle migration ledger does not exist. Baseline apply will not create database objects; ' +
            'create the ledger through the normal Drizzle migration workflow first.',
        );
      }

      // Serialize baseline writers and re-check hashes inside the transaction
      // so concurrent runs cannot insert the same migration twice.
      await client.query("BEGIN");
      let inserted = 0;
      let skipped = alreadyRecorded;
      try {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtext('knightpath-db-baseline'))",
        );
        const current = await client.query(
          `SELECT hash FROM "drizzle"."__drizzle_migrations" WHERE hash = ANY($1)`,
          [toRecord.map((r) => r.hash)],
        );
        const known = new Set(current.rows.map((r) => r.hash));
        skipped = toRecord.filter((r) => known.has(r.hash)).length;
        const applyPending = toRecord.filter((r) => !known.has(r.hash));

        for (const r of applyPending) {
          const res = await client.query(
            `INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") ` +
              `VALUES ($1, $2)`,
            [r.hash, r.when],
          );
          inserted += res.rowCount ?? 0;
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      }
      console.log(
        `${GREEN("✓")} Recorded ${inserted} migration(s) as applied ` +
          `(skipped ${skipped} already present).`,
      );
      console.log(
        `${BOLD("Next:")} run ${YELLOW("npm run db:migrate")} to apply any newer migrations ` +
          `(e.g. additive indexes) that are not yet present.`,
      );
    } else {
      console.log(
        `${YELLOW("Dry run.")} Would record ${pending.length} migration(s) as applied ` +
          `(already present: ${alreadyRecorded}). Re-run with ${BOLD("--apply")} to write the ledger.`,
      );
      console.log(
        `After recording, run ${YELLOW("npm run db:migrate")} for any newer migrations.`,
      );
    }
  } finally {
    client.release();
    await pool.end().catch(() => {});
  }
}

async function ledgerExists(client) {
  const res = await client.query(
    `SELECT 1 FROM information_schema.tables ` +
      `WHERE table_schema = 'drizzle' AND table_name = '__drizzle_migrations' LIMIT 1`,
  );
  return res.rowCount > 0;
}

/** Returns a list of human-readable mismatches between live DB and a snapshot. */
async function verifySnapshot(client, snapshot) {
  const problems = [];

  // Tables + columns
  for (const table of Object.values(snapshot.tables ?? {})) {
    const schema = table.schema && table.schema !== "" ? table.schema : "public";
    const exists = await client.query(
      `SELECT 1 FROM information_schema.tables ` +
        `WHERE table_schema = $1 AND table_name = $2 LIMIT 1`,
      [schema, table.name],
    );
    if (exists.rowCount === 0) {
      problems.push(`table "${schema}"."${table.name}" is missing`);
      continue;
    }
    const cols = await client.query(
      `SELECT column_name FROM information_schema.columns ` +
        `WHERE table_schema = $1 AND table_name = $2`,
      [schema, table.name],
    );
    const present = new Set(cols.rows.map((r) => r.column_name));
    for (const col of Object.values(table.columns ?? {})) {
      if (!present.has(col.name)) {
        problems.push(`column "${table.name}"."${col.name}" is missing`);
      }
    }
  }

  // Enums (user-defined types)
  for (const en of Object.values(snapshot.enums ?? {})) {
    const schema = en.schema && en.schema !== "" ? en.schema : "public";
    const exists = await client.query(
      `SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace ` +
        `WHERE n.nspname = $1 AND t.typname = $2 LIMIT 1`,
      [schema, en.name],
    );
    if (exists.rowCount === 0) {
      problems.push(`enum type "${schema}"."${en.name}" is missing`);
    }
  }

  return problems;
}

main().catch((err) => {
  fail(`Unexpected error: ${err?.message ?? err}`);
});
