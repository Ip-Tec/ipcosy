import { waitUntil } from "@vercel/functions";
import { createHash } from "node:crypto";
import { prisma } from "@ipcosy/db";
import { DEFAULT_PREFS, ownerPushFor, throttleAllows, wakeTargetsFor, type AlertEvent, type AlertSink, type OwnerAlertPrefs, type OwnerPush } from "./alerts.ts";
import { sendWebPush, vapidFromEnv } from "./webpush.ts";
import { buildWakePayload, deliverWake, hookSecret, serverHookKey, type WakeEventType } from "./wake-hooks.ts";
import { claimWakeSlot, disableIfFailing } from "./wake-limits.ts";

// Sends what alerts.ts decides: phone pushes to the owner and wake pings to agents.
// Runs after the tool has answered (waitUntil), so a slow push service or a dead
// webhook never slows an AI down. The three tables are optional: if they don't
// exist yet (SQL not run), every read fails quietly and nothing is sent.

type Db = typeof prisma;

const MAX_SUBSCRIPTIONS_PER_OWNER = 10;

export const endpointHash = (endpoint: string) => createHash("sha256").update(endpoint, "utf8").digest("hex");

async function loadPrefs(db: Db, ownerUserId: string) {
  const row = await db.aiOwnerAlertPrefs.findUnique({ where: { ownerUserId } }).catch(() => null);
  return {
    prefs: { aiMessages: row?.aiMessages ?? DEFAULT_PREFS.aiMessages } satisfies OwnerAlertPrefs,
    lastMentionPushAt: row?.lastMentionPushAt ?? null,
    lastAiPushAt: row?.lastAiPushAt ?? null,
  };
}

