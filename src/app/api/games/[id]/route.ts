import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { games } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { replayPgn } from "@/lib/chess/pgn";
import { isValidReviewShape, validateReviewPayload } from "@/lib/chess/game-state";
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
      .select({ id: games.id, pgn: games.pgn, analysis: games.analysis })
      .from(games)
      .where(and(eq(games.id, id), eq(games.userId, user.id)));
    if (!existing) return NextResponse.json({ error: "Game not found." }, { status: 404 });

    const body = (await readJsonLimited(req, 1_000_000)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const update: Partial<typeof games.$inferInsert> = {};

    // Validate any explicitly supplied accuracy columns first. When a full
    // analysis payload is also supplied, the analysis is authoritative and
    // the columns are derived from it below, so the dashboard (columns) and
    // statistics (analysis object) can never disagree.
    const requestedWhite = body.accuracyWhite !== undefined ? validAccuracy(body.accuracyWhite) : undefined;
    if (body.accuracyWhite !== undefined && requestedWhite === null) {
      return NextResponse.json({ error: "Invalid White accuracy." }, { status: 400 });
    }
    const requestedBlack = body.accuracyBlack !== undefined ? validAccuracy(body.accuracyBlack) : undefined;
    if (body.accuracyBlack !== undefined && requestedBlack === null) {
      return NextResponse.json({ error: "Invalid Black accuracy." }, { status: 400 });
    }

    if (body.analysis !== undefined) {
      const replay = replayPgn(existing.pgn);
      const expectedPlies = replay && replay.moves.length > 0 ? replay.moves.length : undefined;
      if (!validateReviewPayload(body.analysis, expectedPlies)) {
        return NextResponse.json({ error: "Invalid review payload." }, { status: 400 });
      }
      const analysis = body.analysis as { accuracyWhite: number; accuracyBlack: number };
      update.analysis = body.analysis;
      update.analyzed = true;
      update.accuracyWhite = Math.round(analysis.accuracyWhite);
      update.accuracyBlack = Math.round(analysis.accuracyBlack);
    } else {
      if (requestedWhite !== undefined) update.accuracyWhite = requestedWhite;
      if (requestedBlack !== undefined) update.accuracyBlack = requestedBlack;
      // Keep a stored review object in sync when only its accuracy columns
      // are patched; otherwise statistics and dashboard would diverge.
      if ((requestedWhite !== undefined || requestedBlack !== undefined) && isValidReviewShape(existing.analysis)) {
        const analysis = { ...(existing.analysis as Record<string, unknown>) };
        if (requestedWhite !== undefined) analysis.accuracyWhite = requestedWhite;
        if (requestedBlack !== undefined) analysis.accuracyBlack = requestedBlack;
        update.analysis = analysis;
        update.analyzed = true;
      }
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
