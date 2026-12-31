import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Anonymous visitors get a random id from the server, kept in a signed, httpOnly cookie.
// The old way (the browser's FingerprintJS id) could be copied, and two identical phones
// can produce the same id, so it is only used once to move an old guest over.

export const GUEST_COOKIE = "ipcosy-guest";
export const LEGACY_FINGERPRINT_COOKIE = "ipcosy-fingerprint";
const PREFIX = "gid_";

export function newGuestKey(): string {
  return randomBytes(24).toString("base64url"); // 32 characters
}

/** What we store in User.fingerprint for a guest on the new scheme. */
export function guestFingerprint(key: string): string {
  return PREFIX + key;
}

/** True once a guest has moved to a server-issued id (or was made on the new scheme). */
export function isServerGuestFingerprint(value: string | null | undefined): boolean {
  return typeof value === "string" && value.startsWith(PREFIX);
}

function sign(key: string, secret: string) {
  return createHmac("sha256", secret).update("guest:" + key).digest("base64url");
}

export function signGuestKey(key: string, secret: string): string {
  if (!secret) throw new Error("A signing secret is required");
  return `${key}.${sign(key, secret)}`;
}

/** The guest key inside a valid cookie value, or null. */
export function readGuestKey(value: string | null | undefined, secret: string | undefined): string | null {
  if (!secret || typeof value !== "string" || value.length > 200) return null;
  const dot = value.indexOf(".");
  if (dot < 1 || dot !== value.lastIndexOf(".")) return null;
  const key = value.slice(0, dot);
  if (!/^[A-Za-z0-9_-]{32}$/.test(key)) return null;
  const given = Buffer.from(value.slice(dot + 1), "utf8");
  const expected = Buffer.from(sign(key, secret), "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected) ? key : null;
}

/** A legacy FingerprintJS id from the old cookie, if it looks like one. */
export function legacyFingerprint(value: string | null | undefined): string | null {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{8,128}$/.test(value) && !isServerGuestFingerprint(value) ? value : null;
}

/** Reads one cookie from a raw Cookie header. */
export function cookieFromHeader(header: string | null | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) {
      const raw = rest.join("=");
      try { return decodeURIComponent(raw); } catch { return raw; }
    }
  }
  return undefined;
}
