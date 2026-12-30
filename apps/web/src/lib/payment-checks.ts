import { createHmac, timingSafeEqual } from "node:crypto";

// Pure checks shared by the payment routes (no database access, easy to test).

/** True only when a secret is set and the HMAC-SHA512 hex signature matches, compared in constant time. */
export function validHmacSha512(body: string, signature: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !signature || !/^[a-f0-9]{128}$/i.test(signature)) return false;
  const expected = Buffer.from(createHmac("sha512", secret).update(body).digest("hex"), "utf8");
  const given = Buffer.from(signature.toLowerCase(), "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** True when a payment in kobo covers the expected price, in naira. */
export function paidEnough(amountKobo: unknown, currency: unknown, expectedKobo: number): boolean {
  const amount = typeof amountKobo === "string" ? Number(amountKobo) : amountKobo;
  if (typeof amount !== "number" || !Number.isFinite(amount)) return false;
  if (currency !== undefined && currency !== null && String(currency).toUpperCase() !== "NGN") return false;
  return expectedKobo > 0 && amount >= expectedKobo;
}

/** Keeps a payment provider's return address on our own site. */
export function sameOriginUrl(value: unknown, origin: string, fallbackPath: string): string {
  const fallback = new URL(fallbackPath, origin).href;
  if (typeof value !== "string") return fallback;
  try {
    const url = new URL(value, origin);
    return url.origin === new URL(origin).origin ? url.href : fallback;
  } catch {
    return fallback;
  }
}

/** Reads the user id from Paystack-style metadata (object, JSON string or custom_fields). */
export function metadataUserId(raw: unknown): string | undefined {
  let meta: any = raw;
  if (typeof raw === "string") {
    try { meta = JSON.parse(raw); } catch { return undefined; }
  }
  if (!meta || typeof meta !== "object") return undefined;
  const id = meta.userId || meta.custom_fields?.find?.((f: any) => f?.variable_name === "userId")?.value;
  return typeof id === "string" && id ? id : undefined;
}
