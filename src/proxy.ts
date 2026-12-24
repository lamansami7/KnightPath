import { NextResponse, type NextRequest } from "next/server";
import { sameOrigin } from "@/lib/server/validate";

/** Cross-site request forgery protection for every API write. */
export function proxy(req: NextRequest) {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const ok = sameOrigin(req.headers.get("origin"), [req.headers.get("x-forwarded-host"), req.headers.get("host")]);
    if (!ok) return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
