import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { games } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { replayPgn } from "@/lib/chess/pgn";
import { validateReviewPayload } from "@/lib/chess/game-state";
import { apiErrorStatus, isUuid, readJsonLimited } from "@/lib/server/validate";

type Params = { params: Promise<{ id: string }> };

function validAccuracy(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100 ? v : null;
}

export async function GET(_req: Request, { params }: Params) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "Game not found." }, { status: 404 });
    const [game] = await db.select().from(games).where(and(eq(games.id, id), eq(games.userId, user.id)));
    if (!game) return NextResponse.json({ error: "Game not found." }, { status: 404 });
    return NextResponse.json({ game });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("GET /api/games/[id] failed:", e);
    return NextResponse.json({ error: "Could not load game." }, { status: 500 });
  }
}

export async function PATCH(req: Request, { params }: Params) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "Game not found." }, { status: 404 });

    const [existing] = await db
      .select({ id: games.id, pgn: games.pgn })
      .from(games)
      .where(and(eq(games.id, id), eq(games.userId, user.id)));
    if (!existing) return NextResponse.json({ error: "Game not found." }, { status: 404 });

    const body = (await readJsonLimited(req, 1_000_000)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const update: Partial<typeof games.$inferInsert> = {};

    if (body.analysis !== undefined) {
      const replay = replayPgn(existing.pgn);
      const expectedPlies = replay && replay.moves.length > 0 ? replay.moves.length : undefined;
      if (!validateReviewPayload(body.analysis, expectedPlies)) {
        return NextResponse.json({ error: "Invalid review payload." }, { status: 400 });
      }
      update.analysis = body.analysis;
      update.analyzed = true;
    }

    if (body.accuracyWhite !== undefined) {
      const acc = validAccuracy(body.accuracyWhite);
      if (acc === null) return NextResponse.json({ error: "Invalid White accuracy." }, { status: 400 });
      update.accuracyWhite = acc;
    }

    if (body.accuracyBlack !== undefined) {
      const acc = validAccuracy(body.accuracyBlack);
      if (acc === null) return NextResponse.json({ error: "Invalid Black accuracy." }, { status: 400 });
      update.accuracyBlack = acc;
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ ok: true });
    }

    const updated = await db
      .update(games)
      .set({ ...update, updatedAt: new Date() })
      .where(and(eq(games.id, id), eq(games.userId, user.id)))
      .returning({ id: games.id });

    if (updated.length === 0) return NextResponse.json({ error: "Game not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("PATCH /api/games/[id] failed:", e);
    return NextResponse.json({ error: "Could not update game." }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: "Game not found." }, { status: 404 });
    const deleted = await db
      .delete(games)
      .where(and(eq(games.id, id), eq(games.userId, user.id)))
      .returning({ id: games.id });
    if (deleted.length === 0) return NextResponse.json({ error: "Game not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("DELETE /api/games/[id] failed:", e);
    return NextResponse.json({ error: "Could not delete game." }, { status: 500 });
  }
}
