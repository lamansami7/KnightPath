import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { exerciseProgress, puzzleAttempts, trainingLogs } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { rateLimit, tooMany } from "@/lib/server/rate-limit";
import { apiErrorStatus, readJsonLimited } from "@/lib/server/validate";

export async function GET() {
  try {
    const user = await requireUser();
    const [progress, attempts, logs] = await Promise.all([
      db.select().from(exerciseProgress).where(eq(exerciseProgress.userId, user.id)).orderBy(desc(exerciseProgress.updatedAt)).limit(1000),
      db.select().from(puzzleAttempts).where(eq(puzzleAttempts.userId, user.id)).orderBy(desc(puzzleAttempts.createdAt)).limit(500),
      db.select().from(trainingLogs).where(eq(trainingLogs.userId, user.id)).orderBy(desc(trainingLogs.createdAt)).limit(1000),
    ]);
    return NextResponse.json({ progress, attempts, logs });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("GET /api/progress failed:", e);
    return NextResponse.json({ error: "Could not load progress." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`progress:${user.id}`, 180, 60_000);
    if (!limit.ok) return tooMany(limit.retryAfter);

    const body = (await readJsonLimited(req, 65_536)) as {
      kind?: unknown;
      itemId?: unknown;
      completed?: unknown;
      score?: unknown;
      bestResult?: unknown;
      theme?: unknown;
      rating?: unknown;
      logTraining?: unknown;
      minutes?: unknown;
    } | null;

    const kind = typeof body?.kind === "string" ? body.kind : "";
    const itemId = typeof body?.itemId === "string" ? body.itemId.trim() : "";
    const kinds = ["puzzle", "lesson", "endgame", "opening", "review"];
    if (!body || !kinds.includes(kind) || !itemId || itemId.length > 100) {
      return NextResponse.json({ error: "A valid kind and itemId are required." }, { status: 400 });
    }

    // Exercise progress, the puzzle attempt row, and the training log are
    // one user-visible result; write them atomically so a mid-request
    // failure cannot leave dashboard/statistics disagreeing with each other.
    await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(exerciseProgress)
        .where(and(eq(exerciseProgress.userId, user.id), eq(exerciseProgress.kind, kind), eq(exerciseProgress.itemId, itemId)))
        .limit(1);

      const prev = existing[0];
      const nextCompleted =
        kind === "review" ? Boolean(body.completed) : Boolean(body.completed) || Boolean(prev?.completed);
      const nextScore =
        typeof body.score === "number" && Number.isInteger(body.score)
          ? Math.max(0, Math.min(1000, body.score))
          : (prev?.score ?? null);
      const nextBest =
        typeof body.bestResult === "string" && body.bestResult.trim()
          ? body.bestResult.trim().slice(0, 100)
          : (prev?.bestResult ?? null);

      const values = {
        completed: nextCompleted,
        score: nextScore,
        bestResult: nextBest,
        attempts: (prev?.attempts ?? 0) + 1,
        updatedAt: new Date(),
      };

      if (prev) {
        await tx.update(exerciseProgress).set(values).where(and(eq(exerciseProgress.id, prev.id), eq(exerciseProgress.userId, user.id)));
      } else {
        await tx
          .insert(exerciseProgress)
          .values({ userId: user.id, kind, itemId, ...values })
          .onConflictDoUpdate({
            target: [exerciseProgress.userId, exerciseProgress.kind, exerciseProgress.itemId],
            set: values,
          });
      }

      if (kind === "puzzle") {
        const safeRating =
          typeof body.rating === "number" && Number.isFinite(body.rating) && body.rating >= 0 && body.rating <= 4000
            ? Math.round(body.rating)
            : null;
        await tx.insert(puzzleAttempts).values({
          userId: user.id,
          puzzleId: itemId,
          theme: typeof body.theme === "string" ? body.theme.trim().slice(0, 60) : null,
          rating: safeRating,
          solved: Boolean(body.completed),
        });
      }

      if (body.logTraining) {
        await tx.insert(trainingLogs).values({
          userId: user.id,
          activity: kind === "puzzle" ? "tactics" : kind,
          minutes: typeof body.minutes === "number" && Number.isInteger(body.minutes)
            ? Math.max(0, Math.min(120, body.minutes))
            : 1,
          details: { itemId, completed: Boolean(body.completed) },
        });
      }

    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status });
    console.error("POST /api/progress failed:", e);
    return NextResponse.json({ error: "Could not save progress." }, { status: 500 });
  }
}
