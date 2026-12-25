# KnightPath audit and improvement record

## Findings at the start of this pass

| Priority | Finding | Resolution |
|---|---|---|
| High | No cross-site request protection on API writes | `src/proxy.ts` checks Origin |
| High | No rate limiting on login, signup or imports | `src/lib/server/rate-limit.ts` |
| High | Weak input validation (ids, analysis payload, FEN, avatar URL) | Validated in each route |
| High | Online game responses exposed account ids; join/move races | `publicGame`, conditional updates |
| High | Time controls without increment were never classified | Fixed in `pgn.ts` (found by a unit test) |
| Medium | Review engine workers were never freed and could not be cancelled mid-search | Engine `dispose`, abort signals, per-device limits |
| Medium | Full Chess.com sync on every page load | Only when older than 15 minutes |
| Medium | 38 lint errors, no tests | Lint clean; unit, integration and browser tests |

## Tests

```
node --experimental-transform-types --import ./tests/loader.mjs --test tests/unit.test.mjs
BASE_URL=http://localhost:3000 node --test tests/integration.test.mjs
BASE_URL=http://localhost:3000 NODE_PATH=<playwright>/node_modules node tests/e2e.cjs
```

The integration and browser tests create throw-away accounts in the database, and use the network
(Chess.com and Lichess). Set `OFFLINE=1` to skip the two network tests.

## Database

Changes are additive only (`users.last_sync_at`), applied with `drizzle-kit push`.
There are no versioned migration files; add them before a production deployment with real users.

## Guest-to-account migration

`mergeGuestInto` previously moved only games, puzzle attempts, training
logs and saved positions, in four separate statements with no transaction,
and left duplicate games orphaned under the guest account. `exercise_progress`
was never migrated, so guest learning progress was lost on login.

The migration now lives in `src/lib/guest-merge.ts` and runs in a single
transaction: it moves every learning table, merges `exercise_progress`
conflicts (completed = OR, score = max, attempts = sum, best result from
the newest row), deletes guest duplicate games (destination copy wins),
cancels the guest's open online games without transferring live seats,
deletes guest sessions, and removes the guest account when no online game
references it. It refuses to run unless the source is anonymous and the
destination is a registered account, and it is only ever called from the
login route with the session-derived guest id — there is no public endpoint
that accepts arbitrary account ids.

Tests: `tests/guest-merge.test.mjs` (isolated PGlite database).

## Authentication security pass — 2026-12-25

Confirmed issues and fixes (highest priority first):

| Severity | Finding | Resolution |
|---|---|---|
| High | Session fixation: signing up by upgrading a guest row (and logging in while holding another session) kept the pre-authentication token valid for the real account, so a token planted before signup would ride the upgrade. | Login and signup now call `rotateSession()`, which deletes the current session row before issuing a new one. |
| High | Login response timing revealed whether an email was registered (no password verification ran for unknown accounts). | `verifyPasswordDummy()` burns one scrypt verification on the unknown-account/passwordless path; signup's duplicate-email 409 is timed the same way. |
| Medium | Rate-limiter map grew without bound: cleanup only ran past 5,000 keys and only removed expired entries, so a flood of distinct keys (e.g. forged forwarded-for values) exhausted memory. | Hard cap of 10,000 windows with periodic expiry sweeps and oldest-first eviction. |
| Medium | `clientKey` trusted the *first* `x-forwarded-for` entry, which is client-supplied and forgeable, defeating every IP-based limit. | Uses the rightmost entry (appended by the outermost proxy) and ignores a forged prefix. |
| Medium | No rate limit on guest creation (unauthenticated, writes user+session rows per request), profile updates, online-game creation, progress writes, or Lichess sync. | Per-IP limit on guest creation; per-account limits on the authenticated routes. |
| Medium | Missing-Origin requests were trusted by the CSRF check. (Note: `src/proxy.ts` *is* active — it is the Next.js 16 middleware convention and shows as "Proxy (Middleware)" in build output — but it waved through any request without an Origin header.) | `sameOrigin` now requires an explicit match; the proxy also accepts Fetch Metadata `Sec-Fetch-Site: same-origin` when Origin is absent. |
| Medium | No request-body size limits on auth/profile/progress JSON routes, and profile accepted arbitrary chess-site usernames later interpolated into outbound fetch URLs. | `readJsonLimited()` streams bodies with a hard cap (16 KiB auth/profile, 64 KiB progress); profile usernames must match `isUsername`. |
| Low | Password hashes used Node's scrypt defaults (N=16384) with parameters not recorded, so the cost could never be raised. | New `v2:N:r:p:salt:hash` format at N=32768, legacy hashes still verify, stored parameters are sanity-capped so verification cannot be turned into a DoS. |
| Low | `sessions.token_hash` had no index (sequential scan on every authenticated request) and expired sessions were only deleted when encountered. | Unique index on `token_hash`, index on `expires_at`, and an opportunistic expired-session sweep in `createSession`. Requires `drizzle-kit push` on deploy. |
| Low | Concurrent duplicate signups could surface a raw database error. | Unique-violation is mapped to the same 409; other failures return a generic 500. |

