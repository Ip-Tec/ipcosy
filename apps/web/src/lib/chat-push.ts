// Decides whether one person gets a phone alert for one new chat message.
// Pure: no database, no network, so it is easy to test (tests/chat-push.test.mjs).
// Sending lives in chat-push-delivery.ts.

export type GroupMode = "all" | "mentions" | "off";

export interface ChatPushPrefs {
  /** Chat alerts on at all. Off by default: the person turns it on in Settings. */
  enabled: boolean;
  /** Direct (one-to-one) messages, anonymous ones included. */
  dms: boolean;
  /** Groups: every message, only when someone writes @their-username, or never. */
  groupMode: GroupMode;
  /** Show the message text on the lock screen, or only "New message". */
  preview: boolean;
}

export const DEFAULT_CHAT_PUSH_PREFS: ChatPushPrefs = { enabled: false, dms: true, groupMode: "mentions", preview: true };

export const CHAT_PUSH_LIMITS = {
  /** One alert per chat in this window, so a fast chat buzzes once. */
  dmCooldownMs: 60_000,
  groupCooldownMs: 180_000,
  /** Being @mentioned gets through sooner, but still not on every message. */
  mentionCooldownMs: 20_000,
  /** Big groups: at most this many people are alerted for one message. */
  maxRecipients: 200,
  previewChars: 100,
} as const;

/** The public lobby never alerts anyone. */
export const NO_PUSH_CHATS = new Set(["mvp-lobby"]);

export type ChatPushReason = "dm" | "group" | "mention";

export interface ChatPush {
  reason: ChatPushReason;
  title: string;
  body: string;
  url: string;
  tag: string;
  urgency: "normal" | "high";
}

export interface ChatPushInput {
  chat: { id: string; isGroup: boolean; name: string | null; type?: string | null };
  senderId: string;
  /** What this chat shows for the sender ("Anonymous" when they sent anonymously). */
  senderName: string;
  isAnonymous: boolean;
  text: string;
  hasFile: boolean;
  recipient: {
    userId: string;
    username: string | null;
    isMuted: boolean;
    mutedUntil: Date | null;
    notificationsEnabled: boolean;
    isBanned?: boolean;
  };
  prefs: ChatPushPrefs;
  now: Date;
}

export function cleanPrefs(raw: Partial<Record<keyof ChatPushPrefs, unknown>> | null | undefined): ChatPushPrefs {
  const mode = raw?.groupMode;
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : DEFAULT_CHAT_PUSH_PREFS.enabled,
    dms: typeof raw?.dms === "boolean" ? raw.dms : DEFAULT_CHAT_PUSH_PREFS.dms,
    groupMode: mode === "all" || mode === "mentions" || mode === "off" ? mode : DEFAULT_CHAT_PUSH_PREFS.groupMode,
    preview: typeof raw?.preview === "boolean" ? raw.preview : DEFAULT_CHAT_PUSH_PREFS.preview,
  };
}

/** Same rule as the in-app notifications: a mute with a time in the past has ended. */
export function isMutedNow(p: { isMuted: boolean; mutedUntil: Date | null; notificationsEnabled: boolean }, now: Date) {
  if (!p.notificationsEnabled) return true;
  if (!p.isMuted) return false;
  return !p.mutedUntil || p.mutedUntil.getTime() > now.getTime();
}

/** True when the text has @username as a whole word (any case). */
export function mentionsUser(text: string, username: string | null) {
  if (!username || !/^[a-zA-Z0-9_]{1,40}$/.test(username)) return false;
  return new RegExp(`(^|[^a-zA-Z0-9_@])@${username}(?![a-zA-Z0-9_])`, "i").test(text);
}

export function cooldownFor(reason: ChatPushReason) {
  return reason === "mention" ? CHAT_PUSH_LIMITS.mentionCooldownMs : reason === "dm" ? CHAT_PUSH_LIMITS.dmCooldownMs : CHAT_PUSH_LIMITS.groupCooldownMs;
}

function shorten(text: string, n: number) {
  // Control and direction-changing characters are dropped, so a name can't disguise itself.
  const flat = text.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return flat.length > n ? flat.slice(0, n - 1) + "…" : flat;
}

/**
 * The alert for this person, or null when they shouldn't get one.
 * The cooldown is checked afterwards, when sending (see chat-push-delivery.ts).
 */
export function chatPushFor(input: ChatPushInput): ChatPush | null {
  const { chat, recipient, prefs, now } = input;
  if (NO_PUSH_CHATS.has(chat.id)) return null;
  if (recipient.userId === input.senderId) return null;
  if (recipient.isBanned) return null;
  if (!prefs.enabled) return null;
  if (isMutedNow(recipient, now)) return null;

  let reason: ChatPushReason;
  if (chat.isGroup) {
    const mentioned = mentionsUser(input.text, recipient.username);
    if (prefs.groupMode === "off") return null;
    if (prefs.groupMode === "mentions" && !mentioned) return null;
    reason = mentioned ? "mention" : "group";
  } else {
    if (!prefs.dms) return null;
    reason = "dm";
  }

  const anonymousChat = input.isAnonymous || chat.type === "ANONYMOUS";
  // Groups hide who's who from other members, so a group alert never names the sender.
  const title = chat.isGroup ? shorten(chat.name || "Your group", 60) : anonymousChat ? "Anonymous message" : shorten(input.senderName || "New message", 60);
  const content = input.text.trim() ? shorten(input.text, CHAT_PUSH_LIMITS.previewChars) : input.hasFile ? "Shared a file" : "New message";
  let body = prefs.preview ? content : "New message";
  if (reason === "mention") body = prefs.preview ? `You were mentioned: ${content}` : "You were mentioned";

  return {
    reason,
    title,
    body,
    url: `/?chat=${encodeURIComponent(chat.id)}`,
    // Same tag as the in-page alert, so a chat shows one alert on the phone, replaced by the newest.
    tag: chat.id,
    urgency: reason === "group" ? "normal" : "high",
  };
}
