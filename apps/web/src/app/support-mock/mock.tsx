"use client";
import { useEffect, useState } from "react";
import { SessionProvider } from "next-auth/react";
import { SupportView } from "@/components/support/support-view";

const now = Date.now();
const ago = (m: number) => new Date(now - m * 60000).toISOString();
const TICKETS = [
  {
    id: "t1", subject: "I can't join my friend's group from the invite link", status: "IN_PROGRESS", createdAt: ago(300),
    message: "When I open the link it says the invite expired, but my friend made it today. The link is https://ipcosy.vercel.app/invite/ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
    responses: [
      { id: "r1", message: "Thanks for writing. Can you ask your friend to open group settings and check the link's expiry date?", isAdmin: true, createdAt: ago(240) },
      { id: "r2", message: "They set it to never expire, still not working.", isAdmin: false, createdAt: ago(200) },
      { id: "r3", message: "Found it. We fixed a bug with invite links today, please try again now.", isAdmin: true, createdAt: ago(30) },
    ],
  },
  { id: "t2", subject: "How do I change my username?", status: "RESOLVED", createdAt: ago(3000), message: "I set it wrong.", responses: [{ id: "r4", message: "On the free plan you can set it once. Premium lets you change it any time.", isAdmin: true, createdAt: ago(2900) }] },
  { id: "t3", subject: "Upload failed", status: "OPEN", createdAt: ago(10), message: "My 12 MB video won't send.", responses: [] },
];

if (typeof window !== "undefined" && !(window as unknown as { __mock?: boolean }).__mock) {
  (window as unknown as { __mock?: boolean }).__mock = true;
  const p = new URLSearchParams(location.search);
  if (p.get("theme") === "dark") localStorage.setItem("theme", "dark");
  const real = window.fetch.bind(window);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/auth/session")) return json({ user: { name: "Test User", email: "test@example.com" }, expires: "2099-01-01T00:00:00.000Z" });
    const m = url.match(/\/api\/support\/([^/?]+)/);
    if (m) return json(init?.method === "POST" ? { id: "new" } : TICKETS.find((t) => t.id === m[1]));
    if (url.includes("/api/support")) return json(p.get("state") === "empty" ? [] : TICKETS);
    return real(input, init);
  };
}

export function MockSupport() {
  const [state, setState] = useState("");
  useEffect(() => {
    const s = new URLSearchParams(location.search).get("state") || "list";
    setState(s);
    if (s === "conv") {
      const t = setInterval(() => {
        const b = document.querySelector("ul button") as HTMLButtonElement | null;
        if (b) { b.click(); clearInterval(t); }
      }, 300);
      return () => clearInterval(t);
    }
  }, []);
  if (!state) return null;
  return (
    <SessionProvider session={{ user: { name: "Test User", email: "test@example.com" }, expires: "2099-01-01T00:00:00.000Z" } as never} refetchOnWindowFocus={false}>
      <SupportView />
    </SessionProvider>
  );
}
