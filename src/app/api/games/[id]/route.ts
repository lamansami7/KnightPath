import { isUuid } from "@/lib/server/validate";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { games } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { and, eq } from "drizzle-orm";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  const rows = await db.select().from(games).where(and(eq(games.id, id), eq(games.userId, user.id))).limit(1);
  if (!rows[0]) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  return NextResponse.json({ game: rows[0] });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  const body = await req.json().catch(() => null);
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (body?.analysis !== undefined) {
    const a = body.analysis;
    if (a?.version !== 2 || !Array.isArray(a.moves) || a.moves.length > 1000 || JSON.stringify(a).length > 2_000_000) {
      return NextResponse.json({ error: "Invalid analysis data." }, { status: 400 });
    }
    updates.analysis = body.analysis;
    updates.analyzed = true;
    if (Number.isInteger(body.accuracyWhite)) updates.accuracyWhite = body.accuracyWhite;
    if (Number.isInteger(body.accuracyBlack)) updates.accuracyBlack = body.accuracyBlack;
  }
  const rows = await db
    .update(games)
    .set(updates as never)
    .where(and(eq(games.id, id), eq(games.userId, user.id)))
    .returning();
  if (!rows[0]) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  return NextResponse.json({ game: rows[0] });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Game not found." }, { status: 404 });
  await db.delete(games).where(and(eq(games.id, id), eq(games.userId, user.id)));
  return NextResponse.json({ ok: true });
}