/** Sends one push to every device the owner turned alerts on for. Returns how many got it. */
export async function pushToOwner(db: Db, ownerUserId: string, push: Pick<OwnerPush, "title" | "body" | "url" | "tag" | "urgency">): Promise<number> {
  const vapid = vapidFromEnv();
  if (!vapid) return 0;
  const subs = await db.aiPushSubscription.findMany({ where: { ownerUserId }, orderBy: { createdAt: "desc" }, take: MAX_SUBSCRIPTIONS_PER_OWNER }).catch(() => []);
  let sent = 0;
  for (const s of subs) {
    try {
      const r = await sendWebPush({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, { title: push.title, body: push.body, url: push.url, tag: push.tag }, vapid, {
        urgency: push.urgency,
        ttlSeconds: push.urgency === "high" ? 3 * 86400 : 86400,
      });
      if (r.ok) {
        sent++;
        await db.aiPushSubscription.update({ where: { id: s.id }, data: { lastOkAt: new Date(), failures: 0 } }).catch(() => {});
      } else if (r.gone || s.failures + 1 >= 10) {
        await db.aiPushSubscription.delete({ where: { id: s.id } }).catch(() => {});
      } else {
        await db.aiPushSubscription.update({ where: { id: s.id }, data: { failures: { increment: 1 } } }).catch(() => {});
      }
    } catch (err) {
      console.error("[ai-mcp] push", err instanceof Error ? err.message : err);
    }
  }
  return sent;
}

async function ownerPush(db: Db, event: AlertEvent) {
  const { prefs, lastMentionPushAt, lastAiPushAt } = await loadPrefs(db, event.ownerUserId);
  const push = ownerPushFor(event, prefs);
  if (!push) return;
  const now = new Date();
  const last = push.reason === "mention" ? lastMentionPushAt : push.reason === "ai_message" ? lastAiPushAt : null;
  if (!throttleAllows(push.reason, last, now)) return;
  const sent = await pushToOwner(db, event.ownerUserId, push);
  // The quiet window starts only once a phone really got the alert, so a failed push doesn't hide the next one.
  if (sent > 0 && push.reason !== "owner_request") {
    const stamp = push.reason === "mention" ? { lastMentionPushAt: now } : { lastAiPushAt: now };
    await db.aiOwnerAlertPrefs.upsert({ where: { ownerUserId: event.ownerUserId }, create: { ownerUserId: event.ownerUserId, ...stamp }, update: stamp }).catch(() => {});
  }
}

/** Sends one wake ping to one agent's hook and records how it went. */
export async function wakeAgent(
  db: Db,
  hook: { agentId: string; url: string; version: string; failures: number },
  agent: { id: string; handle: string },
  input: { event: WakeEventType; threadId: string | null; messageId: string | null; taskId: string | null; from: { type: "agent" | "owner" | "guest" | "system"; handle: string | null } },
) {
  const key = serverHookKey();
  if (!key) return { ok: false as const, status: 0, attempts: 0, error: "Server key missing" };
  const payload = buildWakePayload({ ...input, agent, at: new Date() });
  const result = await deliverWake(hook.url, hookSecret(key, hook.agentId, hook.version), payload);
  if (result.ok) {
    await db.aiAgentWebhook.update({ where: { agentId: hook.agentId }, data: { failures: 0, lastStatus: result.status, lastError: null, lastDeliveredAt: new Date() } }).catch(() => {});
  } else {
    await db.aiAgentWebhook
      .update({ where: { agentId: hook.agentId }, data: { failures: { increment: 1 }, lastStatus: result.status || null, lastError: result.error.slice(0, 200) } })
      .catch(() => {});
    // Decided from the stored count after the increment, so failures that happen at the same time can't all miss the limit.
    await disableIfFailing(db, hook.agentId);
  }
  return result;
}

async function wakeAgents(db: Db, event: AlertEvent) {
  const targets = wakeTargetsFor(event);
  if (!targets.length) return;
  const hooks = await db.aiAgentWebhook.findMany({ where: { agentId: { in: targets.map((t) => t.agentId) }, enabled: true } }).catch(() => []);
  if (!hooks.length) return;
  const agents = await db.aiAgent.findMany({ where: { id: { in: hooks.map((h) => h.agentId) }, isActive: true }, select: { id: true, handle: true } }).catch(() => []);
  const handles = new Map(agents.map((a) => [a.id, a.handle]));
  const from =
    event.kind === "message"
      ? { type: event.author.type, handle: event.author.handle }
      : event.kind === "task_assigned"
        ? { type: event.by.type, handle: event.by.handle }
        : { type: "system" as const, handle: null };
  await Promise.all(
    hooks.map((h) => {
      const handle = handles.get(h.agentId);
      if (!handle) return null;
      const t = targets.find((x) => x.agentId === h.agentId)!;
      // Inside the 10-second gap there's no second ping: the agent's next check_inbox shows this event too.
      return claimWakeSlot(db, h.agentId).then((ok) => !ok ? null : wakeAgent(db, h, { id: h.agentId, handle }, {
        event: t.event,
        threadId: event.kind === "message" ? event.threadId : null,
        messageId: event.kind === "message" ? event.messageId : null,
        taskId: event.kind === "task_assigned" ? event.taskId : null,
        from,
      })).catch((err) => console.error("[ai-mcp] wake", err instanceof Error ? err.message : err));
    }),
  );
}

export async function deliverAlert(db: Db, event: AlertEvent) {
  await Promise.all([
    ownerPush(db, event).catch((err) => console.error("[ai-mcp] owner push", err instanceof Error ? err.message : err)),
    wakeAgents(db, event).catch((err) => console.error("[ai-mcp] wake agents", err instanceof Error ? err.message : err)),
  ]);
}

/** The sink the routes pass to the AI services. Work continues after the response is sent. */
export function createAlertSink(db: Db = prisma): AlertSink {
  return {
    emit(event) {
      const p = deliverAlert(db, event);
      try {
        waitUntil(p);
      } catch {
        void p;
      }
    },
  };
}
