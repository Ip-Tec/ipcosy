"use client";
import { PremiumView } from "@/components/premium/premium-view";

if (typeof window !== "undefined" && !(window as unknown as { __mock?: boolean }).__mock) {
  (window as unknown as { __mock?: boolean }).__mock = true;
  const p = new URLSearchParams(location.search);
  const state = p.get("state") || "out";
  if (p.get("theme") === "dark") localStorage.setItem("theme", "dark");
  const real = window.fetch.bind(window);
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/auth/session")) return json(state === "out" ? {} : { user: { name: "Test User", email: "test@example.com" }, expires: "2099-01-01T00:00:00.000Z" });
    if (url.includes("/api/admin/config")) return json({ premiumPrice: 450 });
    if (url.includes("/api/user/status")) return json({ email: "test@example.com", isPremium: state === "premium" });
    if (url.includes("/api/payment/verify")) return json({ paid: true, reference: "TEST123" });
    return real(input, init);
  };
}

export function MockPremium() {
  return <PremiumView />;
}
