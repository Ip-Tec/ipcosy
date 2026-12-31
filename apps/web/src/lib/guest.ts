import { prisma } from "@ipcosy/db";
import { GUEST_COOKIE, cookieFromHeader, guestFingerprint, readGuestKey } from "./guest-token";

export function guestSecret(): string | undefined {
  return process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET || undefined;
}

/** The signed-in browser's guest key from its signed cookie, or null. */
export function guestKeyFrom(req: Request): string | null {
  return readGuestKey(cookieFromHeader(req.headers.get("cookie"), GUEST_COOKIE), guestSecret());
}

/** The guest user for this browser (never an account with an email), or null. */
export async function findGuest(req: Request) {
  const key = guestKeyFrom(req);
  if (!key) return null;
  const user = await prisma.user.findUnique({ where: { fingerprint: guestFingerprint(key) } });
  return user && !user.email ? user : null;
}

/** Finds or creates the guest user for this browser; null when it has no valid guest cookie. */
export async function findOrCreateGuest(req: Request) {
  const key = guestKeyFrom(req);
  if (!key) return null;
  const user = await prisma.user.upsert({
    where: { fingerprint: guestFingerprint(key) },
    update: { lastLogin: new Date() },
    create: {
      fingerprint: guestFingerprint(key),
      name: "Guest " + key.substring(0, 4),
      username: `guest_${key.substring(0, 8).toLowerCase().replace(/[^a-z0-9]/g, "x")}_${Math.random().toString(36).substring(2, 6)}`,
      isPremium: false,
    },
  });
  return user.email ? null : user;
}

export function guestCookieOptions(secure: boolean) {
  return { httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 365 };
}
