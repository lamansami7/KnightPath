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

## Known limitations

- Rate limits are held in memory, per server instance, and trust `x-forwarded-for`.
- Accuracy and move grades are estimates from Stockfish, not Chess.com's figures.
- Weakness detection is heuristic pattern matching; it needs two or more reviewed games.
- Online play polls the server; there is no websocket push.
- Piece art "Neo" is original; it resembles, but is not, Chess.com's artwork.

## Second pass — first-time visitor, accounts, public preview (2026-12-24)

Findings that prompted this pass:

| Priority | Finding | Resolution |
|---|---|---|
| High | `DEFAULT_CHESSCOM_USERNAME` hardcoded one person's Chess.com name; the account provider auto-synced it for every visitor, so strangers saw another player's profile/games | Removed everywhere (regression test scans `src/`); nothing syncs automatically |
| High | `/` was the signed-in dashboard; there was no landing page, and the app shell showed a fake "Guest" account | Public landing page at `/` for visitors (hero, Chess.com lookup, how-it-works, features, clearly-labelled sample preview, training explanation, signup CTA, footer); dashboard only after real sign-in |
| High | Every visitor silently got a guest account via `ensureSession()` + `/api/auth/guest` | Deleted; data APIs return a friendly 401. Legacy guest cookies still merge into a real account on login/signup |
| High | Signup had no username, no confirm-password, length-only password rule; login was email-only | `users.username` (unique, additive), 3–20 char usernames, password ≥8 with letter+number, confirm match, duplicate username (case-insensitive) / email → 409; login accepts username or email; change-password endpoint revokes other sessions |
| Medium | Chess.com player/month endpoints required a session, so visitors couldn't preview | Public preview (rate-limited); stats (rapid/blitz/bullet/daily) included; unknown/private profiles get a specific message; importing still requires sign-in and is duplicate-safe (`games_user_external_unique`) |
| Medium | Ratings persisted in `localStorage` leaked across accounts on a shared browser | Removed; dashboard fetches the signed-in user's own public stats fresh |
| Medium | Analysis board had one fixed engine effort and no stop control | Fast/Standard/Deep presets + Stop/Resume; review grading thresholds documented in-app and in `review.ts` |
| Medium | Personal pages rendered empty guest states | `AuthPrompt` sign-in states on Games, Review, Training, Stats, Profile; progress saves from public pages prompt once instead of failing silently |
| Low | Session lookups and progress queries lacked indexes; `drizzle.config.json` hardcoded localhost | Indexes on `sessions.token_hash/user_id`, `puzzle_attempts`, `training_logs`, `saved_positions`; `drizzle.config.ts` reads `DIRECT_URL`/`DATABASE_URL` |

Database change is additive: run `npm run db:push` (with `DIRECT_URL`) before
deploying. Existing rows keep working: legacy accounts without a username can
log in by email and set one in Profile.

Tests: 20 unit tests (incl. mocked Chess.com route tests and a no-hardcoded-user
source scan), updated integration + Playwright suites for the account model.
The sandbox used for this pass has no PostgreSQL and no route to Chess.com, so
integration/e2e were updated but not executed there; typecheck, lint, unit tests
and the production build all pass.

## Third pass — Stockfish repair, review resume, hydration, account scoping (2026-12-24)

### Root cause of every "Stockfish is thinking…" hang

`public/engine/` contained `stockfish-19-lite-single.js` but **not** its
`.wasm` companion. The nmrugg Stockfish JS fetches a sibling `.wasm` (its URL
derived by replacing `.js` with `.wasm` on the script pathname), so the
worker got a 404, never answered `uci`, and every engine feature — game
review (stuck at 0%), endgame training, bots, analysis — waited forever.
No CSP was involved. Fixed by shipping the matching lite-single WASM
(1,845,971 bytes, SHA-256 verified against the npm `stockfish@19.0.2`
tarball; the JS is byte-identical to that package too), serving it as
`application/wasm` from `next.config.ts`, and adding `npm run engine:fetch`
/ `npm run engine:check` (`scripts/fetch-stockfish.mjs`) so the pair can
never silently drift again. The lite-single build (~1.8 MB) is deliberate:
it is the Chromebook-appropriate choice over the ~99 MB full build.

### Engine client (`src/lib/chess/engine.ts`, rewritten)

- Pre-flight WASM probe (HEAD, Range fallback on 405/501, MIME check)
  before booting, cached per boot; distinct `EngineError` codes:
  `unsupported` (no WebAssembly), `asset` (404/wrong MIME incl. SPA-fallback
  HTML), `boot-timeout` (20 s), `search-timeout`, `worker-error`.
- A search that fails mid-flight disposes the worker and retries once on a
  fresh one (unless the caller cancelled); `dispose()` also terminates a
  not-yet-ready `pendingWorker`, so fast unmounts cannot leak workers.