Regression tests: `tests/security.test.mjs` (password format/legacy/tamper
handling, dummy verification, origin checks, bounded body parsing) plus new
rate-limiter bound and forwarded-for cases in `tests/unit.test.mjs`.
`npm test` (unit + security + guest-merge) passes; lint, typecheck, and
production build are clean. `tests/integration.test.mjs` (needs a live
server + PostgreSQL) was not run in the audit sandbox.

Verified sound, no change needed: 256-bit random session tokens stored only
as SHA-256 hashes; HttpOnly/Secure-on-HTTPS/Path=/ cookies; guest merge
deletes guest sessions; every user-data route scopes queries by the
session-derived user id (no client-supplied ownership); `toSafeUser`
never exposes the password hash; external fetches use fixed hosts with
validated usernames (no SSRF); no open redirects.

## Database migration system overhaul — 2026-12-25

Goal: make KnightPath's database reliable, secure and maintainable for a future
production release without touching existing accounts, chess data, auth or
application behavior.

### Findings (verified against the code, not assumed)

| Severity | Finding | Resolution |
|---|---|---|
| High | No versioned migration history. The schema was applied with `drizzle-kit push`, which is non-idempotent, unversioned and not safe to repeat against a live database. | Introduced `migrations/` with SQL migrations + Drizzle journal/snapshots, applied with `drizzle-kit migrate`. |
| High | Hardcoded credentials in source: `drizzle.config.json` contained a hardcoded local connection string with an embedded password. | Deleted `drizzle.config.json`; replaced with `drizzle.config.ts` that reads `DIRECT_URL`/`DATABASE_URL` from the environment (no secrets in source). |
| High | No safe path for an existing database created via `push`. Running `db:migrate` against it would fail on the already-existing tables and leave no record of what is applied. | Added `scripts/db-baseline.mjs`, which verifies the live schema against each migration's snapshot and records the matching migrations as applied (with `--apply`) without ever running destructive DDL. |
| Medium | Application and migration connections were not separated. Migrations were meant to use a *direct* connection, but nothing enforced it; Neon's pooled endpoint intermittently rejects DDL. | `drizzle.config.ts` prefers `DIRECT_URL` (direct) and falls back to `DATABASE_URL` (pooled) only when no direct URL is set. The app keeps using the pooled `DATABASE_URL`. |
| Medium | Missing package scripts: `db:generate`, `db:migrate`, `db:check`, `db:baseline`. README referenced `npm run db:push` and `drizzle.config.ts`, neither of which existed as such. | Added `db:generate`, `db:migrate`, `db:check`, `db:baseline`, plus `db:push` and `db:studio` (the latter two clearly documented as dev/testing only). Fixed the README to match. |
| Medium | `puzzle_attempts`, `training_logs` and `saved_positions` are queried by `user_id` on every dashboard/progress load, but had no index. Postgres does not auto-index foreign keys. | Added three additive, non-destructive indexes (`puzzle_attempts_user_idx`, `training_logs_user_idx`, `saved_positions_user_idx`) via migration `0001_add_user_id_indexes`. No constraint that could reject existing rows. |
| Low | The health endpoint returned `{ ok: false }` with no error code on database outage. | `src/app/api/health/route.ts` now returns `{ ok: false, error: "database_unavailable" }` with HTTP 503, never echoing SQL errors, connection strings or credentials. |
| Low | `src/db/index.ts` created a pool with no size/timeout limits and no error handler; an idle connection error could crash the process. | Added conservative `max`/timeout limits (env-overridable) and a pool `error` handler that logs without leaking details. |

