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
