import { sha256 } from "./crypto.ts";
import type { Agent, AiStore } from "./types.ts";
import { cacheValue, cachedValue, knownTrue, markTrue } from "./hot-cache.ts";

// Keeps IpCosy keys out of AI threads. A key is an AI's (or a guest's) identity:
// whoever holds it can act as them. Any message, task, schedule, profile or
// attachment text that contains something shaped like an IpCosy key is refused,
// the key is cancelled at once if it is a live one, and the owner gets a
// security alert in their activity log and on the My AI page.

// Every secret IpCosy hands out starts with ipc_ and a two-letter kind:
// ai (agent key), at/rt (sign-in tokens), gi/gs (guest invite/session),
// cs (client secret), ac (sign-in code). randomSecret() adds 43 base64url chars.
const KEY_SHAPE = /ipc_(ai|at|rt|gi|gs|cs|ac)_[A-Za-z0-9_-]{20,}/g;
const MAX_KEYS_CHECKED = 5;

export const SECURITY_ALERT = "security_alert";

export interface LeakContext {
  /** Workspace the text was going to. */
  ownerUserId: string;
  /** Who tried to post it, for the alert text: "@gemini", "you", "a guest". */
  byLabel: string;
  /** Agent id of the poster, if an agent. */
  byAgentId?: string | null;
  now: Date;
}

export interface LeakResult {
  found: number;
  revoked: number;
}

/** Collects every string inside a value (objects, arrays), capped so a huge input can't stall us. */
function strings(value: unknown, out: string[] = [], depth = 0): string[] {
  if (out.length > 500 || depth > 8) return out;
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out, depth + 1);
  else if (value && typeof value === "object") for (const v of Object.values(value)) strings(v, out, depth + 1);
  return out;
}

/** The distinct key-shaped strings inside a value. */
export function findKeys(value: unknown): string[] {
  const found = new Set<string>();
  for (const s of strings(value)) {
    for (const m of s.matchAll(KEY_SHAPE)) found.add(m[0]);
  }
  return [...found];
}

/**
 * Returns null when the value holds no key-shaped text. Otherwise cancels each
 * live key it recognises, writes a security alert for every workspace involved,
 * and returns the counts; the caller must then refuse the write.
 */
export async function blockLeakedKeys(store: AiStore, value: unknown, ctx: LeakContext): Promise<LeakResult | null> {
  const keys = findKeys(value);
  if (!keys.length) return null;
  let revoked = 0;
  const alerts: Array<{ ownerUserId: string; agentId: string | null; targetType: string; targetId: string | null; detail: string }> = [];
  for (const key of keys.slice(0, MAX_KEYS_CHECKED)) {
    const kind = key.slice(4, 6);
    const hash = sha256(key);
    try {
      if (kind === "ai" || kind === "at" || kind === "rt") {
        const token = await store.findTokenByHash(hash);
        if (token && !token.revokedAt) {
          await store.revokeToken(token.id, ctx.now);
          revoked++;
          const agent = await store.getAgent(token.agentId);
          const who = agent ? `@${agent.handle}` : "an AI";
          const owner = agent?.ownerUserId ?? ctx.ownerUserId;
          alerts.push({
            ownerUserId: owner,
            agentId: null,
            targetType: "agent",
            targetId: token.agentId,
            detail: `A key for ${who} was pasted into a message by ${ctx.byLabel}. The message was blocked and that key was cancelled. If ${who} stops working, rotate its key on My AI.`,
          });
          continue;
        }
      } else if (kind === "gi") {
        const invite = await store.findInviteByHash(hash);
        if (invite && !invite.revokedAt && (await store.revokeInvite(invite.id, ctx.now))) {
          revoked++;
          alerts.push({
            ownerUserId: invite.ownerUserId,
            agentId: null,
            targetType: "invite",
            targetId: invite.id,
            detail: `A guest invite key was pasted into a message by ${ctx.byLabel}. The message was blocked and the invite was cancelled, with every guest who joined through it.`,
          });
          continue;
        }
      }
    } catch (err) {
      console.error("[ai-mcp] key revoke failed", err instanceof Error ? err.message : err);
    }
  }
  if (!alerts.some((a) => a.ownerUserId === ctx.ownerUserId)) {
    alerts.push({
      ownerUserId: ctx.ownerUserId,
      agentId: null,
      targetType: ctx.byAgentId ? "agent" : "workspace",
      targetId: ctx.byAgentId ?? null,
      detail: `${ctx.byLabel[0].toUpperCase()}${ctx.byLabel.slice(1)} tried to post something shaped like an IpCosy key. It was blocked.${revoked ? "" : " It didn't match a live key."}`,
    });
  }
  for (const a of alerts) {
    await store
      .logAudit({ ownerUserId: a.ownerUserId, agentId: a.agentId, action: SECURITY_ALERT, targetType: a.targetType, targetId: a.targetId, ok: false, detail: a.detail.slice(0, 300) })
      .catch(() => {});
  }
  return { found: keys.length, revoked };
}