### Schema integrity review (no rejections introduced)

All eight tables and both enums were reviewed for primary keys, foreign keys,
unique constraints, indexes, nullability, defaults, timestamp handling, ownership
and cascade behavior:

- Every user-owned table (`sessions`, `games`, `puzzle_attempts`,
  `exercise_progress`, `training_logs`, `saved_positions`, `online_games`) has a
  `user_id` FK with `ON DELETE CASCADE`, so deleting a user removes their data.
- Unique constraints are correct and NULL-safe: `users.email` (guests have NULL
  emails), `games(user_id, external_id)` (NULL external_id is not treated as a
  duplicate), `sessions.token_hash`, `online_games.code`,
  `exercise_progress(user_id, kind, item_id)`. The guest-merge logic already
  relies on these and was not changed.
- `created_at`/`updated_at` use `timestamptz` with `now()` defaults throughout.
- No constraint was added that could reject a valid existing row. The only schema
  change is three new indexes (additive).

### Migration architecture

- `drizzle.config.ts` — TypeScript config, reads `DIRECT_URL`/`DATABASE_URL` from
  the environment, pins the ledger to `drizzle.__drizzle_migrations`.
- `migrations/0000_initial_schema.sql` — the full current schema, generated from
  `src/db/schema.ts` (NOT hand-written), so it exactly matches the application.
- `migrations/0001_add_user_id_indexes.sql` — the three additive indexes.
- `migrations/meta/` — Drizzle journal (`_journal.json`) and per-migration
  snapshots, which `drizzle-kit check` and `db:baseline` rely on.
- `scripts/db-baseline.mjs` — safe existing-database baseline (verify-then-record).
- Migrations are **never** run by `dev`/`build`/`start`; they are an explicit
  operation only. Each migration runs in its own transaction and is recorded only
  on success, so a failure cannot leave the database in an undocumented partial
  state.
- The ledger hash is the sha256 of the SQL file and ordering uses the journal
  `when` timestamp — the same contract `drizzle-kit migrate`, the pglite
  migrator, and `db:baseline` all honor — so a fresh DB, a baselined DB, and the
  tests all agree on what "applied" means.

### Tests

`tests/migrations.test.mjs` runs entirely against an isolated in-memory Postgres
(PGlite). It needs no Neon connection and never touches user data; it covers:
(1) a fresh DB reaches the expected schema, (2) migrations apply in order, (3)
already-applied migrations are not re-applied, (4) failed migrations report
errors and leave no partial schema, (5–7) users/games/PGN/exercise progress
survive a non-destructive upgrade, (8) foreign keys still enforce and cascade,
(9) unique constraints behave, (10) the applied schema matches the Drizzle
schema the app uses, plus a guard that no migration contains destructive SQL.

### Known limitations

- `db:baseline` and `db:migrate` require a real PostgreSQL server; the PGlite
  tests validate the migration *files and workflow*, not a live Neon run. A live
  dry-run (`db:baseline` without `--apply`) is the recommended pre-apply check.
- Migrations applied with `drizzle-kit push` in the past left no ledger; such
  databases must be baselined once (see README) before `db:migrate` is used.
- Some PostgreSQL DDL (e.g. `ALTER TYPE ... ADD VALUE`) cannot run inside a
  transaction; future migrations using it need an explicit maintenance step and
  are flagged by `db:check`.

## Known limitations

- Rate limits are held in memory, per server instance. The client key uses
  the rightmost `x-forwarded-for` entry, which is only trustworthy when the
  app sits behind a platform proxy that appends it.
- Accuracy and move grades are estimates from Stockfish, not Chess.com's figures.
- Weakness detection is heuristic pattern matching; it needs two or more reviewed games.
- Online play polls the server; there is no websocket push.
- Piece art "Neo" is original; it resembles, but is not, Chess.com's artwork.


