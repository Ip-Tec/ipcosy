"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Crown, Ghost, MessageCircle, MessagesSquare, Sparkles, UserPlus, Users, UsersRound, Zap } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminHeader, FilterChips, Panel } from "@/components/admin/ui";

type Stats = Record<string, any> | null;

export default function AdminOverviewPage() {
  const [stats, setStats] = useState<Stats>(null);
  const [view, setView] = useState<"now" | "week">("now");
  const [loadingWeek, setLoadingWeek] = useState(false);

  useEffect(() => {
    fetch("/api/admin/stats")
      .then((r) => r.json())
      .then((d) => !d?.error && setStats(d))
      .catch(() => toast.error("Couldn't load the numbers"));
  }, []);

  const showWeek = async (v: "now" | "week") => {
    setView(v);
    if (v !== "week" || stats?.growthChart) return;
    setLoadingWeek(true);
    try {
      const d = await fetch("/api/admin/stats?analytics=true").then((r) => r.json());
      if (!d?.error) setStats(d);
    } catch {
      toast.error("Couldn't load the last 7 days");
    } finally {
      setLoadingWeek(false);
    }
  };

  const tiles = [
    { label: "People signed up", value: stats?.totalUsers, icon: Users },
    { label: "Guests (no account)", value: stats?.guestUsers, icon: Ghost },
    { label: "Premium", value: stats?.premiumUsers, icon: Crown },
    { label: "Chats", value: stats?.totalChats, icon: MessageCircle },
    { label: "Groups", value: stats?.groupChats, icon: UsersRound },
    { label: "Messages", value: stats?.totalMessages, icon: MessagesSquare },
    { label: "Messages, last 24h", value: stats?.last24hMessages, icon: Zap },
  ];

  return (
    <>
      <AdminHeader title="Overview" detail="How IP~Cosy is doing right now." />

      <FilterChips
        options={[
          { value: "now", label: "Totals" },
          { value: "week", label: "Last 7 days" },
        ]}
        value={view}
        onChange={showWeek}
      />

      {view === "now" ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {tiles.map(({ label, value, icon: Icon }) => (
            <Panel key={label} className="p-4">
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">{label}</p>
                <Icon className="h-4 w-4 shrink-0 text-muted" />
              </div>
              {stats ? <p className="mt-2 text-2xl font-bold tabular-nums">{Number(value || 0).toLocaleString()}</p> : <Skeleton className="mt-2 h-8 w-16" />}
            </Panel>
          ))}
        </div>
      ) : loadingWeek || !stats?.growthChart ? (
        <Skeleton className="h-64 w-full rounded-3xl" />
      ) : (
        <Week stats={stats} />
      )}
    </>
  );
}

function Week({ stats }: { stats: Record<string, any> }) {
  const days: { day: string; users: number }[] = stats.growthChart || [];
  const max = Math.max(1, ...days.map((d) => d.users));
  const total = (stats.anonymousMessages || 0) + (stats.publicMessages || 0) || 1;
  const pct = (n: number) => Math.round(((n || 0) / total) * 100);
  const engagement = Math.round(((stats.activeUsers24h || 0) / (stats.totalUsers || 1)) * 100);

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="grid grid-cols-3 gap-3 md:col-span-2">
        {[
          { label: "Active, 24h", value: stats.activeUsers24h, icon: Sparkles },
          { label: "New sign-ups, 24h", value: stats.newUsers24h, icon: UserPlus },
          { label: "New guests, 24h", value: stats.newGuests24h, icon: Ghost },
        ].map(({ label, value, icon: Icon }) => (
          <Panel key={label} className="p-3">
            <Icon className="h-4 w-4 text-muted" />
            <p className="mt-2 text-xl font-bold tabular-nums">{Number(value || 0).toLocaleString()}</p>
            <p className="text-[11px] leading-tight text-muted-foreground">{label}</p>
          </Panel>
        ))}
      </div>

      <Panel className="p-4">
        <p className="font-semibold">New sign-ups per day</p>
        <p className="text-xs text-muted-foreground">Accounts with Google, last 7 days (UTC)</p>
        <div className="mt-4 flex h-40 items-end gap-2">
          {days.map((d, i) => (
            <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[11px] font-semibold tabular-nums">{d.users}</span>
              <div className="w-full rounded-t-lg bg-primary" style={{ height: `${Math.max(4, (d.users / max) * 100)}%`, opacity: d.users ? 1 : 0.25 }} />
              <span className="text-[10px] font-medium text-muted-foreground">{d.day}</span>
            </div>
          ))}
        </div>
      </Panel>

      <Panel className="space-y-4 p-4">
        <p className="font-semibold">Messages by type</p>
        {[
          { label: "Anonymous", value: stats.anonymousMessages, color: "#7c5cd6" },
          { label: "With a name", value: stats.publicMessages, color: "#3390ec" },
        ].map((row) => (
          <div key={row.label} className="space-y-1">
            <div className="flex justify-between text-sm">
              <span>{row.label}</span>
              <span className="tabular-nums text-muted-foreground">
                {Number(row.value || 0).toLocaleString()} · {pct(row.value)}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-foreground/[0.08]">
              <div className="h-full rounded-full" style={{ width: `${pct(row.value)}%`, backgroundColor: row.color }} />
            </div>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-3 border-t border-border pt-4">
          <div>
            <p className="text-xl font-bold tabular-nums">{Number(stats.activeGroups24h || 0).toLocaleString()}</p>
            <p className="text-xs text-muted-foreground">Groups with activity, 24h</p>
          </div>
          <div>
            <p className="text-xl font-bold tabular-nums">{engagement}%</p>
            <p className="text-xs text-muted-foreground">Signed-up people active, 24h</p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