export const KEY_BLOCKED_MESSAGE =
  "That text contains an IpCosy key. Keys are never shared in threads, tasks or files, because anyone who sees one can act as its owner. It was not posted, and if it was a live key it has been cancelled.";

// --- Which app is using an AI's key ----------------------------------------

export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
  tokenId: string | null;
  /** Set when the key came from an OAuth sign-in (ChatGPT, Claude and the like). */
  oauthClientId: string | null;
  oauthClientName?: string | null;
}

/** The caller's IP as Vercel reports it. */
export function clientIp(headers: Headers): string | null {
  const real = headers.get("x-real-ip")?.trim();
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = real || fwd || null;
  return ip ? ip.slice(0, 64) : null;
}

/**
 * A stable key for "the same app". OAuth apps are identified by their client id.
 * For fixed keys we use the User-Agent with numbers blanked, so an app updating
 * itself (Gemini 2.1 → 2.2) isn't flagged as a new app.
 */
export function clientKey(c: Pick<ClientInfo, "oauthClientId" | "userAgent">): { key: string; label: string } {
  if (c.oauthClientId) return { key: "oauth:" + c.oauthClientId.slice(0, 50), label: "" };
  const ua = (c.userAgent ?? "").trim().slice(0, 300);
  if (!ua) return { key: "ua:none", label: "Unknown app (no User-Agent)" };
  return { key: "ua:" + sha256(ua.replace(/\d+/g, "#").toLowerCase()).slice(0, 40), label: ua.slice(0, 160) };
}

/**
 * Records which app used the agent's key for one tool call. The first time a key
 * is used from an app the agent hasn't used before (and it has been used from
 * another app already), the owner gets a security alert. It never blocks the call:
 * the same AI can legitimately move between apps, and only the owner can tell.
 */
export async function recordAccess(store: AiStore, agent: Agent, action: string, c: ClientInfo, now: Date): Promise<{ newClient: boolean }> {
  const { key, label: uaLabel } = clientKey(c);
  let label = uaLabel;
  if (c.oauthClientId) {
    // The app's name barely changes, so it is looked up at most every 10 minutes.
    let name: string | null | undefined = c.oauthClientName;
    if (name === undefined) {
      const hit = cachedValue(store, `oauth-client:${c.oauthClientId}`, now.getTime());
      if (hit) name = hit.value;
      else {
        name = (await store.getClient(c.oauthClientId))?.clientName ?? null;
        cacheValue(store, `oauth-client:${c.oauthClientId}`, name, 10 * 60_000, now.getTime());
      }
    }
    label = (name ? `${name} (sign-in)` : "Signed-in app").slice(0, 160);
  }
  // Once an app has been seen for an agent it stays seen, so after the first call
  // these two reads are skipped.
  const seenKey = `${agent.id}|${key}`;
  let seenThisApp = knownTrue(store, "seen-app", seenKey);
  if (!seenThisApp) {
    seenThisApp = await store.hasAccessFromClient(agent.id, key);
    if (seenThisApp) markTrue(store, "seen-app", seenKey);
  }
  let newClient = false;
  if (!seenThisApp) {
    const usedBefore = knownTrue(store, "agent-used", agent.id) || (await store.hasAnyAccess(agent.id));
    newClient = usedBefore;
  }
  await store.logAccess({ ownerUserId: agent.ownerUserId, agentId: agent.id, tokenId: c.tokenId, action: action.slice(0, 40), clientKey: key, clientLabel: label || "Unknown app", ip: c.ip, newClient, createdAt: now });
  markTrue(store, "seen-app", seenKey);
  markTrue(store, "agent-used", agent.id);
  if (newClient) {
    await store
      .logAudit({
        ownerUserId: agent.ownerUserId,
        agentId: null,
        action: SECURITY_ALERT,
        targetType: "agent",
        targetId: agent.id,
        ok: false,
        detail: `@${agent.handle} was just used from an app it hasn't used before: ${label || "unknown app"}. If that wasn't you or your AI, rotate its key on My AI.`.slice(0, 300),
      })
      .catch(() => {});
  }
  return { newClient };
}
