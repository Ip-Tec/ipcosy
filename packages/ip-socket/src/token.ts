import { createHmac, timingSafeEqual } from "node:crypto";

// Short-lived tickets that prove who a WebSocket connection belongs to.
// The web app (which knows the signed-in user) signs them; the socket server checks them.
// Both sides read the same SOCKET_TOKEN_SECRET. Server-only: never import this in browser code.

const DEFAULT_TTL_SECONDS = 120;

function sign(body: string, secret: string) {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signSocketToken(userId: string, secret: string, ttlSeconds = DEFAULT_TTL_SECONDS, now = Date.now()): string {
  if (!secret || secret.length < 32) throw new Error("SOCKET_TOKEN_SECRET must be at least 32 characters");
  if (!userId) throw new Error("userId is required");
  const body = Buffer.from(JSON.stringify({ uid: userId, exp: Math.floor(now / 1000) + ttlSeconds }), "utf8").toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

/** Returns the user id inside a valid, unexpired ticket, or null for anything else. */
export function verifySocketToken(token: unknown, secret: string | undefined, now = Date.now()): string | null {
  if (!secret || secret.length < 32 || typeof token !== "string" || token.length > 1024) return null;
  const dot = token.indexOf(".");
  if (dot < 1 || dot !== token.lastIndexOf(".")) return null;
  const body = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1), "utf8");
  const expected = Buffer.from(sign(body, secret), "utf8");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof claims?.uid !== "string" || !claims.uid || typeof claims.exp !== "number") return null;
    if (claims.exp * 1000 <= now) return null;
    return claims.uid;
  } catch {
    return null;
  }
}
