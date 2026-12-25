import { isUuid } from "@/lib/server/validate";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { games } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { and, eq, inArray } from "drizzle-orm";

export async function GET(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const ids = (new URL(req.url).searchParams.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isUuid)
    .slice(0, 200);
  if (new URL(req.url).searchParams.has("ids") && !ids.length) return NextResponse.json({ error: "No valid games selected." }, { status: 400 });
  const rows = await db
    .select()
    .from(games)
    .where(ids.length ? and(eq(games.userId, user.id), inArray(games.id, ids)) : eq(games.userId, user.id));
  const pgn = rows.map((g) => g.pgn.trim()).join("\n\n");
  return new NextResponse(pgn, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="knightpath-games.pgn"`,
    },
  });
}
