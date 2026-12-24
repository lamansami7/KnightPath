import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { chessCom, errorResponse, fetchArchives, monthOf, playerUrl } from "@/lib/server/chesscom";
import { clientKey, rateLimit, tooMany } from "@/lib/server/rate-limit";
import { isUsername } from "@/lib/server/validate";

/** Validate a username and list the months that have games. */
export async function GET(req: Request) {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "No session. Reload the page." }, { status: 401 });
  const limit = rateLimit(`chesscom:${clientKey(req)}`, 60, 60_000);
  if (!limit.ok) return tooMany(limit.retryAfter);
  const username = new URL(req.url).searchParams.get("username")?.trim() ?? "";
  if (!isUsername(username)) return NextResponse.json({ error: "Usernames are 2–30 letters, numbers, - or _." }, { status: 400 });
  try {
    const profile = await chessCom<{ url: string; avatar?: string; joined?: number; name?: string }>(playerUrl(username));
    const archives = await fetchArchives(username);
    return NextResponse.json({
      username: profile.url.split("/").pop(),
      avatar: profile.avatar ?? null,
      name: profile.name ?? null,
      joined: profile.joined ?? null,
      months: archives.map(monthOf).reverse(),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
