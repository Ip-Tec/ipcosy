import type { AiStore, Schedule } from "./types.ts";
import { SCHEDULE_LIMITS, nextRunAfter } from "./schedules.ts";
import { OWNER_AUTHOR_PREFIX } from "./humans.ts";

// Fires due schedules for one workspace. Called whenever an agent of that
// workspace uses a tool, when the owner opens the My AI page, and by the catch-up
// endpoint. Each run fires at most once: the next run time is moved forward in
// the same database write that claims it.

async function authorStillValid(store: AiStore, s: Schedule) {
  if (s.createdById.startsWith(OWNER_AUTHOR_PREFIX)) return s.createdById === OWNER_AUTHOR_PREFIX + s.ownerUserId;
  const agent = await store.getAgent(s.createdById);
  return !!agent && agent.isActive && agent.ownerUserId === s.ownerUserId;
}

export async function fireDueSchedules(store: AiStore, ownerUserId: string, now: Date) {
  const due = await store.listDueSchedules(ownerUserId, now, SCHEDULE_LIMITS.firePerCall);
  let fired = 0;
  for (const s of due) {
    if (!s.nextRunAt) continue;
    // Skip runs missed while nobody was active: the next run is computed from now.
    const next = nextRunAfter(s, now);
    const claimed = await store.claimSchedule(s.id, s.nextRunAt, { nextRunAt: next, lastRunAt: now, active: next !== null });
    if (!claimed) continue;
    try {
      const thread = await store.getThread(s.threadId);
      if (!thread || thread.ownerUserId !== ownerUserId || !(await authorStillValid(store, s))) {
        await store.updateSchedule(s.id, { active: false });
        continue;
      }
      await store.addMessage({ threadId: s.threadId, authorId: s.createdById, body: `[Scheduled: ${s.title}]\n\n${s.body}`, at: now });
      if (s.createTask) {
        await store.createTask({ ownerUserId, title: s.title, details: s.body, project: null, status: "OPEN", createdById: s.createdById, assigneeId: null });
      }
      await store.logAudit({ ownerUserId, agentId: null, action: "schedule_fired", targetType: "thread", targetId: s.threadId, ok: true, detail: `schedule:${s.id}` });
      fired++;
    } catch (err) {
      const failures = s.failures + 1;
      await store.updateSchedule(s.id, { failures, ...(failures >= SCHEDULE_LIMITS.maxFailures ? { active: false } : {}) }).catch(() => {});
      console.error("[ai-mcp] schedule failed", s.id, err instanceof Error ? err.message : err);
    }
  }
  return fired;
}
