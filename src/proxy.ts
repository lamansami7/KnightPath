import { NextResponse, type NextRequest } from "next/server";
import { sameOrigin } from "@/lib/server/validate";

/**
 * Cross-site request forgery protection for every API write.
 *
 * Browsers always send `Origin` on state-changing fetch/XHR/form requests,
 * so a request with no Origin and no Fetch Metadata proving a same-origin
 * context is rejected rather than trusted. Safe methods (GET/HEAD/OPTIONS)
 * are exempt and must stay side-effect free (other than lazy, idempotent
 * bookkeeping such as settling an expired online game clock).
 */
export function proxy(req: NextRequest) {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.headers.get("origin");
    const ok =
      sameOrigin(origin, [req.headers.get("x-forwarded-host"), req.headers.get("host")]) ||
      (!origin && req.headers.get("sec-fetch-site") === "same-origin");
    if (!ok) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
