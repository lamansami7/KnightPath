import { validateFen } from "chess.js";
import { isUuid } from "@/lib/server/validate";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { savedPositions } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { and, desc, eq } from "drizzle-orm";

export async function GET() {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const rows = await db.select().from(savedPositions).where(eq(savedPositions.userId, user.id)).orderBy(desc(savedPositions.createdAt));
  return NextResponse.json({ positions: rows });
}

export async function POST(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  if (!body?.fen || typeof body.fen !== "string" || !validateFen(body.fen).ok) {
    return NextResponse.json({ error: "A valid FEN position is required." }, { status: 400 });
  }
  const [row] = await db
    .insert(savedPositions)
    .values({
      userId: user.id,
      name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 80) : "Saved position",
      fen: body.fen.slice(0, 200),
      note: typeof body.note === "string" ? body.note.slice(0, 500) : null,
    })
    .returning();
  return NextResponse.json({ position: row });
}

export async function DELETE(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!isUuid(id)) return NextResponse.json({ error: "id required." }, { status: 400 });
  await db.delete(savedPositions).where(and(eq(savedPositions.id, id), eq(savedPositions.userId, user.id)));
  return NextResponse.json({ ok: true });
}
