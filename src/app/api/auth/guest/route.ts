import { NextResponse } from "next/server";
import { ensureGuestSession, toSafeUser } from "@/lib/auth";

export async function GET() {
  const user = await ensureGuestSession();
  return NextResponse.json({ user: toSafeUser(user) });
}
