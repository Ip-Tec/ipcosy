import { prisma } from "@ipcosy/db";
import { endpointHash } from "./ai-mcp/alert-delivery.ts";
import { isKnownPushEndpoint } from "./ai-mcp/webpush.ts";

// A person's devices that can get phone alerts. One device subscription serves
// both My AI alerts and chat alerts; each has its own on/off setting.

type Db = typeof prisma;
export const MAX_DEVICES_PER_USER = 10;

export class PushInputError extends Error {
  code: "invalid_input" | "not_ready";
  status: number;
  constructor(code: "invalid_input" | "not_ready", message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const PUSH_TABLES_MISSING = "Phone alerts aren't set up yet: run the alerts SQL first.";

export async function subscribeDevice(db: Db, userId: string, raw: unknown, userAgent: string | null) {
  const sub = (raw && typeof raw === "object" ? raw : {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof sub.endpoint === "string" ? sub.endpoint : "";
  const p256dh = typeof sub.keys?.p256dh === "string" ? sub.keys.p256dh : "";
  const auth = typeof sub.keys?.auth === "string" ? sub.keys.auth : "";
  if (!isKnownPushEndpoint(endpoint) || endpoint.length > 1000) throw new PushInputError("invalid_input", "This browser's push address isn't supported.");
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,30}$/.test(auth)) throw new PushInputError("invalid_input", "This browser sent bad push keys.");
  const hash = endpointHash(endpoint);
  try {
    const count = await db.aiPushSubscription.count({ where: { ownerUserId: userId } });
    if (count >= MAX_DEVICES_PER_USER) {
      const oldest = await db.aiPushSubscription.findFirst({ where: { ownerUserId: userId }, orderBy: { createdAt: "asc" } });
      if (oldest) await db.aiPushSubscription.delete({ where: { id: oldest.id } });
    }
    await db.aiPushSubscription.upsert({
      where: { endpointHash: hash },
      create: { ownerUserId: userId, endpointHash: hash, endpoint, p256dh, auth, userAgent: userAgent?.slice(0, 200) ?? null },
      // A browser moving to another account subscribes again here: the new account takes it.
      update: { ownerUserId: userId, p256dh, auth, failures: 0, userAgent: userAgent?.slice(0, 200) ?? null },
    });
  } catch {
    throw new PushInputError("not_ready", PUSH_TABLES_MISSING, 503);
  }
  return { subscribed: true };
}

export async function unsubscribeDevice(db: Db, userId: string, endpoint: unknown) {
  if (typeof endpoint !== "string" || !endpoint) throw new PushInputError("invalid_input", "Missing push address.");
  const n = await db.aiPushSubscription.deleteMany({ where: { ownerUserId: userId, endpointHash: endpointHash(endpoint) } }).catch(() => ({ count: 0 }));
  return { removed: n.count };
}
