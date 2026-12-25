import { defineConfig } from "drizzle-kit";
import "dotenv/config";

/**
 * Drizzle Kit configuration for KnightPath.
 *
 * Migrations run against a *direct* (non-pooled) PostgreSQL connection.
 * Neon's pooled `DATABASE_URL` (the `?pooler` endpoint) cannot run every
 * DDL statement and will intermittently reject migrations, so we prefer
 * `DIRECT_URL` and fall back to `DATABASE_URL` only when no direct URL
 * is configured (e.g. a local development database).
 *
 * Never hardcode a connection string here. The same values that the running
 * application reads (`DATABASE_URL`) drive migrations via `DIRECT_URL`.
 *
 * The migrations bookkeeping table is pinned so that the CLI, the in-app
 * migrator and the `scripts/db-baseline.mjs` safety script all agree on the
 * exact location and shape of the applied-migrations ledger.
 */
const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

if (!url) {
  throw new Error(
    "Database connection string is required for Drizzle Kit. " +
      "Set DIRECT_URL (preferred for migrations) or DATABASE_URL in your environment.",
  );
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./migrations",
  verbose: true,
  dbCredentials: { url },
  migrations: {
    table: "__drizzle_migrations",
    schema: "drizzle",
  },
});
