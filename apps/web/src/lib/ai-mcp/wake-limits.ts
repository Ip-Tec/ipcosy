import { WAKE_HOOK_LIMITS } from "./wake-hooks.ts";

// The two database rules for wake hooks, each one atomic statement:
// at most one ping per agent every 10 seconds, and switching a hook off after 20 failures.
// Kept apart from alert-delivery.ts so tests can run them against a fake table.

type Where = Record<string, unknown>;
export interface HookTable {
  aiAgentWebhook: { updateMany(args: { where: Where; data: Record<string, unknown> }): Promise<{ count: number }> };
}

/** Switches a hook off once its stored failure count reaches the limit. One atomic statement. */
export async function disableIfFailing(db: HookTable, agentId: string) {
  const r = await db.aiAgentWebhook
    .updateMany({ where: { agentId, enabled: true, failures: { gte: WAKE_HOOK_LIMITS.maxFailures } }, data: { enabled: false } })
    .catch(() => ({ count: 0 }));
  return r.count > 0;
}

/**
 * Takes this agent's wake slot if its last ping started at least minGapMs ago. One atomic
 * statement, so several servers sending at once still give at most one ping per gap
 * (6 a minute). The time is kept in lastDeliveredAt, which the My AI page shows as
 * "last ping"; a failed ping shows its failure count there instead. No new column needed.
 */
export async function claimWakeSlot(db: HookTable, agentId: string, now = new Date()) {
  const cutoff = new Date(now.getTime() - WAKE_HOOK_LIMITS.minGapMs);
  const r = await db.aiAgentWebhook
    .updateMany({ where: { agentId, enabled: true, OR: [{ lastDeliveredAt: null }, { lastDeliveredAt: { lt: cutoff } }] }, data: { lastDeliveredAt: now } })
    .catch(() => ({ count: 0 }));
  return r.count > 0;
}
