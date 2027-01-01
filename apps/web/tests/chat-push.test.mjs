import { test } from "node:test";
import assert from "node:assert/strict";
import { chatPushFor, cleanPrefs, cooldownFor, isMutedNow, mentionsUser, CHAT_PUSH_LIMITS } from "../src/lib/chat-push.ts";

const now = new Date("2027-01-01T15:00:00Z");
const on = { enabled: true, dms: true, groupMode: "mentions", preview: true };
const person = { userId: "u2", username: "ip_tec", isMuted: false, mutedUntil: null, notificationsEnabled: true };
const dm = { id: "c1", isGroup: false, name: null, type: "DM" };
const group = { id: "g1", isGroup: true, name: "Ip-Tec team", type: "DM" };
const base = { chat: dm, senderId: "u1", senderName: "Ada", isAnonymous: false, text: "Hello there", hasFile: false, recipient: person, prefs: on, now };

test("a direct message alerts with the sender's name and the text", () => {
  const p = chatPushFor(base);
  assert.equal(p.reason, "dm");
  assert.equal(p.title, "Ada");
  assert.equal(p.body, "Hello there");
  assert.equal(p.url, "/?chat=c1");
  assert.equal(p.tag, "c1");
  assert.equal(p.urgency, "high");
});

test("nobody is alerted for their own message, the lobby, or when alerts are off", () => {
  assert.equal(chatPushFor({ ...base, recipient: { ...person, userId: "u1" } }), null);
  assert.equal(chatPushFor({ ...base, chat: { ...dm, id: "mvp-lobby" } }), null);
  assert.equal(chatPushFor({ ...base, prefs: { ...on, enabled: false } }), null);
  assert.equal(chatPushFor({ ...base, prefs: { ...on, dms: false } }), null);
  assert.equal(chatPushFor({ ...base, recipient: { ...person, isBanned: true } }), null);
});

test("muted chats stay quiet until the mute ends", () => {
  assert.equal(chatPushFor({ ...base, recipient: { ...person, isMuted: true } }), null);
  assert.equal(chatPushFor({ ...base, recipient: { ...person, isMuted: true, mutedUntil: new Date(now.getTime() + 60_000) } }), null);
  assert.ok(chatPushFor({ ...base, recipient: { ...person, isMuted: true, mutedUntil: new Date(now.getTime() - 60_000) } }));
  assert.equal(chatPushFor({ ...base, recipient: { ...person, notificationsEnabled: false } }), null);
  assert.equal(isMutedNow({ isMuted: false, mutedUntil: null, notificationsEnabled: true }, now), false);
});

test("groups alert on mentions by default and never name the sender", () => {
  assert.equal(chatPushFor({ ...base, chat: group }), null);
  const p = chatPushFor({ ...base, chat: group, text: "ok @IP_TEC look at this" });
  assert.equal(p.reason, "mention");
  assert.equal(p.title, "Ip-Tec team");
  assert.equal(p.body, "You were mentioned: ok @IP_TEC look at this");
  assert.ok(!p.title.includes("Ada") && !p.body.includes("Ada"));
  const all = chatPushFor({ ...base, chat: group, prefs: { ...on, groupMode: "all" } });
  assert.equal(all.reason, "group");
  assert.equal(all.urgency, "normal");
  assert.equal(chatPushFor({ ...base, chat: group, text: "@ip_tec", prefs: { ...on, groupMode: "off" } }), null);
});

test("mentions match whole usernames only", () => {
  assert.equal(mentionsUser("hi @ip_tec!", "ip_tec"), true);
  assert.equal(mentionsUser("@ip_tec", "ip_tec"), true);
  assert.equal(mentionsUser("hi @ip_tec2", "ip_tec"), false);
  assert.equal(mentionsUser("mail me at me@ip_tec", "ip_tec"), false);
  assert.equal(mentionsUser("hi @ip_tec", null), false);
  assert.equal(mentionsUser("hi @a.b", "a.b"), false);
});

test("anonymous messages, files and hidden previews", () => {
  assert.equal(chatPushFor({ ...base, isAnonymous: true }).title, "Anonymous message");
  assert.equal(chatPushFor({ ...base, chat: { ...dm, type: "ANONYMOUS" } }).title, "Anonymous message");
  assert.equal(chatPushFor({ ...base, text: "", hasFile: true }).body, "Shared a file");
  assert.equal(chatPushFor({ ...base, prefs: { ...on, preview: false } }).body, "New message");
  assert.equal(chatPushFor({ ...base, chat: group, text: "@ip_tec secret", prefs: { ...on, preview: false } }).body, "You were mentioned");
});

test("long text is cut, hidden characters are dropped", () => {
  const p = chatPushFor({ ...base, text: "x".repeat(500), senderName: "Ada\u202Emoc.evil" });
  assert.equal(p.body.length, CHAT_PUSH_LIMITS.previewChars);
  assert.ok(!p.title.includes("\u202E"));
});

test("cooldowns and settings clean-up", () => {
  assert.equal(cooldownFor("dm"), 60_000);
  assert.equal(cooldownFor("group"), 180_000);
  assert.equal(cooldownFor("mention"), 20_000);
  assert.deepEqual(cleanPrefs({ enabled: "yes", groupMode: "everything" }), { enabled: false, dms: true, groupMode: "mentions", preview: true });
  assert.deepEqual(cleanPrefs({ enabled: true, groupMode: "all", preview: false }), { enabled: true, dms: true, groupMode: "all", preview: false });
});
