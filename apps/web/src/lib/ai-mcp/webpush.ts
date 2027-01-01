import { createECDH, createHmac, createCipheriv, createPrivateKey, randomBytes, sign, type KeyObject } from "node:crypto";

// Standard Web Push with no outside service or library:
// - payload encryption: RFC 8291 (aes128gcm, RFC 8188)
// - sender identification: RFC 8292 (VAPID, ES256 JWT)
// Works with Chrome/Android (FCM), Firefox (Mozilla), Edge (WNS) and Safari/iOS
// (Apple, home-screen web apps on iOS 16.4+). Costs nothing.

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string; // browser public key, base64url (65 bytes uncompressed)
  auth: string; // browser auth secret, base64url (16 bytes)
}

export interface VapidKeys {
  publicKey: string; // base64url, 65-byte uncompressed P-256 point
  privateKey: string; // base64url, 32-byte P-256 private key
  subject: string; // "mailto:..." or an https URL the push service can contact
}

const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString("base64url");
const fromB64u = (s: string) => Buffer.from(s, "base64url");
const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

/** Makes a fresh VAPID key pair (run once; keep the private key secret). */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

function vapidKeyObject(publicKey: string, privateKey: string): KeyObject {
  const pub = fromB64u(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID public key must be a 65-byte uncompressed P-256 key");
  const d = fromB64u(privateKey);
  if (d.length !== 32) throw new Error("VAPID private key must be 32 bytes");
  return createPrivateKey({ key: { kty: "EC", crv: "P-256", d: b64u(d), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: "jwk" });
}

/** The Authorization header value for one push service origin (RFC 8292). */
export function vapidAuthorization(endpoint: string, vapid: VapidKeys, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const aud = new URL(endpoint).origin;
  const header = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(Buffer.from(JSON.stringify({ aud, exp: nowSeconds + 12 * 3600, sub: vapid.subject })));
  const unsigned = `${header}.${claims}`;
  const sig = sign("sha256", Buffer.from(unsigned), { key: vapidKeyObject(vapid.publicKey, vapid.privateKey), dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsigned}.${b64u(sig)}, k=${vapid.publicKey}`;
}

/**
 * Encrypts one push message body (RFC 8291). `salt` and `senderPrivateKey` are only
 * passed in tests (to check against the RFC's example); normally they are random.
 */
export function encryptPayload(
  plaintext: Buffer,
  keys: { p256dh: string; auth: string },
  opts: { salt?: Buffer; senderPrivateKey?: Buffer; recordSize?: number } = {},
): Buffer {
  const uaPublic = fromB64u(keys.p256dh);
  const authSecret = fromB64u(keys.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error("Bad subscription key");
  if (authSecret.length < 16) throw new Error("Bad subscription auth secret");
  const rs = opts.recordSize ?? 4096;
  if (plaintext.length + 1 + 16 > rs) throw new Error("Push payload too large");

  const ecdh = createECDH("prime256v1");
  if (opts.senderPrivateKey) ecdh.setPrivateKey(opts.senderPrivateKey);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(uaPublic);
  const salt = opts.salt ?? randomBytes(16);

  const prkKey = hmac(authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01", "latin1")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01", "latin1")).subarray(0, 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(rs, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

export type PushResult = { ok: true; status: number } | { ok: false; status: number; gone: boolean };

/** Only push services' own https hosts are contacted, never an address a client made up. */
const PUSH_HOSTS = [
  /(^|\.)fcm\.googleapis\.com$/,
  /(^|\.)android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /(^|\.)notify\.windows\.com$/,
  /(^|\.)push\.apple\.com$/,
];

export function isKnownPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

/** Sends one push. 404/410 mean the browser unsubscribed: the caller should delete the subscription. */
export async function sendWebPush(
  sub: PushSubscriptionKeys,
  payload: Record<string, unknown>,
  vapid: VapidKeys,
  opts: { ttlSeconds?: number; urgency?: "very-low" | "low" | "normal" | "high"; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<PushResult> {
  if (!isKnownPushEndpoint(sub.endpoint)) return { ok: false, status: 0, gone: true };
  const body = encryptPayload(Buffer.from(JSON.stringify(payload), "utf8"), sub);
  const doFetch = opts.fetchImpl ?? fetch;
  const res = await doFetch(sub.endpoint, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
    headers: {
      Authorization: vapidAuthorization(sub.endpoint, vapid),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(opts.ttlSeconds ?? 24 * 3600),
      Urgency: opts.urgency ?? "normal",
    },
    body: new Uint8Array(body),
  });
  if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status };
  return { ok: false, status: res.status, gone: res.status === 404 || res.status === 410 };
}

/** VAPID keys from env vars, or null when push isn't set up yet. */
export function vapidFromEnv(env: Record<string, string | undefined> = process.env): VapidKeys | null {
  const publicKey = env.WEB_PUSH_PUBLIC_KEY?.trim();
  const privateKey = env.WEB_PUSH_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: env.WEB_PUSH_SUBJECT?.trim() || "https://ipcosy.vercel.app" };
}
