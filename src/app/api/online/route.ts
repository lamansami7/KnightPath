import { publicGame } from "@/lib/server/online";
import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { db } from "@/db";
import { onlineGames } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { rateLimit, tooMany } from "@/lib/server/rate-limit";
import { desc, eq, or } from "drizzle-orm";

function makeCode(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}

export async function GET() {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const waiting = await db.select().from(onlineGames).where(eq(onlineGames.status, "waiting")).orderBy(desc(onlineGames.createdAt)).limit(20);
  const mine = await db
    .select()
    .from(onlineGames)
    .where(or(eq(onlineGames.whiteUserId, user.id), eq(onlineGames.blackUserId, user.id)))
    .orderBy(desc(onlineGames.updatedAt))
    .limit(10);
  return NextResponse.json({
    open: waiting.filter((g) => g.whiteUserId !== user.id && Date.now() - g.createdAt.getTime() < 30 * 60000).map((g) => publicGame(g, user.id)),
    mine: mine.map((g) => publicGame(g, user.id)),
  });
}

export async function POST(req: Request) {
  let user;
  try {
    user = await requireUser();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const limit = rateLimit(`online-create:${user.id}`, 30, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const body = await req.json().catch(() => ({}));
  const timeControl = typeof body.timeControl === "string" && /^\d{1,3}\+\d{1,2}$/.test(body.timeControl) ? body.timeControl : "10+0";
  const [base] = timeControl.split("+").map((x: string) => Number(x) || 0);
  const totalMs = base * 60000;
  const code = makeCode();
  const [game] = await db
    .insert(onlineGames)
    .values({
      code,
      whiteUserId: user.id,
      whiteName: user.name,
      timeControl,
      whiteTimeMs: totalMs,
      blackTimeMs: totalMs,
    })
    .returning();
  return NextResponse.json({ game: publicGame(game, user.id) });
}
