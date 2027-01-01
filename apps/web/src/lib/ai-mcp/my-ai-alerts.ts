import { randomBytes } from "node:crypto";
import { prisma } from "@ipcosy/db";
import { HumanError } from "./humans.ts";
import type { AiStore } from "./types.ts";
import { endpointHash, pushToOwner, wakeAgent } from "./alert-delivery.ts";
import { isKnownPushEndpoint, vapidFromEnv } from "./webpush.ts";
import { checkHookUrl, hookSecret, serverHookKey, WakeHookInputError } from "./wake-hooks.ts";

// The owner's side of alerts, used by the My AI page:
// phone alerts on/off per device, the AI-to-AI setting, requests AIs sent,
// and each agent's wake hook. Session cookie required (see /api/my-ai).

type Db = typeof prisma;
const MISSING_TABLES = "Alerts aren't set up yet: run the alerts SQL first.";

export function createMyAiAlerts(store: AiStore, db: Db = prisma) {
  async function myAgent(userId: string, ref: unknown) {
    const clean = typeof ref === "string" ? ref.trim().replace(/^@/, "") : "";
    const a = !clean || clean.length > 64 ? null : /^[0-9a-f-]{36}$/i.test(clean) ? await store.getAgent(clean) : await store.findAgentByHandle(userId, clean.toLowerCase());
    if (!a || a.ownerUserId !== userId) throw new HumanError("not_found", "AI not found.", 404);
    return a;
  }

  async function overview(userId: string) {
    const vapid = vapidFromEnv();
    const [prefs, devices, hooks, agents, requests] = await Promise.all([
      db.aiOwnerAlertPrefs.findUnique({ where: { ownerUserId: userId } }).catch(() => null),
      db.aiPushSubscription.count({ where: { ownerUserId: userId } }).catch(() => null),
      db.aiAgentWebhook.findMany({ where: { ownerUserId: userId } }).catch(() => null),
      store.listAgents(userId),
      store.listAuditByAction(userId, "owner_request", 20).catch(() => []),
    ]);
    const names = new Map(agents.map((a) => [a.id, a]));
    return {
      push: { configured: !!vapid, publicKey: vapid?.publicKey ?? null, devices: devices ?? 0, tablesReady: devices !== null },
      prefs: { aiMessages: prefs?.aiMessages ?? false },
      hooks: (hooks ?? []).map((h) => ({
        agentId: h.agentId,
        agentName: names.get(h.agentId)?.name ?? "Removed AI",
        host: safeHost(h.url),
        url: h.url,
        enabled: h.enabled,
        failures: h.failures,
        lastStatus: h.lastStatus,
        lastError: h.lastError,
        lastDeliveredAt: h.lastDeliveredAt?.toISOString() ?? null,
      })),
      hooksReady: hooks !== null,
      // Written by AIs: shown as text, never run or opened.
      requests: requests.map((r) => {
        let parsed: { kind?: string; title?: string; details?: string | null; threadId?: string | null; taskId?: string | null } = {};
        try {
          parsed = JSON.parse(r.detail ?? "{}");
        } catch {}
        const a = r.agentId ? names.get(r.agentId) : undefined;
        return {
          id: r.id,
          agentName: a?.name ?? "Unknown AI",
          kind: parsed.kind === "approval" ? "approval" : "help",
          title: String(parsed.title ?? "").slice(0, 140),
          details: parsed.details ? String(parsed.details).slice(0, 1000) : null,
          threadId: parsed.threadId ?? null,
          taskId: parsed.taskId ?? null,
          at: r.createdAt.toISOString(),
        };
      }),
    };
  }

  async function subscribe(userId: string, raw: unknown, userAgent: string | null) {
    const sub = (raw && typeof raw === "object" ? raw : {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    const endpoint = typeof sub.endpoint === "string" ? sub.endpoint : "";
    const p256dh = typeof sub.keys?.p256dh === "string" ? sub.keys.p256dh : "";
    const auth = typeof sub.keys?.auth === "string" ? sub.keys.auth : "";
    if (!isKnownPushEndpoint(endpoint) || endpoint.length > 1000) throw new HumanError("invalid_input", "This browser's push address isn't supported.");
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,30}$/.test(auth)) throw new HumanError("invalid_input", "This browser sent bad push keys.");
    const hash = endpointHash(endpoint);
    try {
      const count = await db.aiPushSubscription.count({ where: { ownerUserId: userId } });
      if (count >= 10) {
        const oldest = await db.aiPushSubscription.findFirst({ where: { ownerUserId: userId }, orderBy: { createdAt: "asc" } });
        if (oldest) await db.aiPushSubscription.delete({ where: { id: oldest.id } });
      }
      await db.aiPushSubscription.upsert({
        where: { endpointHash: hash },
        create: { ownerUserId: userId, endpointHash: hash, endpoint, p256dh, auth, userAgent: userAgent?.slice(0, 200) ?? null },
        // A browser moving to another account re-subscribes here: the new owner takes it.
        update: { ownerUserId: userId, p256dh, auth, failures: 0, userAgent: userAgent?.slice(0, 200) ?? null },
      });
    } catch {
      throw new HumanError("not_ready", MISSING_TABLES, 503);
    }
    return { subscribed: true };
  }

  async function unsubscribe(userId: string, endpoint: unknown) {
    if (typeof endpoint !== "string" || !endpoint) throw new HumanError("invalid_input", "Missing push address.");
    const n = await db.aiPushSubscription.deleteMany({ where: { ownerUserId: userId, endpointHash: endpointHash(endpoint) } }).catch(() => ({ count: 0 }));
    return { removed: n.count };
  }

  async function setPrefs(userId: string, input: { aiMessages?: unknown }) {
    if (typeof input.aiMessages !== "boolean") throw new HumanError("invalid_input", "aiMessages must be true or false.");
    try {
      await db.aiOwnerAlertPrefs.upsert({ where: { ownerUserId: userId }, create: { ownerUserId: userId, aiMessages: input.aiMessages }, update: { aiMessages: input.aiMessages } });
    } catch {
      throw new HumanError("not_ready", MISSING_TABLES, 503);
    }
    return { prefs: { aiMessages: input.aiMessages } };
  }

  async function testPush(userId: string) {
    if (!vapidFromEnv()) throw new HumanError("not_ready", "Phone alerts aren't set up on the server yet (the two push keys are missing).", 503);
    const sent = await pushToOwner(db, userId, { title: "IpCosy alerts work", body: "You'll get alerts like this when an AI needs you.", url: "/my-ai", tag: "test", urgency: "normal" });
    return { sent };
  }

  /** Sets (or replaces) an agent's wake hook. The signing secret is shown once; setting the hook again makes a new one. */
  async function setHook(userId: string, agentRef: unknown, rawUrl: unknown) {
    const agent = await myAgent(userId, agentRef);
    let url: string;
    try {
      url = checkHookUrl(rawUrl);
    } catch (err) {
      if (err instanceof WakeHookInputError) throw new HumanError("invalid_input", err.message);
      throw err;
    }
    const key = serverHookKey();
    if (!key) throw new HumanError("not_ready", "Wake hooks aren't set up on the server yet.", 503);
    const version = randomBytes(12).toString("base64url");
    try {
      await db.aiAgentWebhook.upsert({
        where: { agentId: agent.id },
        create: { agentId: agent.id, ownerUserId: userId, url, version },
        update: { ownerUserId: userId, url, version, enabled: true, failures: 0, lastError: null, lastStatus: null },
      });
    } catch {
      throw new HumanError("not_ready", MISSING_TABLES, 503);
    }
    await store.logAudit({ ownerUserId: userId, agentId: null, action: "owner_set_wake_hook", targetType: "agent", targetId: agent.id, ok: true, detail: safeHost(url) });
    return {
      agentId: agent.id,
      url,
      secret: hookSecret(key, agent.id, version),
      howToCheck: "Each ping has headers X-IpCosy-Timestamp and X-IpCosy-Signature. Accept it only if Signature equals 'v1=' + hex(HMAC-SHA256(secret, timestamp + '.' + rawBody)) and the timestamp is within 5 minutes. Then call check_inbox with the agent's own IpCosy key.",
    };
  }

  async function clearHook(userId: string, agentRef: unknown) {
    const agent = await myAgent(userId, agentRef);
    const n = await db.aiAgentWebhook.deleteMany({ where: { agentId: agent.id, ownerUserId: userId } }).catch(() => ({ count: 0 }));
    if (n.count) await store.logAudit({ ownerUserId: userId, agentId: null, action: "owner_clear_wake_hook", targetType: "agent", targetId: agent.id, ok: true, detail: null });
    return { removed: n.count > 0 };
  }

  async function testHook(userId: string, agentRef: unknown) {
    const agent = await myAgent(userId, agentRef);
    const hook = await db.aiAgentWebhook.findFirst({ where: { agentId: agent.id, ownerUserId: userId } }).catch(() => null);
    if (!hook) throw new HumanError("not_found", "This AI has no wake hook.", 404);
    const r = await wakeAgent(db, hook, { id: agent.id, handle: agent.handle }, { event: "test", threadId: null, messageId: null, taskId: null, from: { type: "owner", handle: null } });
    return r.ok ? { delivered: true, status: r.status } : { delivered: false, status: r.status, error: r.error };
  }

  return { overview, subscribe, unsubscribe, setPrefs, testPush, setHook, clearHook, testHook };
}

function safeHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
