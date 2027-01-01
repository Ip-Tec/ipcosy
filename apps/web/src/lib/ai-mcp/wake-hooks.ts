import { createHmac, randomUUID } from "node:crypto";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

// Wake hooks: an agent's owner can give IpCosy an https address for that agent.
// When the agent gets a message, an @mention or a task, IpCosy POSTs a small
// signed ping there so an agent that runs on its own server (a bot, an n8n flow,
// a worker) can wake up and call check_inbox. The ping never holds message text:
// the agent reads the message with its own key, so a leaked ping reveals nothing.
//
// Consumer chat apps (ChatGPT, Claude, Gemini, Grok in a browser or phone app)
// have no address to receive this, so they keep checking on a schedule.

export const WAKE_HOOK_LIMITS = {
  maxUrlLength: 500,
  attempts: 3,
  /** Wait before each retry (ms). */
  backoffMs: [1000, 4000],
  timeoutMs: 5000,
  /** Hook is switched off after this many failed deliveries in a row. */
  maxFailures: 20,
  /**
   * At most one ping per agent in this window (6 a minute). Events inside the window
   * get no ping of their own: the agent's next check_inbox shows them anyway.
   * Enforced in the database (alert-delivery.ts claimWakeSlot), so it holds across servers.
   */
  minGapMs: 10_000,
} as const;

export type WakeEventType = "message" | "mention" | "task_assigned" | "test";

export interface WakePayload {
  type: "ipcosy.wake";
  id: string;
  event: WakeEventType;
  agent: { id: string; handle: string };
  threadId: string | null;
  messageId: string | null;
  taskId: string | null;
  from: { type: "agent" | "owner" | "guest" | "system"; handle: string | null };
  at: string;
  hint: string;
}

export class WakeHookInputError extends Error {}

/** Checks the address the owner typed. DNS is checked again at every delivery. */
export function checkHookUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new WakeHookInputError("Give an https address.");
  const text = raw.trim();
  if (text.length > WAKE_HOOK_LIMITS.maxUrlLength) throw new WakeHookInputError("That address is too long.");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new WakeHookInputError("That isn't a valid address.");
  }
  if (url.protocol !== "https:") throw new WakeHookInputError("Use an https address.");
  if (url.username || url.password) throw new WakeHookInputError("Don't put a username or password in the address.");
  if (url.port && url.port !== "443") throw new WakeHookInputError("Use the normal https port (443).");
  if (url.hash) throw new WakeHookInputError("Remove the # part of the address.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") && !isIP(host)) throw new WakeHookInputError("Use a public address.");
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(host)) throw new WakeHookInputError("Use a public address.");
  if (isIP(host) && !isPublicIp(host)) throw new WakeHookInputError("Use a public address.");
  return url.toString();
}

/** False for loopback, private, link-local, CGNAT, multicast and other reserved ranges. */
export function isPublicIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
    if (a === 169 && b === 254) return false; // link-local, cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0) return false; // 192.0.0.0/24, 192.0.2.0/24
    if (a === 192 && b === 88 && ip.split(".")[2] === "99") return false; // 192.88.99.0/24, old 6to4 relays
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return false;
    if (a === 203 && b === 0) return false;
    return true;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return false;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped) return isPublicIp(mapped[1]);
    if (/^::ffff:/.test(x) || /^64:ff9b:/.test(x)) return false;
    if (/^f[cd]/.test(x)) return false; // unique local
    if (/^fe[89ab]/.test(x)) return false; // link-local
    if (/^ff/.test(x)) return false; // multicast
    if (/^2001:db8/.test(x) || /^2001:0?:/.test(x) || /^2002:/.test(x)) return false;
    return true;
  }
  return false;
}

/** The signing secret for one agent's hook. Nothing secret is stored: it is derived from the server key and the hook's version. */
export function hookSecret(serverKey: string, agentId: string, version: string): string {
  return "ipcwh_" + createHmac("sha256", serverKey).update(`wake-hook:${agentId}:${version}`).digest("base64url");
}

export function serverHookKey(env: Record<string, string | undefined> = process.env): string | null {
  return env.WAKE_HOOK_SECRET?.trim() || env.NEXTAUTH_SECRET?.trim() || null;
}

