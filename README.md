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
npm run db:push        # apply the Drizzle schema to your Neon PostgreSQL
npm run dev            # http://localhost:3000
```

`DATABASE_URL` is used by the app; `DIRECT_URL` by Drizzle Kit (`drizzle.config.ts`).
Never commit `.env`.

## Verify

```bash
npm run typecheck
npm run lint
npm test                          # unit tests (no database needed)
npm run build
# Against a running server with a real database:
BASE_URL=http://localhost:3000 node --test tests/integration.test.mjs
BASE_URL=http://localhost:3000 NODE_PATH=<playwright>/node_modules node tests/e2e.cjs
```

See `docs/AUDIT.md` for the audit history, design decisions and known limitations.
