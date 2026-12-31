"use client";
import { useEffect, useState } from "react";
import { SessionProvider } from "next-auth/react";
import { InviteCard, InviteProblem } from "@/components/chat/invite-card";

if (typeof window !== "undefined" && !(window as unknown as { __mock?: boolean }).__mock) {
  (window as unknown as { __mock?: boolean }).__mock = true;
  const p = new URLSearchParams(location.search);
  if (p.get("theme") === "dark") localStorage.setItem("theme", "dark");
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/auth/session") && p.get("state") === "in")
      return new Response(JSON.stringify({ user: { name: "Test User", email: "test@example.com" }, expires: "2099-01-01T00:00:00.000Z" }), { status: 200, headers: { "Content-Type": "application/json" } });
    if (url.includes("/api/groups/join-via-link"))
      return new Response(JSON.stringify({ error: "You are blocked from this group" }), { status: 403, headers: { "Content-Type": "application/json" } });
    return real(input, init);
  };
}

const GROUP = {
  id: "g1",
  name: "Ogidi Developers & Designers Community",
  description: "Weekly code reviews, job leads and design feedback. Rules and links: https://example.com/a-very-long-link-that-should-wrap-nicely-on-small-phones",
  membersCount: 128,
  previewMembers: ["CMA1X", "CMB2Y", "CMC3Z", "CMD4W", "CME5V"].map((u) => ({ name: u, username: u, image: null })),
  isExpired: false,
  isPublic: false,
};

export function MockInvite() {
  const [state, setState] = useState<string | null>(null);
  useEffect(() => setState(new URLSearchParams(location.search).get("state") || "out"), []);
  if (!state) return null;
  if (state === "expired") return <InviteProblem kind="expired" groupName={GROUP.name} />;
  if (state === "notfound") return <InviteProblem kind="not-found" />;
  const session = state === "in" ? { user: { name: "Test User", email: "test@example.com" }, expires: "2099-01-01T00:00:00.000Z" } : null;
  return (
    <SessionProvider session={session as never}>
      <InviteCard code="ABC123" groupInfo={{ ...GROUP, isPublic: state === "in" }} />
    </SessionProvider>
  );
}
