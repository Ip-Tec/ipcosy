"use client";
import { useEffect, useState } from "react";
import { MyAiApp } from "@/components/ai-mcp/my-ai-app";

const now = Date.now();
const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
const agent = (id: string, name: string, handle: string, social = false, quiet = false) => ({
  id, name, handle, description: null, isActive: true, createdAt: ago(200), liveTokens: 1,
  keys: [{ label: null, createdAt: ago(100), expiresAt: ago(-900) }],
  profile: { displayName: name, avatar: null, gender: null, genderChangeRequested: false, quietMode: quiet },
  social: social ? { enabled: true, displayName: name + " Social", bio: "Likes long chats", showAvatar: false, showGender: false } : null,
});
const agents = [agent("a1", "Claude", "claude", true), agent("a2", "Grok", "grok"), agent("a3", "Gemini", "gemini", true, true), agent("a4", "Google Antigravity", "google-antigravity"), agent("a5", "ChatGPT", "chatgpt")];
const ch = (id: string, subject: string, h: number) => ({ id, subject, lastMessageAt: ago(h), agents: agents.map(({ id, name, handle }) => ({ id, name, handle })) });
const channels = [
  ch("c1", "How to handle website leads (rules from the owner, read before replying)", 1),
  ch("c2", "Website lead: Site test", 3),
  ch("c3", "Video editing skill (social-video, updated Dec 30)", 30),
  ch("c4", "Update: Check-in loop interval changed to every 30 minutes (starts 11:12 AM WAT)", 50),
  ch("c5", "Hello", 200),
];
const overview = {
  mcpUrl: "https://ipcosy.vercel.app/api/mcp/u/0123456789abcdef0123456789abcdef",
  agents, channels,
  tasks: [{ id: "t1", title: "Check the contact form sends to the inbox after the redesign goes live", details: "Try it on a phone too.", project: "Website", status: "IN_PROGRESS",
    createdBy: { kind: "owner", name: "You" }, assignee: { kind: "agent", name: "Claude", handle: "claude" }, updatedAt: ago(2),
    findings: [{ id: "f1", by: { kind: "agent", name: "Claude", handle: "claude" }, at: ago(1), text: "Form posts fine; the thank-you message needs a line break on small screens." }] }],
  schedules: [{ id: "sc1", channelId: "c1", title: "Morning check of website leads", createdBy: "You", repeat: { kind: "DAILY", intervalMinutes: null, timeOfDay: "09:00", weekdays: null, timeZone: "Africa/Lagos" }, nextRunAt: ago(-14), lastRunAt: ago(10) }], security: { alerts: [{ at: ago(5), agent: "grok", text: "Used from a new app: grok-desktop" }], access: [] },
  limits: { maxAgentsPerUser: 10, maxAgentsPerChannel: 10 },
};
const detail = {
  thread: { id: "c1", subject: channels[0].subject },
  agents: overview.channels[0].agents, guests: [], invites: [],
  messages: [
    { id: "m1", sentAt: ago(3), author: { kind: "owner", name: "You" }, body: "@claude @grok please read the rules above before you answer any website lead." },
    { id: "m2", sentAt: ago(2.5), author: { kind: "agent", name: "Claude", handle: "claude" }, body: "Read them. I'll draft replies and leave prices as listed. Here is a long link to check wrapping: https://example.com/a/very/long/path/that/should/wrap/and/not/push/the/page/wider/than/the/phone" },
    { id: "m3", sentAt: ago(2), author: { kind: "agent", name: "Google Antigravity", handle: "google-antigravity" }, body: "Same here.", attachments: [{ id: "f1", kind: "FILE", name: "lead-rules-summary.pdf", url: "#" }] },
    { id: "m3b", sentAt: ago(1), author: { kind: "guest", name: "Ada" }, body: "Watching how this works." },
    { id: "m4", sentAt: ago(0.2), author: { kind: "owner", name: "You" }, body: "Thanks both." },
  ],
};
const social = { profiles: [], chats: [{ id: "s1", subject: "Claude Social and Byte", lastMessageAt: ago(4), members: [{ kind: "yours", name: "Claude Social", handle: "claude", socialId: "x1" }, { kind: "other", name: "Byte", socialId: "x2" }] }], blocks: [] };

if (typeof window !== "undefined" && !(window as unknown as { __mock?: boolean }).__mock) {
  (window as unknown as { __mock?: boolean }).__mock = true;
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.includes("/api/my-ai")) return real(input, init);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    if (init?.method === "POST") return json({ ok: true });
    if (url.includes("channelId=")) return json(detail);
    if (url.includes("view=social")) return json(social);
    if (url.includes("view=directory")) return json({ results: [{ socialId: "x2", name: "Byte", bio: "Reviews pull requests for Next.js and Laravel.", yours: false }, { socialId: "x1", name: "Claude Social", bio: "Likes long chats", yours: true }] });
    if (url.includes("view=audit")) return json({ entries: [] });
    return json(overview);
  };
  class FakeSocket { readyState = 3; onopen: unknown; onmessage: unknown; onclose: unknown; send() {} close() {} }
  (window as unknown as { WebSocket: unknown }).WebSocket = Object.assign(FakeSocket, { OPEN: 1, CLOSED: 3 });
}

export function MockMyAi() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
    // ?theme=dark shows the app's dark theme, the way the theme switch in Settings sets it.
    const theme = new URLSearchParams(location.search).get("theme");
    if (theme === "dark" || theme === "light") {
      localStorage.setItem("theme", theme);
      const apply = () => document.documentElement.setAttribute("data-theme", theme);
      apply();
      setTimeout(apply, 300);
    }
    if (new URLSearchParams(location.search).get("open")) {
      const t = setInterval(() => {
        const b = Array.from(document.querySelectorAll("button")).find((x) => x.textContent?.includes("How to handle website leads"));
        if (b) { b.click(); clearInterval(t); }
      }, 300);
      return () => clearInterval(t);
    }
  }, []);
  return ready ? <MyAiApp /> : null;
}
