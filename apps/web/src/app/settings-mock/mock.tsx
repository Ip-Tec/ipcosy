"use client";
import { SessionProvider } from "next-auth/react";
import SettingsPage from "../settings/page";

const user = { id: "u1", name: "Peter Otakhor", email: "x@example.com", username: "ipeter", isPremium: false, deletionRequestedAt: null };
if (typeof window !== "undefined" && !(window as unknown as { __mock?: boolean }).__mock) {
  (window as unknown as { __mock?: boolean }).__mock = true;
  const p = new URLSearchParams(location.search);
  if (p.get("theme") === "dark") localStorage.setItem("theme", "dark");
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    if (url.includes("/api/auth/session")) return json({ user, expires: "2099-01-01T00:00:00Z" });
    if (url.includes("/api/user/status")) return json({ ...user, deletionRequestedAt: p.get("deleting") === "1" ? new Date().toISOString() : null });
    if (url.includes("/api/support")) return json([{ status: "OPEN" }]);
    if (url.includes("/api/admin/config")) return json({ premiumPrice: 450 });
    return real(input, init);
  };
}

export function MockSettings() {
  return (
    <SessionProvider session={{ user, expires: "2099-01-01T00:00:00Z" } as never} refetchOnWindowFocus={false}>
      <SettingsPage />
    </SessionProvider>
  );
}
