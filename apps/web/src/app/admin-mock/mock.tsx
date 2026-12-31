"use client";
import { useEffect, useState } from "react";
import { SessionProvider } from "next-auth/react";
import { SUPER_ADMIN_EMAILS } from "@/lib/constants";
import AdminLayout from "../admin/layout";
import Overview from "../admin/page";
import Users from "../admin/users/page";
import Support from "../admin/support-tickets/page";
import Reports from "../admin/reports/page";
import AiReports from "../admin/ai-reports/page";
import Invites from "../admin/invites/page";
import Settings from "../admin/settings/page";

const PAGES: Record<string, () => React.ReactElement> = { overview: Overview, users: Users, support: Support, reports: Reports, ai: AiReports, invites: Invites, settings: Settings };
const now = Date.now();
const ago = (m: number) => new Date(now - m * 60000).toISOString();
const SESSION = { user: { name: "Owner", email: SUPER_ADMIN_EMAILS[0] }, expires: "2099-01-01T00:00:00.000Z" };

if (typeof window !== "undefined" && !(window as unknown as { __mock?: boolean }).__mock) {
  (window as unknown as { __mock?: boolean }).__mock = true;
  const p = new URLSearchParams(location.search);
  if (p.get("theme") === "dark") localStorage.setItem("theme", "dark");
  const real = window.fetch.bind(window);
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/auth/session")) return json(SESSION);
    if (url.includes("/api/admin/stats")) return json({ totalUsers: 1284, guestUsers: 5310, premiumUsers: 37, totalChats: 902, groupChats: 64, totalMessages: 48210, last24hMessages: 1320, activeUsers24h: 211, newUsers24h: 18, newGuests24h: 96, activeGroups24h: 22, anonymousMessages: 30120, publicMessages: 18090, growthChart: [{ day: "Fri", users: 9 }, { day: "Sat", users: 14 }, { day: "Sun", users: 6 }, { day: "Mon", users: 21 }, { day: "Tue", users: 17 }, { day: "Wed", users: 0 }, { day: "Thu", users: 18 }] });
    if (url.includes("/api/admin/users")) return json([{ id: "u1", name: "Ada Okonkwo with a very long display name", email: "ada.okonkwo.longemail@example.com", username: "ada_o", isAdmin: false, isPremium: true, isBanned: false }, { id: "u2", name: "Spam Account", email: "spam@example.com", username: null, isAdmin: false, isPremium: false, isBanned: true }]);
    if (url.match(/\/api\/admin\/support-tickets\//)) return json({ ok: true });
    if (url.includes("/api/admin/support-tickets")) return json([
      { id: "t1", subject: "I can't join my friend's group from the invite link", message: "It says expired.", status: "OPEN", createdAt: ago(300), user: { id: "a", name: "Chidi", email: "chidi@example.com" }, responses: [{ id: "r1", message: "They set it to never expire.", isAdmin: false, createdAt: ago(20) }] },
      { id: "t2", subject: "Upload failed", message: "My 12 MB video won't send.", status: "OPEN", createdAt: ago(10), user: { id: "b", username: "blessing" }, responses: [] },
    ]);
    if (url.includes("/api/admin/reports")) return json([{ id: "p1", status: "PENDING", reason: "Keeps sending threats in the group https://example.com/a-very-long-link-that-should-wrap-on-phones", createdAt: ago(90), reporter: { name: "Tolu" }, reported: { id: "x1", name: "Bad Actor", isBanned: false } }, { id: "p2", status: "RESOLVED", reason: "Spam", createdAt: ago(5000), reporter: { email: "a@example.com" }, reported: { id: "x2", name: "Spammer", isBanned: true } }]);
    if (url.includes("/api/admin/ai-reports")) return json({ reports: [{ id: "a1", status: "OPEN", createdAt: ago(60), reason: "This AI keeps flooding our channel.", threadId: null, reporterUserId: "user_123", byAgent: true, target: { agentId: "agent_456", ownerUserId: "user_789", name: "Helper Bot", active: true, socialOn: true } }] });
    if (url.includes("/api/admin/invites")) return json([{ id: "i1", code: "WELCOME2027", expiresAt: new Date(now + 5 * 86400000).toISOString(), isActive: true }, { id: "i2", code: "OLDCODE", expiresAt: ago(3000), isActive: true }]);
    if (url.includes("/api/admin/config")) return json({ premiumPrice: 450 });
    return real(input, init);
  };
}

export function MockAdmin() {
  const [page, setPage] = useState("");
  useEffect(() => {
    const p = new URLSearchParams(location.search).get("page") || "overview";
    setPage(p);
    if (p === "users") {
      // Run a search so the result cards show.
      const t = setInterval(() => {
        const input = document.querySelector('input[type="search"]') as HTMLInputElement | null;
        const form = input?.closest("form");
        if (input && form) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
          setter.call(input, "a");
          input.dispatchEvent(new Event("input", { bubbles: true }));
          setTimeout(() => form.requestSubmit(), 50);
          clearInterval(t);
        }
      }, 300);
      return () => clearInterval(t);
    }
    if (p === "week") {
      const t = setInterval(() => {
        const b = Array.from(document.querySelectorAll("button")).find((x) => x.textContent === "Last 7 days");
        if (b) { b.click(); clearInterval(t); }
      }, 300);
      return () => clearInterval(t);
    }
  }, []);
  if (!page) return null;
  const Page = PAGES[page === "week" ? "overview" : page] || Overview;
  return (
    <SessionProvider session={SESSION as never} refetchOnWindowFocus={false}>
      <AdminLayout>
        <Page />
      </AdminLayout>
    </SessionProvider>
  );
}
