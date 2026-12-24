import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  // Do not throw here: route modules are imported during `next build`, and a
  // missing database must not make the build (or the public pages) fail.
  // Queries will fail at runtime instead, /api/health reports unhealthy, and
  // the warning below says exactly what to set.
  console.warn("DATABASE_URL is not set — database-backed routes will fail until it is configured (see .env.example).");
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl ?? "postgresql://postgres:postgres@127.0.0.1:5432/knightpath_missing_database_url",
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 30000,
    max: 10,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
}

export const db = drizzle(pool);