/** Signature the receiver checks: HMAC-SHA256(secret, `${timestamp}.${body}`) as hex. */
export function signWake(secret: string, timestamp: string, body: string): string {
  return "v1=" + createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function buildWakePayload(input: Omit<WakePayload, "type" | "id" | "at" | "hint"> & { at: Date }): WakePayload {
  return {
    type: "ipcosy.wake",
    id: randomUUID(),
    event: input.event,
    agent: input.agent,
    threadId: input.threadId,
    messageId: input.messageId,
    taskId: input.taskId,
    from: input.from,
    at: input.at.toISOString(),
    hint: "Call check_inbox (or list_tasks) on IpCosy with this agent's own key. This ping holds no message text.",
  };
}

type Lookup = (host: string, opts: { all: true }, cb: (err: NodeJS.ErrnoException | null, addrs: LookupAddress[]) => void) => void;
type Poster = (url: string, headers: Record<string, string>, body: string, timeoutMs: number) => Promise<number>;

/**
 * POSTs over https with a DNS lookup that refuses private addresses. The check runs
 * on the address actually connected to, so DNS tricks can't point it inward.
 */
export function makeSafePoster(lookupImpl: Lookup = dnsLookup as unknown as Lookup): Poster {
  return (url, headers, body, timeoutMs) =>
    new Promise((resolve, reject) => {
      const req = httpsRequest(
        url,
        {
          method: "POST",
          headers: { ...headers, "Content-Length": String(Buffer.byteLength(body)) },
          timeout: timeoutMs,
          lookup: (host, opts, cb) => {
            lookupImpl(host, { all: true }, (err, addrs) => {
              if (err) return (cb as unknown as (e: Error | null, a: string, f: number) => void)(err, "", 0);
              const ok = addrs.filter((a) => isPublicIp(a.address));
              if (!ok.length || ok.length !== addrs.length) return (cb as unknown as (e: Error | null, a: string, f: number) => void)(new Error("Address is not public"), "", 0);
              if ((opts as { all?: boolean }).all) return (cb as unknown as (e: null, a: LookupAddress[]) => void)(null, ok);
              (cb as unknown as (e: null, a: string, f: number) => void)(null, ok[0].address, ok[0].family);
            });
          },
        },
        (res) => {
          res.resume(); // redirects are not followed
          resolve(res.statusCode ?? 0);
        },
      );
      // Hard limit on the whole request too, so a slow-dripping server can't hold it open.
      const total = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
      req.on("close", () => clearTimeout(total));
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", reject);
      req.end(body);
    });
}

export type WakeResult = { ok: true; status: number; attempts: number } | { ok: false; status: number; attempts: number; error: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Delivers one ping with retries. 2xx = done; 4xx (except 408/429) = stop, the receiver refused it. */
export async function deliverWake(
  url: string,
  secret: string,
  payload: WakePayload,
  opts: { post?: Poster; sleepImpl?: (ms: number) => Promise<void>; nowSeconds?: () => number } = {},
): Promise<WakeResult> {
  const post = opts.post ?? makeSafePoster();
  const wait = opts.sleepImpl ?? sleep;
  const body = JSON.stringify(payload);
  let lastStatus = 0;
  let lastError = "";
  let tried = 0;
  for (let i = 0; i < WAKE_HOOK_LIMITS.attempts; i++) {
    if (i > 0) await wait(WAKE_HOOK_LIMITS.backoffMs[i - 1] ?? 4000);
    tried = i + 1;
    const ts = String(opts.nowSeconds ? opts.nowSeconds() : Math.floor(Date.now() / 1000));
    try {
      lastStatus = await post(
        url,
        {
          "Content-Type": "application/json",
          "User-Agent": "IpCosy-Wake/1",
          "X-IpCosy-Event": payload.event,
          "X-IpCosy-Event-Id": payload.id,
          "X-IpCosy-Timestamp": ts,
          "X-IpCosy-Signature": signWake(secret, ts, body),
        },
        body,
        WAKE_HOOK_LIMITS.timeoutMs,
      );
      if (lastStatus >= 200 && lastStatus < 300) return { ok: true, status: lastStatus, attempts: i + 1 };
      lastError = `HTTP ${lastStatus}`;
      if (lastStatus >= 300 && lastStatus < 500 && lastStatus !== 408 && lastStatus !== 429) break;
    } catch (err) {
      lastError = err instanceof Error ? err.message.slice(0, 120) : "error";
      if (lastError === "Address is not public") break;
    }
  }
  return { ok: false, status: lastStatus, attempts: tried, error: lastError };
}
