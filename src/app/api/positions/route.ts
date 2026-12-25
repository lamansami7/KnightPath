import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { savedPositions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { validateLegalFen } from "@/lib/chess/rules";
import { rateLimit, tooMany } from "@/lib/server/rate-limit";
import { apiErrorStatus, isUuid, readJsonLimited } from "@/lib/server/validate";

export async function GET() {
  try {
    const user = await requireUser();
    const rows = await db
      .select()
      .from(savedPositions)
      .where(eq(savedPositions.userId, user.id))
      .orderBy(desc(savedPositions.createdAt))
      .limit(1000);
    return NextResponse.json({ positions: rows });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("GET /api/positions failed:", e);
    return NextResponse.json({ error: "Could not load saved positions." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`positions:${user.id}`, 60, 60_000);
    if (!limit.ok) return tooMany(limit.retryAfter);
    const body = (await readJsonLimited(req, 4_096)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    // Validate exact trimmed FEN BEFORE saving (prevents storing truncated/invalid FENs)
    const rawFen = typeof body.fen === "string" ? body.fen.trim() : "";
    const check = validateLegalFen(rawFen);
    if (!check.ok) {
      return NextResponse.json({ error: `A valid FEN position is required (${check.error})` }, { status: 400 });
    }

    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : "Saved position";
    const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;

    const [row] = await db
      .insert(savedPositions)
      .values({ userId: user.id, name, fen: rawFen, note })
      .returning();
    return NextResponse.json({ position: row });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("POST /api/positions failed:", e);
    return NextResponse.json({ error: "Could not save position." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const user = await requireUser();
    const id = new URL(req.url).searchParams.get("id");
    if (!isUuid(id)) return NextResponse.json({ error: "id required." }, { status: 400 });
    const deleted = await db
      .delete(savedPositions)
      .where(and(eq(savedPositions.id, id), eq(savedPositions.userId, user.id)))
      .returning({ id: savedPositions.id });
    if (deleted.length === 0) return NextResponse.json({ error: "Position not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("DELETE /api/positions failed:", e);
    return NextResponse.json({ error: "Could not delete position." }, { status: 500 });
  }
}
