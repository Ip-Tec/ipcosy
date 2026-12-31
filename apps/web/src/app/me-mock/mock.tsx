"use client";
import { useEffect, useState } from "react";
import { MeView } from "@/components/me/me-view";

export function MockMe() {
  const [origin, setOrigin] = useState("");
  const [premium, setPremium] = useState(false);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    setOrigin(location.origin);
    setPremium(p.get("premium") === "1");
    if (p.get("theme") === "dark") {
      localStorage.setItem("theme", "dark");
      document.documentElement.setAttribute("data-theme", "dark");
    }
  }, []);
  const user = { name: "Peter Otakhor", username: "ipeter_the_developer", email: "x@example.com", referralCode: "IPREF123", isPremium: premium, profileViews: 128 };
  return <MeView user={user} stats={{ messagesSent: 1342, groups: 3, invited: 7, linkVisits: 128, joinedAt: "2025-03-02T00:00:00Z" }} premiumPrice={450} origin={origin} />;
}
