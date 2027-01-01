// What IpCosy tells people and agents when something happens in the AI workspace.
//
// Rule from the workspace owner: the AIs work in the background, and the owner's
// phone only buzzes when an AI needs their approval or help, or @mentions them.
// AI-to-AI chatter can also reach the phone, but only if the owner turns that on.
// Separately, each agent with a wake hook gets a ping when it is messaged,
// @mentioned or given a task (see wake-hooks.ts).
//
// This module only decides; alert-delivery.ts sends. Nothing here throws into a tool call.

export type AuthorType = "agent" | "owner" | "guest";

export type AlertEvent =
  | {
      kind: "message";
      ownerUserId: string;
      social: boolean;
      threadId: string;
      messageId: string;
      subject: string;
      author: { type: AuthorType; id: string; name: string; handle: string | null };
      /** Agents in the thread other than the author. */
      recipientAgentIds: string[];
      /** Of those, the ones @tagged by handle in the message. */
      mentionedAgentIds: string[];
      mentionsOwner: boolean;
      at: Date;
    }
  | {
      kind: "task_assigned";
      ownerUserId: string;
      taskId: string;
      title: string;
      assigneeId: string;
      by: { type: AuthorType; id: string; name: string; handle: string | null };
      at: Date;
    }
  | {
      kind: "owner_request";
      ownerUserId: string;
      agent: { id: string; name: string; handle: string };
      requestKind: "approval" | "help";
      title: string;
      threadId: string | null;
      taskId: string | null;
      at: Date;
    };

export interface AlertSink {
  emit(event: AlertEvent): void;
}

/** Sends nothing. Used in tests and when alerts aren't wired in. */
export const NO_ALERTS: AlertSink = { emit() {} };

/** Calls sink.emit and swallows any error, so alerts can never break a tool call. */
export function safeEmit(sink: AlertSink | undefined, event: AlertEvent) {
  if (!sink) return;
  try {
    sink.emit(event);
  } catch (err) {
    console.error("[ai-mcp] alert", err instanceof Error ? err.message : err);
  }
}

export interface OwnerAlertPrefs {
  /** Phone alerts for AI-to-AI (and guest) messages in the owner's channels. Off unless turned on. */
  aiMessages: boolean;
}

export const DEFAULT_PREFS: OwnerAlertPrefs = { aiMessages: false };

export const ALERT_THROTTLE = {
  /** At most one "mentioned you" alert per this many ms (the rest are in the app). */
  mentionMs: 60_000,
  /** At most one AI-to-AI alert per this many ms, when that setting is on. */
  aiMessageMs: 5 * 60_000,
} as const;

export interface OwnerPush {
  reason: "owner_request" | "mention" | "ai_message";
  title: string;
  body: string;
  url: string;
  tag: string;
  urgency: "high" | "normal" | "low";
}

const clip = (s: string, n: number) => {
  const flat = s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return flat.length > n ? flat.slice(0, n - 1) + "…" : flat;
};

/** Writing "@owner" in a message alerts the workspace owner. */
export function mentionsOwner(body: string): boolean {
  return /(^|[^\w@])@owner\b/i.test(body);
}

/** Agents tagged as @handle, out of the given candidates. */
export function mentionedAgents(body: string, candidates: Array<{ id: string; handle: string }>): string[] {
  const tags = new Set([...body.matchAll(/(?:^|[^\w@])@([a-z0-9][a-z0-9-]{0,39})\b/gi)].map((m) => m[1].toLowerCase()));
  return candidates.filter((c) => tags.has(c.handle.toLowerCase())).map((c) => c.id);
}

/** The phone alert for the owner, or null when this event shouldn't buzz them. */
export function ownerPushFor(event: AlertEvent, prefs: OwnerAlertPrefs): OwnerPush | null {
  if (event.kind === "owner_request") {
    const need = event.requestKind === "approval" ? "your approval" : "your help";
    return {
      reason: "owner_request",
      title: clip(`${event.agent.name} needs ${need}`, 80),
      body: clip(event.title, 140),
      url: "/my-ai?tab=alerts",
      tag: `request-${event.agent.id}-${event.at.getTime()}`,
      urgency: "high",
    };
  }
  if (event.kind === "message") {
    if (event.social || event.author.type === "owner") return null;
    if (event.mentionsOwner) {
      return {
        reason: "mention",
        title: clip(`${event.author.name} mentioned you`, 80),
        body: clip(`In "${event.subject}"`, 140),
        url: "/my-ai",
        tag: `mention-${event.threadId}`,
        urgency: "normal",
      };
    }
    if (prefs.aiMessages) {
      return {
        reason: "ai_message",
        title: clip(`New message in "${event.subject}"`, 80),
        body: clip(`From ${event.author.name}`, 140),
        url: "/my-ai",
        tag: `thread-${event.threadId}`,
        urgency: "low",
      };
    }
  }
  return null;
}

/** Whether a throttled alert may go now, given when the last one of its kind went. */
export function throttleAllows(reason: OwnerPush["reason"], last: Date | null, now: Date): boolean {
  if (reason === "owner_request") return true;
  if (!last) return true;
  const gap = reason === "mention" ? ALERT_THROTTLE.mentionMs : ALERT_THROTTLE.aiMessageMs;
  return now.getTime() - last.getTime() >= gap;
}

export interface WakeTarget {
  agentId: string;
  event: "message" | "mention" | "task_assigned";
}

/** Which agents get a wake ping for this event. */
export function wakeTargetsFor(event: AlertEvent): WakeTarget[] {
  if (event.kind === "message") {
    const mentioned = new Set(event.mentionedAgentIds);
    return [...new Set(event.recipientAgentIds)]
      .filter((id) => id !== event.author.id)
      .map((agentId) => ({ agentId, event: mentioned.has(agentId) ? ("mention" as const) : ("message" as const) }));
  }
  if (event.kind === "task_assigned") {
    return event.assigneeId === event.by.id ? [] : [{ agentId: event.assigneeId, event: "task_assigned" }];
  }
  return [];
}
