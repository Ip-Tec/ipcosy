"use client";
import ClientPage from "../[username]/client-page";

if (typeof window !== "undefined" && !(window as unknown as { __mock?: boolean }).__mock) {
  (window as unknown as { __mock?: boolean }).__mock = true;
  const p = new URLSearchParams(location.search);
  if (p.get("theme") === "dark") localStorage.setItem("theme", "dark");
  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
    if (url.includes("/api/u/")) return json({ ok: true });
    return real(input, init);
  };
}

export function MockPublic() {
  return <ClientPage initialUserInfo={{ id: "u1", name: "Peter Otakhor", username: "ipeter", image: null, isPremium: false }} username="ipeter" />;
}
