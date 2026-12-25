import { db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

/**
 * Liveness/readiness probe. Reports whether the application can reach its
 * database. On failure it returns a generic, non-sensitive code — never the
 * underlying SQL error, connection string, or any credential.
 */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true });
  } catch {
    return Response.json(
      { ok: false, error: "database_unavailable" },
      { status: 503 },
    );
  }
}
