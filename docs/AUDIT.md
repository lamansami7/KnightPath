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

## Known limitations

- Rate limits are held in memory, per server instance. The client key uses
  the rightmost `x-forwarded-for` entry, which is only trustworthy when the
  app sits behind a platform proxy that appends it.
- Accuracy and move grades are estimates from Stockfish, not Chess.com's figures.
- Weakness detection is heuristic pattern matching; it needs two or more reviewed games.
- Online play polls the server; there is no websocket push.
- Piece art "Neo" is original; it resembles, but is not, Chess.com's artwork.
