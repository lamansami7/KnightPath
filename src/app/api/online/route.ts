import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { rateLimit, tooMany } from "@/lib/server/rate-limit";
import { apiErrorStatus, readJsonLimited } from "@/lib/server/validate";
import { createOnlineGame, listOnlineLobby } from "@/lib/server/online-game";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    const user = await requireUser();
    const result = await listOnlineLobby(db, user.id);
    return NextResponse.json(result.body, { headers: NO_STORE });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status, headers: NO_STORE });
    console.error("GET /api/online failed:", e);
    return NextResponse.json({ error: "Could not load online games." }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`online-create:${user.id}`, 30, 60_000);
    if (!limit.ok) return tooMany(limit.retryAfter);

    const body = await readJsonLimited(req, 4_096);
    const result = await createOnlineGame(db, user, body);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status, headers: NO_STORE });
    }
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status, headers: NO_STORE });
    console.error("POST /api/online failed:", e);
    return NextResponse.json({ error: "Could not create online game." }, { status: 500, headers: NO_STORE });
  }
}
