import { NextResponse } from "next/server";
import { db } from "@/db";
import { exerciseProgress, puzzleAttempts, trainingLogs } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { and, desc, eq } from "drizzle-orm";

export async function GET() {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [progress, attempts, logs] = await Promise.all([
    db.select().from(exerciseProgress).where(eq(exerciseProgress.userId, user.id)).orderBy(desc(exerciseProgress.updatedAt)).limit(1000),
    db.select().from(puzzleAttempts).where(eq(puzzleAttempts.userId, user.id)).orderBy(desc(puzzleAttempts.createdAt)).limit(500),
    db.select().from(trainingLogs).where(eq(trainingLogs.userId, user.id)).orderBy(desc(trainingLogs.createdAt)).limit(1000),
  ]);
  return NextResponse.json({ progress, attempts, logs });
}

export async function POST(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  const kinds = ["puzzle", "lesson", "endgame", "opening", "review"];
  if (!kinds.includes(body?.kind) || typeof body?.itemId !== "string" || !body.itemId || body.itemId.length > 100) {
    return NextResponse.json({ error: "A valid kind and itemId are required." }, { status: 400 });
  }
  const existing = await db
    .select()
    .from(exerciseProgress)
    .where(and(eq(exerciseProgress.userId, user.id), eq(exerciseProgress.kind, body.kind), eq(exerciseProgress.itemId, body.itemId)))
    .limit(1);
  const values = {
    // Mistake drills follow the latest result (spaced repetition); courses stay completed.
    completed: body.kind === "review" ? Boolean(body.completed) : Boolean(body.completed) || Boolean(existing[0]?.completed),
    score: Number.isInteger(body.score) ? Math.max(0, Math.min(1000, body.score)) : null,
    bestResult: typeof body.bestResult === "string" ? body.bestResult : null,
    attempts: ((existing[0]?.attempts ?? 0) + 1),
    updatedAt: new Date(),
  };
  if (existing[0]) {
    await db.update(exerciseProgress).set(values).where(eq(exerciseProgress.id, existing[0].id));
  } else {
    await db.insert(exerciseProgress).values({
      userId: user.id,
      kind: body.kind,
      itemId: body.itemId,
      ...values,
    });
  }
  if (body.kind === "puzzle") {
    await db.insert(puzzleAttempts).values({
      userId: user.id,
      puzzleId: String(body.itemId),
      theme: typeof body.theme === "string" ? body.theme : null,
      rating: typeof body.rating === "number" ? body.rating : null,
      solved: Boolean(body.completed),
    });
  }
  if (body.logTraining) {
    await db.insert(trainingLogs).values({
      userId: user.id,
      activity: body.kind === "puzzle" ? "tactics" : body.kind,
      minutes: Number.isInteger(body.minutes) ? Math.max(0, Math.min(120, body.minutes)) : 1,
      details: { itemId: body.itemId, completed: Boolean(body.completed) },
    });
  }
  return NextResponse.json({ ok: true });
}