- Default is one worker (two only with >2 GB `deviceMemory`); explicit
  1–4 thread preference respected and capped by hardware concurrency.

### Game review end-to-end

- `reviewGame` accepts a `resume` array: positions already analysed are
  reused, and a position that fails mid-review is retried once after the
  worker is disposed instead of aborting the whole review.
- Review page keeps finished analyses in a ref; Pause stops between moves
  but keeps them, Resume continues with them, Restart clears, Cancel
  clears. A failed save leaves the finished review on screen with a
  Retry-saving button instead of forcing a re-analysis.
- Bulk review on `/games` isolates failures per game (one bad PGN no
  longer abandons the batch) and reloads the list once at the end.

### Training modes

- Endgames: engine effect is abortable (AbortSignal + cleanup), failures
  show an alert with Retry instead of "thinking…" forever.
- MistakeDrill: the async engine check is token-guarded across Next/unmount,
  and an engine failure no longer counts the student's move as wrong.
- Analysis page: searches now run on the `analysis` engine that the Stop
  button actually stops (previously Stop targeted a different singleton).

### Hydration (`rtrvr-ls`)

`rtrvr-ls` appears nowhere in KnightPath's source or served HTML; it is
injected onto `<html>` by a browser extension before hydration (same class
as the well-known `cz-shortcut-listen`). The pre-existing
`suppressHydrationWarning` on `<html>` is retained and documented as scoped
to that single element (theme prefs also mutate `<html>` attributes); it is
never extended into the app tree, and a regression test asserts the total
count stays 1. Real app-caused risks were fixed instead: `AuthPrompt` no
longer reads `window.location` during render, and `GameOver` confetti is
deterministic (no `Math.random()` in a state initializer). A source scan
found no invalid `<p>`-wrapping-block or nested-interactive nesting.

### Accounts, API, database

- `localStorage` keys for the in-browser bot game, tactics rating and rush
  bests are now scoped per account (`kp-…:<userId|guest>`), so a shared
  browser no longer leaks one person's progress to the next sign-in.
- `/api/progress` writes with an atomic upsert (no select-then-write race);
  review-kind progress still follows the latest result, others stay sticky.
- Import returns a trustworthy `latestId` (the inserted row, or the existing
  row when the PGN was a duplicate) instead of guessing the newest row.
- Lichess sync is rate-limited (20/min, parity with Chess.com) and now
  records `lastSyncAt`; Chess.com month preview survives a DB hiccup.
- Login runs a dummy scrypt verification for unknown/password-less accounts
  (same message, equalised timing — no user enumeration); Secure cookies
  are also set in production on non-localhost hosts.
- `src/db/index.ts` no longer throws at import when `DATABASE_URL` is
  missing: public pages and the production build work, `/api/health`
  reports `{"ok":false}` honestly, and DB routes fail per-request.
- Bot portraits under `/bots/*.jpg` never shipped; bot faces and the review
  coach now fall back to drawn Elo-badge/piece artwork on image error
  instead of broken-image icons. Settings/profile logout uses router
  navigation instead of full-page `location.href` reloads.

No schema changes in this pass; nothing was deleted.

### Verification actually executed

- `npm run engine:check` — exit 0 (pair present, hashes and WASM magic verified).
- `npm test` — 26/26 pass, including new `tests/engine.test.mjs`: the real
  shipped JS+WASM booted through the browser-Worker code path (simulated
  Worker global scope + local HTTP server serving `public/`) answering
  `uci`/`isready`, returning a legal `bestmove` from KQ-vs-K, and stopping
  a deep search promptly; plus the Node stdio path. Also new: review
  rejects unreadable PGN before touching the engine, mate/stalemate and
  illegal-move detection via chess.js, and the hydration source guards.
- `npx tsc --noEmit` — clean. `npm run lint` — clean (0 errors, 0 warnings;
  fixes the two pre-existing `location.href` warnings by using the router).
- `npm run build` — succeeds, 35 routes, with **no** `DATABASE_URL` set.
- Production server smoke test: `/` 200, `/training` 200, WASM served 200
  with `Content-Type: application/wasm` + `nosniff` + 7-day cache,
  `/api/auth/me` → `{"user":null}`, `/api/health` → `{"ok":false}` (no DB in
  the sandbox), and zero `rtrvr` occurrences in served HTML.
- Not executed: `tests/e2e.cjs` (Playwright) — no browser is available in
  the sandbox, so true in-browser Worker behaviour is covered by the
  simulated-Worker test above rather than a real Chrome. DB-backed flows
  were not exercised end-to-end for the same reason (no PostgreSQL here);
  they are covered by the integration suite's expectations and unit tests.

Manual step before deploy: `npm run engine:check` in CI, and confirm
`DATABASE_URL` is set — without it the build succeeds but data routes
report unhealthy by design.
