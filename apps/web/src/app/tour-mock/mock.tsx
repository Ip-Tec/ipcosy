"use client";
import { useEffect, useState } from "react";
import { SessionProvider } from "next-auth/react";
import { FirstRunTour } from "@/components/tour/first-run-tour";
import { HowItWorks } from "@/components/tour/how-it-works";
import { tourKey } from "@/lib/tour";

const fake = { user: { id: "mock-user", name: "Ada", email: "ada@example.com", username: "ada" }, expires: "2099-01-01T00:00:00.000Z" };

if (typeof window !== "undefined") {
  const real = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/api/auth/session")) return Promise.resolve(new Response(JSON.stringify(fake), { headers: { "Content-Type": "application/json" } }));
    return real(input, init);
  };
}

export function MockTour() {
  const [ready, setReady] = useState(false);
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const view = params.get("view") || "tour";
  const step = Number(params.get("step") || "0");
  useEffect(() => {
    localStorage.removeItem(tourKey("mock-user"));
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready || view !== "tour" || !step) return;
    let n = 0;
    const t = setInterval(() => {
      const next = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim().startsWith("Next"));
      if (next && n < step) {
        next.click();
        n++;
      } else clearInterval(t);
    }, 300);
    return () => clearInterval(t);
  }, [ready, view, step]);
  return (
    <SessionProvider session={fake as never} refetchOnWindowFocus={false}>
      {view === "guide" ? (
        <HowItWorks />
      ) : (
        <div className="h-[100dvh] bg-background">
          <div className="space-y-2 p-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 rounded-2xl bg-sidebar" />
            ))}
          </div>
          {ready && <FirstRunTour userId="mock-user" ready />}
        </div>
      )}
    </SessionProvider>
  );
}
