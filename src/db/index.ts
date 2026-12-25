import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * Application database connection.
 *
 * This module only *establishes the connection pool*. It never runs
 * migrations — those are an explicit operation via `npm run db:migrate`
 * (Drizzle Kit) so that `next dev`, `next build` and `next start` can never
 * mutate the schema automatically. See docs/AUDIT.md for the workflow.
 *
 * The application uses the (optionally pooled) `DATABASE_URL`. Migrations use
 * the separate, direct `DIRECT_URL` configured in drizzle.config.ts, so the
 * two never share a connection or a transaction.
 */

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  // Intentionally does NOT include the connection string or any credential.
  throw new Error(
    "DATABASE_URL is required to connect to the database. " +
      "Set it in your environment or .env file (see .env.example).",
  );
}

// Reuse a single pool across hot-reloads in development so we don't exhaust
// PostgreSQL connections every time a module is re-evaluated.
const globalForDb = globalThis as typeof globalThis & {
  __knightPathPool?: Pool;
};

const pool =
  globalForDb.__knightPathPool ??
  new Pool({
    connectionString: databaseUrl,
    // Conservative limits keep the app friendly to low-resource hosts
    // (e.g. a Chromebook dev machine) and to Neon's connection budgets.
    max: Number(process.env.PG_POOL_MAX ?? 10),
    idleTimeoutMillis: Number(process.env.PG_IDLE_TIMEOUT_MS ?? 30_000),
    connectionTimeoutMillis: Number(process.env.PG_CONNECTION_TIMEOUT_MS ?? 10_000),
    // Let the event loop exit even if a connection is idle (avoids hanging
    // the process during `next start` / serverless teardown).
    allowExitOnIdle: true,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__knightPathPool = pool;
}

// A raw connection error on an idle client would otherwise become an
// unhandled 'error' event and crash the process. Log it without echoing
// connection details, then let the pool retry.
pool.on("error", (err) => {
  const code = (err as { code?: string }).code;
  console.error(
    `[db] PostgreSQL pool error (the pool will retry): ${code ?? err.message}`,
  );
});

export const db = drizzle(pool);
export { pool };

/**
 * Convenience probe used by the health endpoint. Resolves to true when the
 * database answers a trivial query, false when it is unreachable. Never
 * throws and never surfaces connection strings or SQL.
 */
export async function isDatabaseReachable(): Promise<boolean> {
  try {
    const client = await pool.connect();
    try {
      await client.query("select 1");
      return true;
    } finally {
      client.release();
    }
  } catch {
    return false;
  }
}
