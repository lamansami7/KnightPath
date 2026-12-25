# KnightPath

Free chess training platform: import your public Chess.com (or Lichess) games,
review them move-by-move with Stockfish in your browser, detect recurring
weaknesses from real evidence, and train with drills built from your own
mistakes. Tactics, openings, endgames, lessons, bots and online games included.

Visitors land on a public homepage — no account, no prefilled profile. Looking
up a public Chess.com username works without an account; importing and saving
progress requires a free KnightPath account (username + email + password).

## Run locally

```bash
cp .env.example .env   # set DATABASE_URL (pooled) and DIRECT_URL (direct)
npm install
npm run db:migrate     # apply versioned migrations to your PostgreSQL
npm run dev            # http://localhost:3000
```

`DATABASE_URL` is used by the running app; `DIRECT_URL` is used by Drizzle Kit
for schema migrations. Never commit `.env`. See `docs/AUDIT.md` for the full
migration and deployment workflow.

## Database migrations

KnightPath uses **versioned, SQL-based migrations** managed by Drizzle Kit
(`drizzle-kit`), not the schemaless `drizzle-kit push` workflow. Migrations live
in `migrations/` (SQL files) plus `migrations/meta/` (Drizzle's journal and
snapshots). Every migration is tracked in a `drizzle.__drizzle_migrations`
ledger table so it is applied exactly once, in order, and never re-applied.

### Package scripts

| Script | Purpose |
|---|---|
| `npm run db:generate` | Create a new migration from a `src/db/schema.ts` change (no DB needed). |
| `npm run db:migrate` | Apply pending migrations to the database in order. |
| `npm run db:check` | Verify the migration journal is consistent and matches the database. |
| `npm run db:baseline` | Safely record existing tables as "already migrated" (existing DBs only). |
| `npm run db:push` | **Dev/testing only.** Push the schema directly (no versioning, no safety). Never use in production. |
| `npm run db:studio` | Open Drizzle Studio to browse the database. |

### Configure the database

- `DATABASE_URL` — the connection the app uses. A Neon *pooled* endpoint is fine
  here. **Never** hardcode it; load it from `.env` / your host's secrets.
- `DIRECT_URL` — a *direct* (non-pooled) PostgreSQL connection used for
  migrations. Neon's pooled endpoint intermittently rejects DDL, so migrations
  must use the direct endpoint. If `DIRECT_URL` is unset, the tooling falls back
  to `DATABASE_URL`.

The Drizzle configuration is `drizzle.config.ts` (TypeScript). It reads the
connection string from the environment and never contains credentials.

### Generate a migration

1. Edit `src/db/schema.ts`.
2. Run `npm run db:generate -- --name describe_change`.
3. **Review the generated `migrations/000N_*.sql`** before committing — confirm
   it is additive (new tables/columns/indexes) and contains no destructive
   statements. Destructive changes (dropping columns/tables, type changes that
   rewrite data) require explicit human approval and a documented recovery plan.

### Apply migrations

```bash
npm run db:migrate      # applies pending migrations transactionally
npm run db:check        # confirms the database matches the migration history
```

Migrations run inside a transaction per file, so a failure rolls back that
migration and leaves the database in a known state (the failed migration is not
recorded). Re-running `db:migrate` resumes from the last successfully applied
migration.

### Fresh database

```bash
npm run db:migrate      # creates every table, enum and index from scratch
```

### Existing database (already has tables from an older `push`)

Do **not** run `db:migrate` directly against a database that was created with
`drizzle-kit push` — the initial `CREATE TABLE` migration would fail on the
already-existing tables. Instead baseline it:

```bash
npm run db:baseline        # dry run: verifies the live schema, prints a plan
npm run db:baseline --apply   # records the matching migrations as applied
npm run db:migrate         # applies any newer migrations (e.g. additive indexes)
```

`db:baseline` connects read-only, verifies that the live schema actually matches
each migration's recorded snapshot, and — only with `--apply` — inserts ledger
rows for the migrations that already exist. It never drops, alters or creates
application tables. If the schema does not match, it refuses and tells you what
is missing. After baselining, future `db:migrate` runs apply only what is new.

### Recover from a failed migration

- `db:migrate` wraps each migration in a transaction; a failure is rolled back
  and not recorded, so simply fix the SQL and re-run `db:migrate`.
- Some PostgreSQL operations cannot run inside a transaction (e.g.
  `ALTER TYPE ... ADD VALUE`). Such migrations must be applied with care, often
  with an explicit maintenance window; `db:check` will flag drift.
- No automatic rollback is provided for already-committed, data-rewriting
  migrations. Reversing one requires a manually written down-migration and, for
  anything destructive, a verified backup.

### Avoid running migrations against production by accident

- Migrations are **never** executed by `npm run dev`, `npm run build`, or
  `next start`. They are an explicit operation only.
- Use a separate `DIRECT_URL` for CI/deploys, scoped to a non-production branch
  or a maintenance connection. Require review of the generated SQL before merge.
- `db:push` is explicitly a development convenience and must not be used against
  production data.

## Verify

```bash
npm run typecheck
npm run lint
npm test                          # unit + security + guest-merge + migration tests (no database needed)
npm run build
# Against a running server with a real database:
BASE_URL=http://localhost:3000 node --test tests/integration.test.mjs
BASE_URL=http://localhost:3000 NODE_PATH=<playwright>/node_modules node tests/e2e.cjs
```

The migration tests (`tests/migrations.test.mjs`) run entirely against an
isolated in-memory Postgres (PGlite): they require no Neon connection and never
touch user data. The integration and browser tests create throw-away accounts in
the configured database and use the network (Chess.com and Lichess); set
`OFFLINE=1` to skip the two network tests.

## Deployment checklist

1. Set `DATABASE_URL` and `DIRECT_URL` in the host's secrets (never in source).
2. On a fresh database: `npm run db:migrate`.
3. On an existing database: `npm run db:baseline --apply`, then `npm run db:migrate`.
4. Verify with `npm run db:check` (expect "Everything's fine").
5. Deploy the build; migrations are not run automatically during the build.

See `docs/AUDIT.md` for the audit history, design decisions and known limitations.
