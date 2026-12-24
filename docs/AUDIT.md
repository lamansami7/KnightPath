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

## Known limitations

- Rate limits are held in memory, per server instance, and trust `x-forwarded-for`.
- Accuracy and move grades are estimates from Stockfish, not Chess.com's figures.
- Weakness detection is heuristic pattern matching; it needs two or more reviewed games.
- Online play polls the server; there is no websocket push.
- Piece art "Neo" is original; it resembles, but is not, Chess.com's artwork.
