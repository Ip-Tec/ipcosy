import { waitUntil } from "@vercel/functions";
import { prisma } from "@ipcosy/db";
import { pushToOwner } from "./ai-mcp/alert-delivery.ts";
import { vapidFromEnv } from "./ai-mcp/webpush.ts";
import { CHAT_PUSH_LIMITS, chatPushFor, cleanPrefs, cooldownFor, NO_PUSH_CHATS } from "./chat-push.ts";

// Sends phone alerts for a new message in a person's chat or group.
// Uses the same devices as My AI > Alerts (one device subscription serves both).
// Runs after the message is saved and answered (waitUntil), so a slow push
// service never slows sending. If the chat-push tables don't exist yet (SQL not
// run), the first read fails quietly and nothing is sent.

type Db = typeof prisma;

export interface NewChatMessage {
  chatId: string;
  senderId: string;
  senderName: string;
  isAnonymous: boolean;
  text: string;
  hasFile: boolean;
}

/**
 * Takes this chat's alert slot for this person if the cooldown has passed.
 * Atomic, so two quick messages can't both alert.
 */
export async function claimCooldown(db: Db, userId: string, chatId: string, cooldownMs: number, now: Date) {
  const cutoff = new Date(now.getTime() - cooldownMs);
  const moved = await db.chatPushCooldown.updateMany({ where: { userId, chatId, lastPushAt: { lt: cutoff } }, data: { lastPushAt: now } });
  if (moved.count > 0) return true;
  try {
    await db.chatPushCooldown.create({ data: { userId, chatId, lastPushAt: now } });
    return true;
  } catch {
    // The row exists and is still inside the cooldown.
    return false;
  }
}

export async function deliverChatPush(db: Db, msg: NewChatMessage, now = new Date()) {
  if (NO_PUSH_CHATS.has(msg.chatId) || !vapidFromEnv()) return { sent: 0 };
  const chat = await db.chat.findUnique({
    where: { id: msg.chatId },
    select: {
      id: true,
      isGroup: true,
      name: true,
      type: true,
      participants: {
        where: { userId: { not: msg.senderId } },
        select: { userId: true, isMuted: true, mutedUntil: true, notificationsEnabled: true, user: { select: { username: true, isBanned: true } } },
      },
    },
  });
  if (!chat || !chat.participants.length) return { sent: 0 };

  const ids = chat.participants.map((p) => p.userId);
  // Only people who turned chat alerts on have a row with enabled = true.
  const rows = await db.userChatPushPrefs.findMany({ where: { userId: { in: ids }, enabled: true } }).catch(() => null);
  if (!rows?.length) return { sent: 0 };
  const prefs = new Map(rows.map((r) => [r.userId, cleanPrefs(r)]));

  const targets = chat.participants.filter((p) => prefs.has(p.userId)).slice(0, CHAT_PUSH_LIMITS.maxRecipients);
  let sent = 0;
  // A few at a time, so a big group doesn't open hundreds of connections at once.
  for (let i = 0; i < targets.length; i += 10) {
    await Promise.all(
      targets.slice(i, i + 10).map(async (p) => {
        const push = chatPushFor({
          chat,
          senderId: msg.senderId,
          senderName: msg.senderName,
          isAnonymous: msg.isAnonymous,
          text: msg.text,
          hasFile: msg.hasFile,
          recipient: { userId: p.userId, username: p.user?.username ?? null, isMuted: p.isMuted, mutedUntil: p.mutedUntil, notificationsEnabled: p.notificationsEnabled, isBanned: p.user?.isBanned },
          prefs: prefs.get(p.userId)!,
          now,
        });
        if (!push) return;
        if (!(await claimCooldown(db, p.userId, chat.id, cooldownFor(push.reason), now).catch(() => false))) return;
        sent += await pushToOwner(db, p.userId, push).catch(() => 0);
      }),
    );
  }
  return { sent };
}

/** Called by the send routes right after a message is saved. Never throws. */
export function queueChatPush(msg: NewChatMessage, db: Db = prisma) {
  const p = deliverChatPush(db, msg).catch((err) => console.error("[chat-push]", err instanceof Error ? err.message : err));
  try {
    waitUntil(p);
  } catch {
    void p;
  }
}
