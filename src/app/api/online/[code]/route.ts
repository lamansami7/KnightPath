import { NextResponse } from "next/server";
import { db } from "@/db";
import { requireUser } from "@/lib/auth";
import { rateLimit, tooMany } from "@/lib/server/rate-limit";
import { apiErrorStatus, readJsonLimited } from "@/lib/server/validate";
import { getOnlineGame, handleOnlineAction } from "@/lib/server/online-game";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const user = await requireUser();
    const { code } = await params;
    const result = await getOnlineGame(db, user.id, code);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status, headers: NO_STORE });
    }
    return NextResponse.json(result.body, { headers: NO_STORE });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status, headers: NO_STORE });
    console.error("GET /api/online/[code] failed:", e);
    return NextResponse.json({ error: "Could not load game." }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const user = await requireUser();
    const limit = rateLimit(`online-action:${user.id}`, 180, 60_000);
    if (!limit.ok) return tooMany(limit.retryAfter);

    const { code } = await params;
    const body = await readJsonLimited(req, 4_096);
    const result = await handleOnlineAction(db, user, code, body);
    if (!result.ok) {
      const payload =
        result.game !== undefined
          ? { error: result.error, game: result.game, you: result.you ?? null, now: result.now ?? Date.now() }
          : { error: result.error };
      return NextResponse.json(payload, { status: result.status, headers: NO_STORE });
    }
    return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  } catch (e) {
    const status = apiErrorStatus(e);
    if (status) return NextResponse.json({ error: "Unauthorized" }, { status, headers: NO_STORE });
    console.error("POST /api/online/[code] failed:", e);
    return NextResponse.json({ error: "Could not process game action." }, { status: 500, headers: NO_STORE });
  }
}
