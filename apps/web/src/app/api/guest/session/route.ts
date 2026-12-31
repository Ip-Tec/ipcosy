import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";
import { guestCookieOptions, guestKeyFrom, guestSecret } from "@/lib/guest";
import { GUEST_COOKIE, LEGACY_FINGERPRINT_COOKIE, guestFingerprint, legacyFingerprint, newGuestKey, signGuestKey } from "@/lib/guest-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Gives an anonymous visitor a random, server-issued guest id in a signed httpOnly cookie.
// A guest from the old fingerprint-only scheme is moved over once, the first time its
// browser comes back; after that the fingerprint no longer opens that guest's chats.
export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const headers = { "Cache-Control": "no-store" };
  const session = await getServerSession(authOptions);
  if (session?.user?.id) return NextResponse.json({ ok: true, signedIn: true }, { headers });

  const secret = guestSecret();
  if (!secret) return NextResponse.json({ error: "Anonymous sessions are not configured" }, { status: 503, headers });
  if (guestKeyFrom(req)) return NextResponse.json({ ok: true }, { headers });

  const key = newGuestKey();
  let moved = false;
  const fingerprint = legacyFingerprint(req.cookies.get(LEGACY_FINGERPRINT_COOKIE)?.value);
  if (fingerprint) {
    const old = await prisma.user.findUnique({ where: { fingerprint }, select: { id: true, email: true, isBanned: true } });
    if (old && !old.email && !old.isBanned) {
      // Only moves if nobody else moved it first.
      const result = await prisma.user.updateMany({ where: { id: old.id, fingerprint }, data: { fingerprint: guestFingerprint(key) } });
      moved = result.count === 1;
    }
  }

  const response = NextResponse.json({ ok: true, moved }, { headers });
  response.cookies.set(GUEST_COOKIE, signGuestKey(key, secret), guestCookieOptions(req.nextUrl.protocol === "https:"));
  return response;
}
