"use client";

export const dynamic = "force-dynamic";

import { useSession } from "next-auth/react";
import { useState, useEffect } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { LoginPrompt } from "@/components/login-prompt";
import { MeView, type MeStats } from "@/components/me/me-view";

export default function ProfilePage() {
  const { data: session, status } = useSession();
  const [hasMounted, setHasMounted] = useState(false);
  const [origin, setOrigin] = useState("");
  const [premiumPrice, setPremiumPrice] = useState(450);
  const [dbUser, setDbUser] = useState<any>(null);
  const [stats, setStats] = useState<MeStats | null>(null);

  useEffect(() => {
    setHasMounted(true);
    setOrigin(window.location.origin);
    if (status !== "authenticated") return;

    fetch("/api/user/status")
      .then((res) => res.json())
      .then((data) => {
        if (data && !data.error) setDbUser(data);
      })
      .catch(() => {});

    fetch("/api/user/stats")
      .then((res) => res.json())
      .then((data) => {
        if (data && !data.error) setStats(data);
      })
      .catch(() => {});

    fetch("/api/admin/config")
      .then((res) => res.json())
      .then((data) => {
        if (data?.premiumPrice) setPremiumPrice(data.premiumPrice);
      })
      .catch(() => {});
  }, [session, status]);

  if (!hasMounted || status === "loading")
    return (
      <div className="flex h-[100dvh] flex-col bg-background text-foreground">
        <div className="flex items-center gap-3 border-b border-border bg-sidebar px-3 py-3">
          <Skeleton className="h-6 w-24" />
        </div>
        <div className="mx-auto w-full max-w-xl flex-1 space-y-4 p-4">
          <Skeleton className="h-48 w-full rounded-3xl" />
          <Skeleton className="h-24 w-full rounded-3xl" />
          <Skeleton className="h-40 w-full rounded-3xl" />
        </div>
      </div>
    );
  if (status === "unauthenticated") return <LoginPrompt />;

  return <MeView user={dbUser || (session?.user as any)} stats={stats} premiumPrice={premiumPrice} origin={origin} />;
}