## Cross-feature reliability audit (2026-12-25)

A full user-journey audit (auth/guest migration, Chess.com/Lichess import,
dashboard/statistics consistency, bot + online play, analysis/review
persistence, training progress) ran against an isolated PGlite database.
Browser end-to-end tests were **not** executed in that environment (no
Playwright/browser binaries available); automated coverage is unit +
integration via `node --test` (`npm test`), plus `typecheck`, `lint`,
production `build`, and `db:check`.

Bugs found and fixed in that pass:

- **Hardcoded Chess.com username.** The client auto-synced
  `losewin771` into every account without a saved Chess.com username, so one
  person's imported games could land in another user's library. The default
  is removed; auto-sync only runs for a username the server already saved.
  The ratings cache is now scoped per user id (`kp-ratings:<id>`) so one
  account's ratings cannot leak into another on a shared browser.
- **Unknown-colour scoring.** Games whose `userColor` could not be determined
  were scored as if the user played Black. `userResult`/`opponentRating`/
  `userRating` now return `null` for unknown colour.
- **Partial Chess.com sync marked complete.** A month that failed to fetch no
  longer bumps `lastSyncAt`, so the next visit retries it. A Chess.com
  profile without an avatar no longer erases the user's custom avatar.
- **PGN time-control units.** Bot and online games stored the UI's
  minute-based control (`10+0`) as if it were seconds. Stored PGNs now use
  seconds (`600+0`), matching Chess.com/Lichess exports.
- **Online draw header.** Agreed draws were persisted with the non-standard
  result literal `1/2-1-2`; now `1/2-1/2`.
- **Silent training failures.** Failed progress/positions saves in Tactics,
  Rush, Lessons, Endgames, Openings, Mistake Drills, and Analysis now surface
  a toast with the server's message instead of failing invisibly; a failed
  review save can be retried without re-running Stockfish.
- **Review accuracy drift.** `PATCH /api/games/:id` used to let stored
  accuracy columns and the embedded review disagree; the analysis payload is
  now authoritative (rounded), and column-only patches sync the stored review.
- **Missing metadata on direct saves.** Bot/online game saves now derive
  `timeClass`, `eco`, and `opening` instead of storing `null`.
- **Non-atomic progress writes.** A training attempt's progress update,
  puzzle-attempt row, and training log are now one transaction.
- **Online restore/rematch resilience.** A transient fetch error no longer
  forgets the saved online game, and rematch polling follows to the new game
  code even if the first follow-up load failed.
- **List payload cost.** `GET /api/games` no longer ships every PGN (the
  largest column) unless `?pgn=1`; pages that replay moves request it
  explicitly, and batch analysis fetches single games on demand. Saved
  positions list is capped and position creation is rate-limited.

- **Stale progress responses.** `useProgress` now ignores out-of-order reload
  responses (request-sequence guard), so two rapid training saves cannot let
  the older response overwrite the newer state.
- **Finished bot games lost on reload.** A finished bot game whose save failed
  existed only in memory; it is now kept in a localStorage outbox
  (`kp-bot-game-finished`) and retried on the next visit until the server
  confirms the save.
- **Online resign/draw races.** Resign and draw offer/accept/decline rewrote
  the PGN from a snapshot conditioned only on `status = active`, so a move
  landing concurrently could be overwritten. They now use the same
  fen + `lastMoveAt` optimistic-concurrency condition as moves.
- **Corrupt online replay fallback.** `replayOnlineChess` no longer fabricates
  an empty move history for a mid-game FEN (empty/unparseable PGN), and it
  rejects rows whose PGN ply count disagrees with the FEN move number —
  later writes rebuild the PGN from SANs, so a partial history would have
  silently truncated the game.

Still open (documented, not hidden): progress writes compute the new attempt
count inside the transaction but two concurrent saves for the same exercise
can still both read the same base value; the saved-positions list has no
pagination beyond the 1000-row cap; `users.theme` is written by no current
client (theme lives in local `kp-prefs-v3`); and browser-level e2e remains
unverified in environments without a browser binary.
