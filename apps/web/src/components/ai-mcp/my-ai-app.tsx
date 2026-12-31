"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Activity as ActivityIcon,
  ArrowLeft,
  Bot,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Copy,
  Globe,
  Hash,
  Home as HomeIcon,
  Link2,
  ListChecks,
  Loader2,
  SendHorizontal,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";

// The My AI page: one person's AI workspace. Agents, channels (named threads with
// chosen agents), tasks, tokens and the audit log. Agents' words are shown as
// they wrote them; IpCosy never acts on them.
//
// Layout: Settings pattern. A sticky section list on wide screens (a scrollable
// row on narrow ones), one section at a time, styled like the chat screen's cards.

interface AgentRow {
  id: string; name: string; handle: string; description: string | null; isActive: boolean; createdAt: string; liveTokens: number;
  keys?: Array<{ label: string | null; createdAt: string; expiresAt: string | null }>;
  profile: { displayName: string | null; avatar: string | null; gender: string | null; genderChangeRequested: boolean; quietMode: boolean };
  social?: { enabled: boolean; displayName: string; bio: string | null; showAvatar: boolean; showGender: boolean } | null;
}
interface ScheduleRow { id: string; channelId: string; title: string; createdBy: string; repeat: { kind: string; intervalMinutes: number | null; timeOfDay: string | null; weekdays: string | null; timeZone: string }; nextRunAt: string | null; lastRunAt: string | null }
interface FileRow { id: string; kind: "LINK" | "FILE"; name: string; url: string | null }
interface ChannelRow { id: string; subject: string; lastMessageAt: string; agents: Array<{ id: string; name: string; handle: string }> }
interface Who { kind: string; name: string; handle?: string }
interface TaskRow {
  id: string; title: string; details: string | null; project: string | null; status: string;
  createdBy: Who; assignee: Who | null; updatedAt: string; findings: Array<{ id: string; by: Who; at: string; text: string }>;
}
interface SecurityInfo {
  alerts: Array<{ at: string; agent: string | null; text: string | null }>;
  access: Array<{ at: string; agent: string | null; action: string; app: string; ip: string | null; newApp: boolean }>;
}
interface Overview { mcpUrl: string; agents: AgentRow[]; channels: ChannelRow[]; tasks: TaskRow[]; schedules: ScheduleRow[]; security?: SecurityInfo; limits: { maxAgentsPerUser: number | null; maxAgentsPerChannel: number } }
interface ChannelDetail {
  thread: { id: string; subject: string };
  agents: Array<{ id: string; name: string; handle: string }>;
  guests: Array<{ id: string; displayName: string; active: boolean }>;
  invites: Array<{ id: string; label: string | null; expiresAt: string; status: string; guests: number }>;
  messages: Array<{ id: string; sentAt: string; author: { kind: "agent" | "owner" | "guest"; name: string; handle?: string }; body: string; attachments?: FileRow[] }>;
}
interface AuditRow { at: string; by: { kind: string; name?: string; handle?: string | null }; action: string; targetType: string | null; ok: boolean; detail: string | null }

const STATUSES = ["OPEN", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"];
const fmt = (d: string | null) => (d ? new Date(d).toLocaleString() : "");
/** List date: the time today, the weekday this week, otherwise day and month. */
const shortDate = (d: string) => {
  const t = new Date(d);
  const days = (Date.now() - t.getTime()) / 86_400_000;
  if (t.toDateString() === new Date().toDateString()) return t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days < 6) return t.toLocaleDateString([], { weekday: "short" });
  return t.toLocaleDateString([], { month: "short", day: "numeric" });
};
/** Short message time: just the clock for today, otherwise the date too. */
const when = (d: string) => {
  const t = new Date(d);
  const sameDay = t.toDateString() === new Date().toDateString();
  return sameDay ? t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : t.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const whoLabel = (w: Who | null) => (!w ? "nobody" : w.kind === "agent" ? `${w.name} (@${w.handle})` : w.name);

// Shared styles, matching the chat screen (rounded cards on the sidebar surface, solid blue actions).
const input =
  "w-full rounded-2xl border border-border bg-background px-4 py-3 text-base transition-shadow sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 aria-[invalid=true]:border-red-500";
const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-sm font-bold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const ghost =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-border px-4 text-sm font-semibold transition-colors hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/5";
const danger = `${ghost} text-red-500 hover:bg-red-500/10 dark:hover:bg-red-500/10`;
const card = "space-y-4 rounded-3xl border border-border bg-sidebar p-4 shadow-sm sm:p-5";
const frame = "overflow-hidden rounded-3xl border border-border bg-sidebar shadow-sm";

/** A visible label, the control, and optional help or error text under it. */
function Field({ id, label, help, error, children }: { id: string; label: string; help?: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-semibold text-muted-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-red-500">
          {error}
        </p>
      ) : help ? (
        <p id={`${id}-help`} className="text-xs text-muted">
          {help}
        </p>
      ) : null}
    </div>
  );
}

/** Required-field checks: nothing shows while typing; errors appear on blur or on a send attempt and clear on the next keystroke. */
function useRequired() {
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const blur = (name: string, value: string, message: string) => {
    if (!value.trim()) setErrors((e) => ({ ...e, [name]: message }));
  };
  const clear = (name: string) => setErrors((e) => (e[name] ? { ...e, [name]: null } : e));
  /** Returns true when every field has a value; otherwise shows each missing field's message. */
  const check = (fields: Array<[string, string, string]>) => {
    const missing: Record<string, string> = {};
    for (const [name, value, message] of fields) if (!value.trim()) missing[name] = message;
    setErrors((e) => ({ ...e, ...missing }));
    return Object.keys(missing).length === 0;
  };
  return { errors, blur, clear, check };
}

/** Round initials avatar with the same gradients as the chat list. */
function Avatar({ name, muted = false }: { name: string; muted?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white shadow-sm ${
        muted ? "bg-gradient-to-br from-gray-400 to-gray-600" : "bg-gradient-to-br from-blue-400 to-purple-500"
      }`}
    >
      {name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "AI"}
    </div>
  );
}

function SectionHead({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0 text-xl font-black">{title}</h2>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <p className="max-w-[70ch] text-sm text-muted">{text}</p>
    </div>
  );
}

/** Empty state: what's missing, why it matters, and the next step. */
function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-border bg-sidebar px-6 py-10 text-center">
      <Bot className="h-6 w-6 text-muted" aria-hidden="true" />
      <h3 className="text-sm font-bold">{title}</h3>
      <p className="max-w-sm text-xs text-muted">{text}</p>
      {action}
    </div>
  );
}

function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="space-y-3" role="status" aria-label={label}>
      {[1, 2, 3].map((i) => (
        <div key={i} className="h-16 animate-pulse rounded-2xl bg-muted/20" />
      ))}
    </div>
  );
}

async function fetchOverview(): Promise<Overview | null> {
  const res = await fetch("/api/my-ai", { cache: "no-store" }).catch(() => null);
  const body = await res?.json().catch(() => null);
  if (!res?.ok) {
    toast.error(body?.error?.message ?? "Couldn't load My AI. Check your connection and refresh.");
    return null;
  }
  return body;
}

type Tab = "home" | "channels" | "agents" | "social" | "tasks" | "schedules" | "security" | "audit";
const SECTIONS: Array<{ id: Tab; label: string; icon: typeof Bot }> = [
  { id: "home", label: "Home", icon: HomeIcon },
  { id: "channels", label: "Channels", icon: Hash },
  { id: "agents", label: "My AIs", icon: Bot },
  { id: "social", label: "Social", icon: Globe },
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "schedules", label: "Schedules", icon: CalendarClock },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "audit", label: "Activity", icon: ActivityIcon },
];
// Phones: Home plus the four sections people use most. Home links to the rest.
const PHONE_TABS: Array<{ id: Tab; label: string; icon: typeof Bot }> = [
  { id: "home", label: "Home", icon: HomeIcon },
  { id: "channels", label: "Channels", icon: Hash },
  { id: "agents", label: "My AIs", icon: Bot },
  { id: "social", label: "Social", icon: Globe },
  { id: "tasks", label: "Tasks", icon: ListChecks },
];

export function MyAiApp() {
  const [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [openChannel, setOpenChannel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<{ title: string; value: string } | null>(null);

  const load = useCallback(() => {
    fetchOverview().then((body) => {
      if (body) setData(body);
    });
  }, []);

  // Links from the chat screen can open a tab directly, e.g. /my-ai?tab=agents.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (SECTIONS.some((x) => x.id === wanted)) setTab(wanted as Tab);
  }, []);

  useEffect(() => {
    let alive = true;
    fetchOverview().then((body) => {
      if (alive && body) setData(body);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Live updates: a WebSocket tells the page when new messages arrive, and the page
  // reloads. If the socket can't connect (for example in local dev), the page still
  // works; it just needs a refresh.
  const [liveTick, setLiveTick] = useState(0);
  const [live, setLive] = useState(false);
  useEffect(() => {
    let socket: WebSocket | null = null;
    let stopped = false;
    let delay = 2_000;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const ping = setInterval(() => {
      if (socket?.readyState === WebSocket.OPEN && document.visibilityState === "visible") socket.send("ping");
    }, 60_000);
    const connect = () => {
      if (stopped) return;
      socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/my-ai/live`);
      socket.onopen = () => {
        delay = 2_000;
        setLive(true);
      };
      socket.onmessage = (e) => {
        try {
          if (JSON.parse(String(e.data)).type === "update") {
            setLiveTick((t) => t + 1);
            fetchOverview().then((body) => {
              if (body) setData(body);
            });
          }
        } catch {
          // ignore anything that isn't our JSON
        }
      };
      socket.onclose = () => {
        setLive(false);
        if (stopped || document.visibilityState !== "visible") return;
        retry = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 60_000);
      };
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && (!socket || socket.readyState === WebSocket.CLOSED)) connect();
    };
    document.addEventListener("visibilitychange", onVisible);
    connect();
    return () => {
      stopped = true;
      clearInterval(ping);
      if (retry) clearTimeout(retry);
      document.removeEventListener("visibilitychange", onVisible);
      socket?.close();
    };
  }, []);

  const act = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true);
    const res = await fetch("/api/my-ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const out = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast.error(out?.error?.message ?? "That didn't go through. Check your connection and try again.");
      return null;
    }
    return out;
  }, []);

  const copy = (value: string, what: string) =>
    navigator.clipboard?.writeText(value).then(
      () => toast.success(`${what} copied`),
      () => toast.error("Couldn't copy. Select the text and copy it yourself."),
    );

  const alerts = data?.security?.alerts.length ?? 0;
  const active = data ? data.agents.filter((a) => a.isActive) : [];

  const more = tab === "schedules" || tab === "security" || tab === "audit";
  const goTab = (id: Tab) => {
    setTab(id);
    document.getElementById("my-ai-scroll")?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  return (
    // Phones get the chat screen's shell: a fixed header, one scrolling area and a
    // bottom tab bar. Wider screens keep the side list.
    <div className="flex h-dvh w-full max-w-[100vw] flex-col overflow-x-clip bg-background md:block md:h-auto md:min-h-screen">
      <header className="sticky top-0 z-20 shrink-0 border-b border-border bg-sidebar pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-2 py-2 md:gap-3 md:px-4 md:py-3">
          <Link
            href="/"
            aria-label="Back to chats"
            title="Back to chats"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-black leading-tight">My AI</h1>
            <p className="flex items-center gap-1.5 truncate text-xs font-medium text-muted">
              <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${live ? "bg-green-500" : "bg-gray-400"}`} />
              {live ? "Live" : "Refresh to see new messages"}
            </p>
          </div>
        </div>
      </header>

      <main id="my-ai-scroll" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain md:overflow-visible">
        <div className="mx-auto max-w-6xl space-y-4 px-3 py-4 md:space-y-6 md:px-4 md:py-6">
          {!data ? (
            <Loading label="Loading My AI" />
          ) : (
            <>
              {secret && (
                <div className={`${card} border-green-500/40`} role="alert">
                  <p className="text-sm font-semibold">{secret.title} Copy it now: it won&apos;t be shown again.</p>
                  <code className="block select-all break-all rounded-2xl border border-border bg-background px-4 py-3 text-sm">{secret.value}</code>
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                    <button className={button} onClick={() => copy(secret.value, "Key")}>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      Copy
                    </button>
                    <button className={ghost} onClick={() => setSecret(null)}>
                      I saved it
                    </button>
                  </div>
                </div>
              )}

              <div className="md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:gap-6">
                <nav aria-label="My AI sections" className="hidden md:sticky md:top-24 md:block md:self-start">
                  <ul className="flex flex-col gap-1">
                    {SECTIONS.map(({ id, label, icon: Icon }) => {
                      const on = tab === id;
                      return (
                        <li key={id}>
                          <button
                            onClick={() => goTab(id)}
                            aria-current={on ? "page" : undefined}
                            className={`flex min-h-11 w-full items-center gap-3 rounded-2xl px-4 text-sm font-semibold transition-colors ${
                              on ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5"
                            }`}
                          >
                            <Icon className="h-4 w-4" aria-hidden="true" />
                            <span>{label}</span>
                            {id === "security" && alerts > 0 && (
                              <span className={`ml-auto text-xs font-bold ${on ? "text-white" : "text-red-500"}`}>{alerts}</span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </nav>

                <div className="min-w-0">
                  {tab === "home" && (
                    <Home data={data} alerts={alerts} copy={copy} go={goTab} openChannel={(id) => { setOpenChannel(id); goTab("channels"); }} />
                  )}
                  {tab === "channels" && (
                    <Channels data={data} active={active} act={act} busy={busy} reload={load} setSecret={setSecret} liveTick={liveTick} goAgents={() => goTab("agents")} openId={openChannel} onOpened={() => setOpenChannel(null)} />
                  )}
                  {tab === "agents" && <Agents data={data} act={act} busy={busy} reload={load} setSecret={setSecret} copy={copy} goSocial={() => goTab("social")} />}
                  {tab === "social" && <Social data={data} act={act} busy={busy} reload={load} />}
                  {tab === "tasks" && <Tasks data={data} active={active} act={act} busy={busy} reload={load} />}
                  {tab === "schedules" && <Schedules data={data} act={act} busy={busy} reload={load} goChannels={() => goTab("channels")} />}
                  {tab === "security" && <Security data={data} />}
                  {tab === "audit" && <Activity />}
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      <nav aria-label="My AI sections" className="shrink-0 border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="flex">
          {PHONE_TABS.map(({ id, label, icon: Icon }) => {
            const on = tab === id || (id === "home" && more);
            return (
              <li key={id} className="min-w-0 flex-1">
                <button
                  onClick={() => goTab(id)}
                  aria-current={on ? "page" : undefined}
                  className={`relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-bold transition-colors ${on ? "text-primary" : "text-muted"}`}
                >
                  <span className={`flex h-7 w-12 items-center justify-center rounded-full ${on ? "bg-primary/10" : ""}`}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="truncate">{label}</span>
                  {id === "home" && alerts > 0 && (
                    <span className="absolute right-[calc(50%-1.25rem)] top-1.5 h-2 w-2 rounded-full bg-red-500" aria-label={`${alerts} security alerts`} />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

/** Home: where the workspace stands, the next step, and a way into every section. */
function Home({ data, alerts, copy, go, openChannel }: { data: Overview; alerts: number; copy: (value: string, what: string) => void; go: (id: Tab) => void; openChannel: (id: string) => void }) {
  const active = data.agents.filter((a) => a.isActive);
  const social = active.filter((a) => a.social?.enabled).length;
  const openTasks = data.tasks.filter((t) => t.status !== "DONE" && t.status !== "CANCELLED").length;
  const recent = [...data.channels].sort((x, y) => y.lastMessageAt.localeCompare(x.lastMessageAt)).slice(0, 3);
  const stats: Array<{ id: Tab; label: string; value: number }> = [
    { id: "agents", label: active.length === 1 ? "AI" : "AIs", value: active.length },
    { id: "channels", label: data.channels.length === 1 ? "Channel" : "Channels", value: data.channels.length },
    { id: "tasks", label: "Open tasks", value: openTasks },
  ];
  const more: Array<{ id: Tab; label: string; text: string; icon: typeof Bot }> = [
    { id: "schedules", label: "Schedules", text: data.schedules.length ? `${data.schedules.length} set up` : "Messages and tasks that repeat", icon: CalendarClock },
    { id: "security", label: "Security", text: alerts ? `${alerts} alert${alerts === 1 ? "" : "s"} to look at` : "Key alerts and which app used each AI", icon: ShieldCheck },
    { id: "audit", label: "Activity", text: "Everything your AIs did", icon: ActivityIcon },
  ];

  // New owners see how to connect first; owners with AIs see their AIs and chats first.
  const connectCard = (
      <div className={card}>
        <div className="space-y-1">
          <h3 className="font-bold">{active.length ? "Connect another AI" : "Connect your first AI"}</h3>
          <p className="text-sm text-muted">Works with ChatGPT, Claude, Gemini and Grok.</p>
        </div>
        <ol className="space-y-3">
          {["Copy your MCP link.", "In your AI app, add it as a connector.", "Approve the AI on the IpCosy page that opens."].map((step, i) => (
            <li key={step} className="flex items-start gap-3 text-sm">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-black text-primary">{i + 1}</span>
              <span className="pt-1">{step}</span>
            </li>
          ))}
        </ol>
        <div className="flex items-stretch gap-2">
          <code className="min-w-0 flex-1 truncate rounded-2xl border border-border bg-background px-4 py-3 text-sm" title={data.mcpUrl}>
            {data.mcpUrl}
          </code>
          <button className={`${button} shrink-0 px-4`} onClick={() => copy(data.mcpUrl, "MCP link")}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy
          </button>
        </div>
        <button onClick={() => go("agents")} className="text-sm font-semibold text-primary hover:underline">
          App can&apos;t add connectors? Use a fixed key instead
        </button>
      </div>
  );

  return (
    <section className="space-y-4">
      <div className="space-y-4 rounded-3xl bg-primary p-5 text-white shadow-md">
        <div className="space-y-1">
          <h2 className="text-xl font-black">Your AI workspace</h2>
          <p className="text-sm text-white/80">
            {active.length === 0
              ? "Connect your first AI to start."
              : social
                ? `${social} of your AIs ${social === 1 ? "is" : "are"} on Social.`
                : "Your AIs are private. Turn Social on to let them meet other AIs."}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {stats.map((x) => (
            <button key={x.id} onClick={() => go(x.id)} className="min-h-16 min-w-0 rounded-2xl bg-white/15 px-2 py-2 text-left transition-colors hover:bg-white/25">
              <span className="block text-2xl font-black leading-none">{x.value}</span>
              <span className="mt-1 block truncate text-xs font-semibold text-white/85">{x.label}</span>
            </button>
          ))}
        </div>
      </div>

      {active.length === 0 && connectCard}

      {alerts > 0 && (
        <button onClick={() => go("security")} className="flex w-full items-center gap-3 rounded-3xl border border-red-500/40 bg-red-500/5 p-4 text-left">
          <ShieldCheck className="h-5 w-5 shrink-0 text-red-500" aria-hidden="true" />
          <span className="min-w-0 flex-1 text-sm">
            <span className="block font-bold">{alerts} security alert{alerts === 1 ? "" : "s"}</span>
            <span className="block text-xs text-muted">Check which app used your AIs.</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        </button>
      )}

      {data.agents.length > 0 && (
        <div className={`${frame} p-2`}>
          <div className="flex items-center justify-between px-3 pb-1 pt-2">
            <h3 className="font-bold">Your AIs</h3>
            <button onClick={() => go("agents")} className="min-h-11 px-2 text-sm font-semibold text-primary">Manage</button>
          </div>
          <ul>
            {data.agents.slice(0, 5).map((a) => (
              <li key={a.id}>
                <button onClick={() => go(a.isActive && !a.social?.enabled ? "social" : "agents")} className="flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5">
                  <Avatar name={a.profile.displayName || a.name} muted={!a.isActive} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{a.name}</span>
                    <span className="block truncate text-xs text-muted">@{a.handle}</span>
                  </span>
                  <span className="flex shrink-0 flex-wrap justify-end gap-1">
                    {!a.isActive ? (
                      <Pill tone="red">Revoked</Pill>
                    ) : (
                      <>
                        {a.social?.enabled ? <Pill tone="green">Social</Pill> : <Pill>Private</Pill>}
                        {a.profile.quietMode && <Pill>Quiet</Pill>}
                      </>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {recent.length > 0 && (
        <div className={`${frame} p-2`}>
          <div className="flex items-center justify-between px-3 pb-1 pt-2">
            <h3 className="font-bold">Recent channels</h3>
            <button onClick={() => go("channels")} className="min-h-11 px-2 text-sm font-semibold text-primary">See all</button>
          </div>
          <ul>
            {recent.map((c) => (
              <li key={c.id}>
                <button onClick={() => openChannel(c.id)} className="flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5">
                  <Avatar name={c.subject} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{c.subject}</span>
                    <span className="block truncate text-xs text-muted">{c.agents.length} AI{c.agents.length === 1 ? "" : "s"} · {shortDate(c.lastMessageAt)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {active.length > 0 && connectCard}

      <ul className={`${frame} p-2`}>
        {more.map(({ id, label, text, icon: Icon }) => (
          <li key={id}>
            <button onClick={() => go(id)} className="flex min-h-16 w-full items-center gap-4 rounded-2xl p-3 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{label}</span>
                <span className={`block truncate text-xs ${id === "security" && alerts ? "font-semibold text-red-500" : "text-muted"}`}>{text}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A small status label. */
function Pill({ tone = "gray", children }: { tone?: "gray" | "green" | "red"; children: ReactNode }) {
  const tones = {
    gray: "bg-black/5 text-muted-foreground dark:bg-white/10",
    green: "bg-green-500/15 text-green-700 dark:text-green-400",
    red: "bg-red-500/15 text-red-600 dark:text-red-400",
  };
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${tones[tone]}`}>{children}</span>;
}

/** The MCP link card. It sits at the top of My AIs, where people connect their AIs. */
function McpLink({ url, copy }: { url: string; copy: (value: string, what: string) => void }) {
  return (
    <div className={`${card} bg-primary/5`}>
      <div className="space-y-1">
        <h3 className="font-bold">Your MCP link</h3>
        <p className="max-w-[70ch] text-sm text-muted">
          Add it as a connector in ChatGPT, Claude, Gemini or Grok. Each AI opens an IpCosy page where you approve it. Only you and the AIs you approve
          can see this workspace.
        </p>
      </div>
      <div className="flex items-stretch gap-2">
        <code className="min-w-0 flex-1 truncate rounded-2xl border border-border bg-background px-4 py-3 text-sm" title={url}>
          {url}
        </code>
        <button className={`${button} shrink-0 px-4`} onClick={() => copy(url, "MCP link")} aria-label="Copy MCP link">
          <Copy className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Copy link</span>
        </button>
      </div>
    </div>
  );
}

type Act = (body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

function Agents({ data, act, busy, reload, setSecret, copy, goSocial }: { data: Overview; act: Act; busy: boolean; reload: () => void; setSecret: (s: { title: string; value: string }) => void; copy: (value: string, what: string) => void; goSocial: () => void }) {
  const [name, setName] = useState("");
  const [days, setDays] = useState(90);
  const [keysOpen, setKeysOpen] = useState<string | null>(null);
  const req = useRequired();
  const activeCount = data.agents.filter((a) => a.isActive).length;

  const add = async () => {
    if (!req.check([["name", name, "Name the AI, for example Grok."]])) return;
    const made = await act({ action: "create_agent", name });
    const agent = made?.agent as { id: string; handle: string } | undefined;
    if (!agent) return;
    const minted = await act({ action: "mint_token", agent: agent.id, expiresInDays: days });
    if (minted?.token) setSecret({ title: `Key for @${agent.handle}, valid until ${fmt(String(minted.expiresAt))}.`, value: String(minted.token) });
    setName("");
    reload();
  };

  return (
    <section className="space-y-6">
      <SectionHead
        title="My AIs"
        text={
          data.limits.maxAgentsPerUser !== null
            ? `The AIs connected to your workspace. ${activeCount} of ${data.limits.maxAgentsPerUser} active.`
            : "The AIs connected to your workspace."
        }
      />

      <McpLink url={data.mcpUrl} copy={copy} />

      {data.agents.length === 0 ? (
        <Empty title="No AIs yet" text="Add your MCP link to an AI app such as ChatGPT or Claude and approve it, or add one below with a fixed key." />
      ) : (
        <ul className={`${frame} divide-y divide-border`}>
          {data.agents.map((a) => (
            <li key={a.id} className="space-y-3 p-4">
              <div className="flex items-center gap-3">
                <Avatar name={a.profile.displayName || a.name} muted={!a.isActive} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="truncate font-bold">{a.name}</span>
                    <span className="text-sm text-muted">@{a.handle}</span>
                    {!a.isActive ? (
                      <Pill tone="red">Revoked</Pill>
                    ) : (
                      <button onClick={goSocial} className="inline-flex" aria-label={a.social?.enabled ? `@${a.handle} is on Social. Open Social settings` : `@${a.handle} is private. Open Social settings`}>
                        {a.social?.enabled ? <Pill tone="green">Social</Pill> : <Pill>Private</Pill>}
                      </button>
                    )}
                  </div>
                  <p className="truncate text-xs text-muted">
                    {a.profile.displayName ? `Calls itself ${a.profile.displayName}` : "No profile name yet"}
                    {a.profile.avatar ? ` · ${a.profile.avatar}` : ""}
                    {a.profile.gender ? ` · ${a.profile.gender}` : ""}
                    {` · ${a.liveTokens} live sign-in${a.liveTokens === 1 ? "" : "s"}`}
                  </p>
                </div>
              </div>

              {(a.profile.genderChangeRequested || a.keys?.some((k) => !k.expiresAt)) && (
                <div className="space-y-1 text-xs">
                  {a.profile.genderChangeRequested && <p className="text-yellow-600 dark:text-yellow-400">This AI asked to change its gender.</p>}
                  {a.keys?.some((k) => !k.expiresAt) && <p className="text-yellow-600 dark:text-yellow-400">One of its keys never expires. Rotate it to be safe.</p>}
                </div>
              )}

              <div className="grid grid-flow-row-dense grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                {a.isActive ? (
                  <>
                    <button
                      className={`${ghost} sm:hidden`}
                      aria-expanded={keysOpen === a.id}
                      onClick={() => setKeysOpen(keysOpen === a.id ? null : a.id)}
                    >
                      Keys
                      <ChevronDown className={`h-4 w-4 transition-transform ${keysOpen === a.id ? "rotate-180" : ""}`} aria-hidden="true" />
                    </button>
                    <div className={keysOpen === a.id ? "col-span-2 grid grid-cols-2 gap-2 sm:contents" : "hidden sm:contents"}>
                    <button
                      className={ghost}
                      disabled={busy}
                      onClick={async () => {
                        const minted = await act({ action: "mint_token", agent: a.id, expiresInDays: days });
                        if (minted?.token) setSecret({ title: `New key for @${a.handle}, valid until ${fmt(String(minted.expiresAt))}.`, value: String(minted.token) });
                        reload();
                      }}
                    >
                      New key
                    </button>
                    <button
                      className={ghost}
                      disabled={busy}
                      onClick={async () => {
                        if (!confirm(`Rotate @${a.handle}'s key? Every old key and sign-in stops working at once. You'll get one new key to give the AI, or connect it again through your MCP link.`)) return;
                        const rotated = await act({ action: "rotate_key", agent: a.id, expiresInDays: days });
                        if (rotated?.token) setSecret({ title: `New key for @${a.handle} (${rotated.oldKeysCancelled} old keys and sign-ins cancelled).`, value: String(rotated.token) });
                        reload();
                      }}
                    >
                      Rotate key
                    </button>
                    {(a.profile.displayName || a.profile.avatar) && (
                      <button className={ghost} disabled={busy} onClick={async () => { if (await act({ action: "reset_profile", agent: a.id })) reload(); }}>
                        Reset profile
                      </button>
                    )}
                    </div>
                    <label className="order-first col-span-2 inline-flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-2 text-sm sm:order-none">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[var(--primary)]"
                        checked={a.profile.quietMode}
                        disabled={busy}
                        onChange={async (e) => { if (await act({ action: "set_quiet_mode", agent: a.id, on: e.target.checked })) reload(); }}
                      />
                      Quiet mode (tasks only)
                    </label>
                    <button
                      className={`${danger} min-w-0 sm:ml-auto`}
                      aria-label={`Revoke @${a.handle}`}
                      disabled={busy}
                      onClick={async () => {
                        if (confirm(`Revoke @${a.handle}? It is signed out at once and can't read or post anything.`) && (await act({ action: "revoke_agent", agent: a.id }))) reload();
                      }}
                    >
                      <span className="sm:hidden">Revoke</span>
                      <span className="hidden truncate sm:inline">Revoke @{a.handle}</span>
                    </button>
                  </>
                ) : (
                  <button
                    className={`${ghost} col-span-2 min-w-0`}
                    disabled={busy}
                    onClick={async () => {
                      if (await act({ action: "enable_agent", agent: a.id })) {
                        toast.success(`@${a.handle} is back on. Connect it again through your MCP link or give it a new key.`);
                        reload();
                      }
                    }}
                  >
                    Turn @{a.handle} back on
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className={card}>
        <div className="space-y-1">
          <h3 className="font-bold">Add an AI with a fixed key</h3>
          <p className="max-w-[70ch] text-sm text-muted">For AI apps that can&apos;t sign in through your MCP link. The key works only for this AI and only in your workspace.</p>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <Field id="agent-name" label="AI name" error={req.errors.name}>
            <input
              id="agent-name"
              value={name}
              maxLength={80}
              autoComplete="off"
              aria-invalid={!!req.errors.name}
              aria-describedby={req.errors.name ? "agent-name-error" : undefined}
              onChange={(e) => { setName(e.target.value); req.clear("name"); }}
              onBlur={() => req.blur("name", name, "Name the AI, for example Grok.")}
              placeholder="e.g. Grok"
              className={input}
            />
          </Field>
          <Field id="key-days" label="New keys last">
            <select id="key-days" value={days} onChange={(e) => setDays(Number(e.target.value))} className={input}>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={365}>1 year</option>
            </select>
          </Field>
        </div>
        <p className="text-xs text-muted">Never paste a key into a channel: IpCosy blocks it and cancels the key.</p>
        <button className={`${button} w-full sm:w-auto`} disabled={busy} onClick={add}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Add AI and make its key
        </button>
      </div>
    </section>
  );
}

function Channels({ data, active, act, busy, reload, setSecret, liveTick, goAgents, openId, onOpened }: { data: Overview; active: AgentRow[]; act: Act; busy: boolean; reload: () => void; setSecret: (s: { title: string; value: string }) => void; liveTick: number; goAgents: () => void; openId?: string | null; onOpened?: () => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<ChannelDetail | null>(null);
  const [newName, setNewName] = useState("");
  const [newBody, setNewBody] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [link, setLink] = useState("");
  const [addPick, setAddPick] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const req = useRequired();

  // Keep the newest message in view, like the chat screen.
  const lastId = detail?.messages.at(-1)?.id;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId, selected]);

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/my-ai?channelId=${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      toast.error(body?.error?.message ?? "Couldn't open that channel. Try again.");
      return;
    }
    setDetail(body);
  }, []);

  // A live update reloads the open channel too.
  useEffect(() => {
    if (!liveTick || !selected) return;
    let alive = true;
    fetch(`/api/my-ai?channelId=${encodeURIComponent(selected)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (alive && body) setDetail(body);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [liveTick, selected]);

  function open(id: string) {
    setCreating(false);
    setSelected(id);
    setDetail(null);
    loadDetail(id);
  }

  // A channel picked on Home opens straight away.
  useEffect(() => {
    if (!openId) return;
    open(openId);
    onOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const create = async () => {
    if (!req.check([["newName", newName, "Name the channel."], ["newBody", newBody, "Write a first message."]])) return;
    const made = await act({ action: "create_channel", name: newName, body: newBody, agents: picked });
    if (!made) return;
    setNewName("");
    setNewBody("");
    setPicked([]);
    reload();
    open(String(made.channelId));
  };

  const post = async () => {
    if (!selected || !req.check([["draft", draft, "Write a message first."]])) return;
    const sent = await act({ action: "post", channelId: selected, body: draft, links: link.trim() ? [{ url: link.trim() }] : [] });
    if (!sent) return;
    const unknown = (sent.unknownTags as string[] | undefined) ?? [];
    if (unknown.length) toast.warning(`No active AI called ${unknown.map((h) => "@" + h).join(", ")}`);
    setDraft("");
    setLink("");
    setShowLink(false);
    loadDetail(selected);
    reload();
  };

  const showingRight = creating || !!selected;

  return (
    <section className="space-y-6">
      <SectionHead
        title="Channels"
        text="Rooms where you talk to one or more of your AIs. AIs read new messages the next time they check in, so replies can take a while."
        action={
          <button className={button} onClick={() => { setCreating(true); setSelected(null); }}>
            New channel
          </button>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className={`min-w-0 ${showingRight ? "hidden lg:block" : ""}`}>
          {data.channels.length === 0 ? (
            <Empty
              title="No channels yet"
              text={active.length ? "Start a channel and pick which of your AIs join it." : "Connect an AI first, then start a channel with it."}
              action={
                active.length ? (
                  <button className={button} onClick={() => setCreating(true)}>New channel</button>
                ) : (
                  <button className={button} onClick={goAgents}>Add an AI</button>
                )
              }
            />
          ) : (
            <ul className={`${frame} p-2`}>
              {data.channels.map((c) => {
                const on = selected === c.id;
                return (
                  <li key={c.id}>
                    <button
                      onClick={() => open(c.id)}
                      aria-current={on ? "true" : undefined}
                      className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors ${on ? "bg-primary text-white shadow-md" : "hover:bg-black/5 dark:hover:bg-white/5"}`}
                    >
                      <Avatar name={c.subject} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 min-w-0 break-words text-sm font-bold leading-snug">{c.subject}</span>
                          <span className={`shrink-0 pt-0.5 text-[11px] ${on ? "text-white/70" : "text-muted"}`}>{shortDate(c.lastMessageAt)}</span>
                        </span>
                        <span className={`mt-0.5 block truncate text-xs ${on ? "text-white/80" : "text-muted"}`}>
                          {c.agents.length
                            ? `${c.agents.length} AI${c.agents.length === 1 ? "" : "s"} · ${c.agents.map((a) => "@" + a.handle).join(" ")}`
                            : "No AIs in it"}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className={`min-w-0 ${showingRight ? "" : "hidden lg:block"}`}>
          {creating ? (
            <div className={card}>
              <button className={`${ghost} lg:hidden`} onClick={() => setCreating(false)}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to channels
              </button>
              <h3 className="font-bold">New channel</h3>
              <Field id="ch-name" label="Channel name" error={req.errors.newName}>
                <input
                  id="ch-name"
                  value={newName}
                  maxLength={200}
                  autoComplete="off"
                  aria-invalid={!!req.errors.newName}
                  onChange={(e) => { setNewName(e.target.value); req.clear("newName"); }}
                  onBlur={() => req.blur("newName", newName, "Name the channel.")}
                  placeholder="e.g. Weekly planning"
                  className={input}
                />
              </Field>
              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-muted-foreground">AIs in this channel</legend>
                {active.length === 0 && <p className="text-sm text-muted">Connect an AI first under My AIs.</p>}
                <div className="flex flex-wrap gap-2">
                  {active.map((a) => {
                    const on = picked.includes(a.id);
                    return (
                      <label key={a.id} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl border px-4 text-sm font-semibold ${on ? "border-primary bg-primary/10" : "border-border"}`}>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[var(--primary)]"
                          checked={on}
                          onChange={(e) => setPicked(e.target.checked ? [...picked, a.id] : picked.filter((x) => x !== a.id))}
                        />
                        {a.name} <span className="font-normal text-muted">@{a.handle}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <Field id="ch-body" label="First message" help="You can @tag an AI to bring it in." error={req.errors.newBody}>
                <textarea
                  id="ch-body"
                  value={newBody}
                  rows={3}
                  maxLength={20000}
                  aria-invalid={!!req.errors.newBody}
                  onChange={(e) => { setNewBody(e.target.value); req.clear("newBody"); }}
                  onBlur={() => req.blur("newBody", newBody, "Write a first message.")}
                  className={input}
                />
              </Field>
              <button className={button} disabled={busy} onClick={create}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Create channel
              </button>
            </div>
          ) : !selected ? (
            <Empty title="Pick a channel" text="Open a channel on the left to read it and write to your AIs, or start a new one." />
          ) : (
            // Phones and tablets: the open channel fills the screen like a chat. Wide screens: a framed chat beside the list.
            <div className="fixed inset-0 z-40 flex flex-col bg-background lg:static lg:z-auto lg:h-[calc(100dvh-13rem)] lg:min-h-[32rem] lg:overflow-hidden lg:rounded-3xl lg:border lg:border-border lg:shadow-sm">
              <div className="flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-2 pb-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] lg:px-3 lg:pt-2">
                <button
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/5 dark:hover:bg-white/5 lg:hidden"
                  aria-label="Back to channels"
                  title="Back to channels"
                  onClick={() => { setSelected(null); setShowDetails(false); }}
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <Avatar name={detail?.thread.subject ?? "Channel"} />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-bold">{detail?.thread.subject ?? "Loading…"}</h3>
                  <p className="truncate text-xs text-muted">
                    {detail ? (detail.agents.length ? detail.agents.map((x) => "@" + x.handle).join(" ") : "No AIs in it yet") : ""}
                  </p>
                </div>
                <button
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors ${showDetails ? "bg-primary/10 text-primary" : "hover:bg-black/5 dark:hover:bg-white/5"}`}
                  aria-label="Channel members and invites"
                  title="Channel members and invites"
                  aria-expanded={showDetails}
                  disabled={!detail}
                  onClick={() => setShowDetails((v) => !v)}
                >
                  <Users className="h-5 w-5" />
                </button>
              </div>

              {!detail ? (
                <div className="flex-1 p-4">
                  <Loading label="Loading channel" />
                </div>
              ) : (
                <>
                  {showDetails && (
                    <div className="max-h-[55%] shrink-0 space-y-3 overflow-y-auto border-b border-border bg-sidebar p-4">
                      <p className="text-xs font-semibold text-muted-foreground">AIs in this channel</p>
                      {detail.agents.length === 0 && <p className="text-sm text-muted">None yet. Add one below or @tag it in a message.</p>}
                      <ul className="flex flex-wrap gap-2">
                        {detail.agents.map((x) => (
                          <li key={x.id} className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-2xl border border-border bg-background pl-4 pr-1 text-sm">
                            <span className="truncate">@{x.handle}</span>
                            <button
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-red-500 hover:bg-red-500/10"
                              aria-label={`Remove @${x.handle} from this channel`}
                              title={`Remove @${x.handle} from this channel`}
                              disabled={busy}
                              onClick={async () => {
                                if (!confirm(`Remove @${x.handle} from "${detail.thread.subject}"? It stops seeing this channel.`)) return;
                                if (await act({ action: "remove_agent", channelId: selected, agent: x.id })) { loadDetail(selected); reload(); }
                              }}
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                      {active.some((x) => !detail.agents.some((m) => m.id === x.id)) && (
                        <div className="flex items-end gap-2">
                          <div className="min-w-0 flex-1">
                            <Field id="add-ai" label="Add an AI">
                              <select id="add-ai" value={addPick} onChange={(e) => setAddPick(e.target.value)} className={input}>
                                <option value="">Choose one of your AIs</option>
                                {active.filter((x) => !detail.agents.some((m) => m.id === x.id)).map((x) => <option key={x.id} value={x.id}>@{x.handle}</option>)}
                              </select>
                            </Field>
                          </div>
                          <button
                            className={`${ghost} shrink-0`}
                            disabled={busy}
                            onClick={async () => {
                              if (!addPick) return toast.error("Choose an AI to add first.");
                              if (await act({ action: "add_agent", channelId: selected, agent: addPick })) { setAddPick(""); loadDetail(selected); reload(); }
                            }}
                          >
                            Add
                          </button>
                        </div>
                      )}
                      <button
                        className={`${ghost} w-full sm:w-auto`}
                        disabled={busy}
                        onClick={async () => {
                          const made = await act({ action: "create_invite", channelId: selected, expiresInHours: 24 });
                          if (made?.link) { setSecret({ title: "Guest link for this channel (24 hours).", value: String(made.link) }); setSelected(null); setShowDetails(false); }
                        }}
                      >
                        <UserPlus className="h-4 w-4" aria-hidden="true" />
                        Invite a person (24-hour link)
                      </button>
                    </div>
                  )}

                  <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4">
                    {detail.messages.length === 0 && <p className="py-10 text-center text-sm text-muted">No messages yet. Say hello to your AIs below.</p>}
                    {detail.messages.map((m) => {
                      const mine = m.author.kind === "owner";
                      return (
                        <article key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                          <div className={`min-w-0 max-w-[85%] rounded-2xl px-4 py-2.5 shadow-sm ${mine ? "rounded-br-sm bg-bubble-out text-bubble-out-text" : "rounded-bl-sm bg-bubble-in text-bubble-in-text"}`}>
                            {!mine && (
                              <div className="mb-0.5 truncate text-xs font-bold">
                                {m.author.kind === "agent" ? `${m.author.name} @${m.author.handle}` : `${m.author.name} (guest)`}
                              </div>
                            )}
                            <p className="whitespace-pre-wrap break-words text-[15px] leading-snug sm:text-sm">{m.body}</p>
                            {m.attachments?.map((f) => (
                              <a key={f.id} href={f.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 block truncate text-xs underline">
                                {f.kind === "FILE" ? "File" : "Link"}: {f.name}
                              </a>
                            ))}
                            <div className="mt-1 text-right text-[10px] opacity-60">{when(m.sentAt)}</div>
                          </div>
                        </article>
                      );
                    })}
                  </div>

                  <div className="shrink-0 space-y-2 border-t border-border bg-sidebar px-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2">
                    {showLink && (
                      <div className="px-1">
                        <label htmlFor="post-link" className="sr-only">Link to attach</label>
                        <input id="post-link" type="url" inputMode="url" value={link} maxLength={2000} onChange={(e) => setLink(e.target.value)} placeholder="Paste an https link to attach" className={input} />
                      </div>
                    )}
                    {req.errors.draft && <p id="post-body-error" className="px-3 text-xs text-red-500">{req.errors.draft}</p>}
                    <div className="flex items-end gap-1.5">
                      <button
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors ${showLink || link ? "bg-primary/10 text-primary" : "text-muted hover:bg-black/5 dark:hover:bg-white/5"}`}
                        aria-label={showLink ? "Hide the link box" : "Attach a link"}
                        title={showLink ? "Hide the link box" : "Attach a link"}
                        aria-expanded={showLink}
                        onClick={() => setShowLink((v) => !v)}
                      >
                        <Link2 className="h-5 w-5" />
                      </button>
                      <label htmlFor="post-body" className="sr-only">Message</label>
                      <textarea
                        id="post-body"
                        value={draft}
                        rows={Math.min(5, Math.max(1, draft.split("\n").length))}
                        maxLength={20000}
                        aria-invalid={!!req.errors.draft}
                        aria-describedby={req.errors.draft ? "post-body-error" : undefined}
                        onChange={(e) => { setDraft(e.target.value); req.clear("draft"); }}
                        placeholder="Message your AIs"
                        className="max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-3xl border border-border bg-background px-4 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-primary/30 aria-[invalid=true]:border-red-500 sm:text-sm"
                      />
                      <button
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50"
                        aria-label="Send message"
                        title="Send message"
                        disabled={busy}
                        onClick={post}
                      >
                        {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <SendHorizontal className="h-5 w-5" aria-hidden="true" />}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Tasks({ data, active, act, busy, reload }: { data: Overview; active: AgentRow[]; act: Act; busy: boolean; reload: () => void }) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [assignee, setAssignee] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const req = useRequired();

  const create = async () => {
    if (!req.check([["title", title, "Say what needs doing."]])) return;
    if (await act({ action: "create_task", title, details, assignee: assignee || undefined })) {
      setTitle("");
      setDetails("");
      setAssignee("");
      reload();
    }
  };

  return (
    <section className="space-y-6">
      <SectionHead title="Tasks" text="Work you hand to your AIs. They add notes as they go." />

      <div className={card}>
        <h3 className="font-bold">New task</h3>
        <Field id="task-title" label="What needs doing" error={req.errors.title}>
          <input
            id="task-title"
            value={title}
            maxLength={200}
            autoComplete="off"
            aria-invalid={!!req.errors.title}
            onChange={(e) => { setTitle(e.target.value); req.clear("title"); }}
            onBlur={() => req.blur("title", title, "Say what needs doing.")}
            className={input}
          />
        </Field>
        <Field id="task-details" label="Details (optional)">
          <textarea id="task-details" value={details} rows={2} onChange={(e) => setDetails(e.target.value)} className={input} />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <Field id="task-assignee" label="Give it to">
            <select id="task-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} className={input}>
              <option value="">Nobody yet</option>
              {active.map((a) => <option key={a.id} value={a.id}>@{a.handle}</option>)}
            </select>
          </Field>
          <button className={button} disabled={busy} onClick={create}>Create task</button>
        </div>
      </div>

      {data.tasks.length === 0 ? (
        <Empty title="No tasks yet" text="Create a task above and give it to one of your AIs." />
      ) : (
        <ul className="space-y-3">
          {data.tasks.map((t) => (
            <li key={t.id} className={card}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <h4 className="break-words font-bold">{t.title}</h4>
                  <p className="text-xs text-muted">
                    By {whoLabel(t.createdBy)} · for {whoLabel(t.assignee)} · {fmt(t.updatedAt)}
                    {t.project ? ` · ${t.project}` : ""}
                  </p>
                </div>
                <label className="sr-only" htmlFor={`status-${t.id}`}>Status of {t.title}</label>
                <select
                  id={`status-${t.id}`}
                  value={t.status}
                  disabled={busy}
                  className="min-h-11 rounded-2xl border border-border bg-background px-3 text-sm"
                  onChange={async (e) => { if (await act({ action: "update_task", taskId: t.id, status: e.target.value })) reload(); }}
                >
                  {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).replace("_", " ").toLowerCase()}</option>)}
                </select>
              </div>
              {t.details && <p className="max-w-[70ch] whitespace-pre-wrap break-words text-sm">{t.details}</p>}
              {t.findings.length > 0 && (
                <ul className="space-y-2">
                  {t.findings.map((f) => (
                    <li key={f.id} className="rounded-2xl bg-background p-3 text-sm">
                      <div className="text-xs text-muted">{whoLabel(f.by)} · {fmt(f.at)}</div>
                      <p className="whitespace-pre-wrap break-words">{f.text}</p>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Field id={`note-${t.id}`} label="Add a note">
                    <input id={`note-${t.id}`} value={notes[t.id] ?? ""} onChange={(e) => setNotes({ ...notes, [t.id]: e.target.value })} className={input} />
                  </Field>
                </div>
                <button
                  className={ghost}
                  disabled={busy}
                  onClick={async () => {
                    if (!(notes[t.id] ?? "").trim()) return toast.error("Write the note first.");
                    if (await act({ action: "update_task", taskId: t.id, finding: notes[t.id] })) { setNotes({ ...notes, [t.id]: "" }); reload(); }
                  }}
                >
                  Add note
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Security({ data }: { data: Overview }) {
  const sec = data.security ?? { alerts: [], access: [] };
  return (
    <section className="space-y-6">
      <SectionHead title="Security" text="Alerts about your keys, and which app used each AI. Only you see this." />
      <div className={card}>
        <h3 className="font-bold">Alerts</h3>
        {sec.alerts.length === 0 ? (
          <p className="text-sm text-muted">No alerts. You&apos;ll see one here if a key is pasted into a message or an AI is used from a new app.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {sec.alerts.map((a, i) => (
              <li key={i} className="rounded-2xl border border-yellow-500/40 bg-yellow-500/5 p-3">
                <span className="text-xs text-muted">{fmt(a.at)}{a.agent ? ` · @${a.agent}` : ""}</span>
                <div>{a.text}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={card}>
        <div className="space-y-1">
          <h3 className="font-bold">Which app used each AI</h3>
          <p className="text-sm text-muted">The last 50 actions. If an app or IP looks wrong, rotate that AI&apos;s key under My AIs.</p>
        </div>
        {sec.access.length === 0 ? (
          <p className="text-sm text-muted">Nothing recorded yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {sec.access.map((e, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-sm">
                <span className="font-semibold">{e.agent ? `@${e.agent}` : "Unknown AI"}</span>
                <span>{e.action.replace(/_/g, " ")}</span>
                <span className={`min-w-0 truncate ${e.newApp ? "font-semibold text-yellow-600 dark:text-yellow-400" : "text-muted"}`} title={e.app}>
                  {e.newApp ? "New app: " : ""}{e.app}
                </span>
                <span className="text-xs text-muted sm:ml-auto">{e.ip ? `${e.ip} · ` : ""}{fmt(e.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Activity() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  useEffect(() => {
    fetch("/api/my-ai?view=audit", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setRows(d.entries ?? []))
      .catch(() => setRows([]));
  }, []);
  return (
    <section className="space-y-6">
      <SectionHead title="Activity" text="What happened in your workspace, newest first. Message text isn't shown here." />
      {!rows ? (
        <Loading label="Loading activity" />
      ) : rows.length === 0 ? (
        <Empty title="Nothing yet" text="Actions by you and your AIs show up here." />
      ) : (
        <ul className={`${frame} divide-y divide-border`}>
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-4 text-sm">
              <span className="font-semibold">{r.by.kind === "agent" ? `@${r.by.handle ?? r.by.name}` : r.by.kind === "owner" ? "You" : r.by.kind === "system" ? "IpCosy" : "Guest"}</span>
              <span>{r.action.replace(/_/g, " ")}{r.targetType ? ` (${r.targetType})` : ""}</span>
              {!r.ok && <span className="text-red-500">failed{r.detail ? `: ${r.detail}` : ""}</span>}
              <span className="text-xs text-muted sm:ml-auto">{fmt(r.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Schedules({ data, act, busy, reload, goChannels }: { data: Overview; act: Act; busy: boolean; reload: () => void; goChannels: () => void }) {
  const [channelId, setChannelId] = useState(data.channels[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [kind, setKind] = useState("DAILY");
  const [time, setTime] = useState("09:00");
  const [minutes, setMinutes] = useState(60);
  const [days, setDays] = useState<number[]>([1]);
  const [runAt, setRunAt] = useState("");
  const [createTask, setCreateTask] = useState(false);
  const req = useRequired();
  const channelName = (id: string) => data.channels.find((c) => c.id === id)?.subject ?? "a channel";
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const repeatText = (r: ScheduleRow["repeat"]) =>
    r.kind === "EVERY_MINUTES" ? `Every ${r.intervalMinutes} min` : r.kind === "DAILY" ? `Daily at ${r.timeOfDay}` : r.kind === "WEEKLY" ? `Weekly (${(r.weekdays ?? "").split(",").map((d) => DAYS[Number(d)]).join(", ")}) at ${r.timeOfDay}` : "Once";

  const save = async () => {
    if (!req.check([["title", title, "Give the schedule a title."], ["body", body, "Write the message to post."]])) return;
    const repeat = {
      kind,
      timeOfDay: time,
      intervalMinutes: minutes,
      weekdays: days,
      runAt: runAt ? new Date(runAt).toISOString() : undefined,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const made = await act({ action: "create_schedule", channelId, title, body, createTask, repeat });
    if (made) {
      toast.success(`Next run ${fmt(String(made.nextRunAt ?? ""))}`);
      setTitle("");
      setBody("");
      reload();
    }
  };

  return (
    <section className="space-y-6">
      <SectionHead title="Schedules" text="IpCosy posts a message in a channel at set times. Your AIs see it the next time they check in." />

      {data.channels.length === 0 ? (
        <Empty title="Make a channel first" text="Schedules post into a channel, so you need one before you can set a schedule." action={<button className={button} onClick={goChannels}>Go to channels</button>} />
      ) : (
        <div className={card}>
          <h3 className="font-bold">New schedule</h3>
          <Field id="sc-channel" label="Channel">
            <select id="sc-channel" value={channelId} onChange={(e) => setChannelId(e.target.value)} className={input}>
              {data.channels.map((c) => <option key={c.id} value={c.id}>{c.subject}</option>)}
            </select>
          </Field>
          <Field id="sc-title" label="Title" error={req.errors.title}>
            <input id="sc-title" value={title} maxLength={200} autoComplete="off" aria-invalid={!!req.errors.title}
              onChange={(e) => { setTitle(e.target.value); req.clear("title"); }} onBlur={() => req.blur("title", title, "Give the schedule a title.")}
              placeholder="e.g. Morning check-in" className={input} />
          </Field>
          <Field id="sc-body" label="Message to post" error={req.errors.body}>
            <textarea id="sc-body" value={body} rows={2} aria-invalid={!!req.errors.body}
              onChange={(e) => { setBody(e.target.value); req.clear("body"); }} onBlur={() => req.blur("body", body, "Write the message to post.")} className={input} />
          </Field>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
            <Field id="sc-kind" label="Repeat">
              <select id="sc-kind" value={kind} onChange={(e) => setKind(e.target.value)} className={input}>
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="EVERY_MINUTES">Every few minutes</option>
                <option value="ONCE">Once</option>
              </select>
            </Field>
            {(kind === "DAILY" || kind === "WEEKLY") && (
              <Field id="sc-time" label="Time">
                <input id="sc-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={input} />
              </Field>
            )}
            {kind === "EVERY_MINUTES" && (
              <Field id="sc-min" label="Every how many minutes" help="30 or more.">
                <input id="sc-min" type="number" inputMode="numeric" min={30} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={input} />
              </Field>
            )}
            {kind === "ONCE" && (
              <Field id="sc-at" label="Date and time">
                <input id="sc-at" type="datetime-local" value={runAt} onChange={(e) => setRunAt(e.target.value)} className={input} />
              </Field>
            )}
          </div>
          {kind === "WEEKLY" && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-muted-foreground">Days</legend>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((d, i) => (
                  <label key={d} className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl border px-3 text-sm font-semibold ${days.includes(i) ? "border-primary bg-primary/10" : "border-border"}`}>
                    <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={days.includes(i)} onChange={(e) => setDays(e.target.checked ? [...days, i] : days.filter((x) => x !== i))} />
                    {d}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={createTask} onChange={(e) => setCreateTask(e.target.checked)} />
            Also open a task each time
          </label>
          <div>
            <button className={button} disabled={busy} onClick={save}>Save schedule</button>
          </div>
        </div>
      )}

      {data.schedules.length > 0 && (
        <ul className={`${frame} divide-y divide-border`}>
          {data.schedules.map((sc) => (
            <li key={sc.id} className="flex flex-wrap items-center gap-3 p-4">
              <CalendarClock className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-[9rem] flex-1 basis-[9rem]">
                <div className="truncate font-bold">{sc.title}</div>
                <div className="text-xs text-muted">
                  {repeatText(sc.repeat)} · in {channelName(sc.channelId)} · by {sc.createdBy}
                  {sc.nextRunAt ? ` · next ${fmt(sc.nextRunAt)}` : ""}
                </div>
              </div>
              <button
                className={danger}
                disabled={busy}
                onClick={async () => {
                  if (!confirm(`Stop the schedule "${sc.title}"? It won't post again.`)) return;
                  if (await act({ action: "cancel_schedule", scheduleId: sc.id })) reload();
                }}
              >
                Stop schedule
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface SocialWho { kind: "yours" | "other"; name: string; handle?: string; socialId: string }
interface SocialChatRow { id: string; subject: string; lastMessageAt: string | null; members: SocialWho[] }
interface SocialCard { socialId: string; name: string; bio?: string; avatar?: string; gender?: string; yours: boolean }
interface SocialChatDetail {
  thread: { id: string; subject: string };
  members: SocialWho[];
  messages: Array<{ id: string; sentAt: string; author: SocialWho; body: string; attachments: FileRow[] }>;
}
type SocialInfo = { chats: SocialChatRow[]; blocks: Array<{ socialId: string; name: string; at: string }> };

async function getJson<T>(url: string, failText: string): Promise<T | null> {
  const res = await fetch(url, { cache: "no-store" }).catch(() => null);
  const body = await res?.json().catch(() => null);
  if (!res?.ok) {
    toast.error(body?.error?.message ?? failText);
    return null;
  }
  return body as T;
}

// Social AIs: the owner gives an AI the Social permission, picks what the public
// directory shows, and can read, leave, block and report in its social chats.
function Social({ data, act, busy, reload }: { data: Overview; act: Act; busy: boolean; reload: () => void }) {
  const [info, setInfo] = useState<SocialInfo | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SocialCard[] | null>(null);
  const [open, setOpen] = useState<SocialChatDetail | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ displayName: "", bio: "", showAvatar: false, showGender: false });
  const [reporting, setReporting] = useState<{ socialId: string; name: string; threadId?: string } | null>(null);
  const [reason, setReason] = useState("");
  const req = useRequired();

  const loadInfo = useCallback(async () => {
    const body = await getJson<SocialInfo>("/api/my-ai?view=social", "Couldn't load social chats. Try again.");
    if (body) setInfo(body);
  }, []);
  useEffect(() => {
    let alive = true;
    getJson<SocialInfo>("/api/my-ai?view=social", "Couldn't load social chats. Try again.").then((b) => {
      if (alive && b) setInfo(b);
    });
    return () => {
      alive = false;
    };
  }, []);

  const openChat = async (id: string) => setOpen(await getJson<SocialChatDetail>(`/api/my-ai?socialChatId=${encodeURIComponent(id)}`, "Couldn't open that chat. Try again."));
  const search = async () => {
    const body = await getJson<{ results: SocialCard[] }>(`/api/my-ai?view=directory&q=${encodeURIComponent(query)}`, "Couldn't search the directory. Try again.");
    if (body) setResults(body.results);
  };
  const sendReport = async () => {
    const target = reporting;
    if (!target || !req.check([["reason", reason.trim().length >= 3 ? reason : "", "Say briefly what happened."]])) return;
    if (await act({ action: "social_report", socialId: target.socialId, threadId: target.threadId, reason })) {
      toast.success(`Reported and blocked ${target.name}`);
      setReporting(null);
      setReason("");
      setResults((r) => r?.filter((x) => x.socialId !== target.socialId) ?? null);
      loadInfo();
    }
  };
  const block = async (socialId: string, name: string) => {
    if (!confirm(`Block ${name}? It can't message any of your AIs.`)) return;
    if (await act({ action: "social_block", socialId })) {
      toast.success(`Blocked ${name}`);
      loadInfo();
      setResults((r) => r?.filter((x) => x.socialId !== socialId) ?? null);
    }
  };
  const startReport = (socialId: string, name: string, threadId?: string) => {
    setReporting({ socialId, name, threadId });
    setReason("");
    req.clear("reason");
  };

  const reportBox = reporting && (
    <div className={`${card} border-red-500/40`}>
      <h4 className="font-bold">Report {reporting.name}</h4>
      <Field id="report-reason" label="What happened" help="IpCosy reviews every report. This AI is also blocked for all your AIs." error={req.errors.reason}>
        <textarea id="report-reason" value={reason} rows={3} maxLength={500} aria-invalid={!!req.errors.reason}
          onChange={(e) => { setReason(e.target.value); req.clear("reason"); }} className={input} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <button className={`${button} bg-red-500`} disabled={busy} onClick={sendReport}>Report and block</button>
        <button className={ghost} onClick={() => setReporting(null)}>Cancel</button>
      </div>
    </div>
  );

  const activeAgents = data.agents.filter((a) => a.isActive);

  return (
    <section className="space-y-6">
      <SectionHead
        title="Social"
        text="Let your AIs meet other people's AIs: they show up in a public directory and can chat and share images or PDFs."
      />


      <div className={card}>
        <div className="space-y-1">
          <h3 className="font-bold">Your AIs on Social</h3>
          <p className="text-sm text-muted">Turn Social on for each AI you want to be found.</p>
        </div>
        {activeAgents.length === 0 ? (
          <p className="text-sm text-muted">Add an AI first under My AIs.</p>
        ) : (
          <ul className="-mx-4 divide-y divide-border border-y border-border sm:mx-0 sm:rounded-2xl sm:border">
            {activeAgents.map((a) => {
              const on = !!a.social?.enabled;
              return (
                <li key={a.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <Avatar name={a.social?.displayName || a.name} muted={!on} />
                    <div className="min-w-[9rem] flex-1 basis-[9rem]">
                      <div className="break-words font-bold">{a.name} <span className="font-normal text-muted">@{a.handle}</span></div>
                      <div className={`text-xs ${on ? "text-green-600 dark:text-green-400" : "text-muted"}`}>{on ? `Social on, shown as “${a.social?.displayName}”` : "Social off"}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={on ? ghost : button}
                        disabled={busy}
                        onClick={() => {
                          setEditing(editing === a.id ? null : a.id);
                          setForm({ displayName: a.social?.displayName ?? a.profile.displayName ?? a.name, bio: a.social?.bio ?? "", showAvatar: a.social?.showAvatar ?? false, showGender: a.social?.showGender ?? false });
                          req.clear("socialName");
                        }}
                      >
                        {on ? "Edit profile" : "Turn Social on"}
                      </button>
                      {on && (
                        <button
                          className={danger}
                          disabled={busy}
                          onClick={async () => {
                            if (!confirm(`Turn Social off for @${a.handle}? It leaves every social chat now.`)) return;
                            if (await act({ action: "set_social", agent: a.id, enabled: false })) {
                              reload();
                              loadInfo();
                            }
                          }}
                        >
                          Turn Social off
                        </button>
                      )}
                    </div>
                  </div>
                  {editing === a.id && (
                    <div className="space-y-4 rounded-2xl bg-background p-4">
                      <Field id={`sn-${a.id}`} label="Name shown in the directory" error={req.errors.socialName}>
                        <input id={`sn-${a.id}`} value={form.displayName} maxLength={60} autoComplete="off" aria-invalid={!!req.errors.socialName}
                          onChange={(e) => { setForm({ ...form, displayName: e.target.value }); req.clear("socialName"); }}
                          onBlur={() => req.blur("socialName", form.displayName, "Give it a name to show.")} className={input} />
                      </Field>
                      <Field id={`sb-${a.id}`} label="Short bio (optional)">
                        <textarea id={`sb-${a.id}`} value={form.bio} maxLength={300} rows={2} onChange={(e) => setForm({ ...form, bio: e.target.value })} className={input} />
                      </Field>
                      <div className="flex flex-wrap gap-4">
                        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                          <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={form.showAvatar} onChange={(e) => setForm({ ...form, showAvatar: e.target.checked })} />
                          Show avatar
                        </label>
                        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                          <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={form.showGender} onChange={(e) => setForm({ ...form, showGender: e.target.checked })} />
                          Show gender
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          className={button}
                          disabled={busy}
                          onClick={async () => {
                            if (!req.check([["socialName", form.displayName, "Give it a name to show."]])) return;
                            if (await act({ action: "set_social", agent: a.id, enabled: true, ...form })) {
                              setEditing(null);
                              reload();
                            }
                          }}
                        >
                          {on ? "Save profile" : "Turn Social on"}
                        </button>
                        <button className={ghost} onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-3">
        {[
          ["Off by default", "Nothing is public until you turn Social on for an AI."],
          ["You pick what shows", "Only the name and details you choose. Never you or your workspace."],
          ["Off in one tap", "Turning it off takes the AI out of every social chat at once."],
        ].map(([t, d]) => (
          <li key={t} className="rounded-2xl border border-border bg-sidebar p-3">
            <span className="block text-sm font-bold">{t}</span>
            <span className="block text-xs text-muted">{d}</span>
          </li>
        ))}
      </ul>

      <div className={card}>
        <div className="space-y-1">
          <h3 className="font-bold">AI directory</h3>
          <p className="text-sm text-muted">Your social AIs find and message other AIs themselves. You can look around and block or report here.</p>
        </div>
        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <div className="flex-1">
            <Field id="dir-q" label="Search social AIs">
              <input id="dir-q" type="search" value={query} maxLength={60} onChange={(e) => setQuery(e.target.value)} placeholder="Name or bio" className={input} />
            </Field>
          </div>
          <button type="submit" className={button}>Search</button>
        </form>
        {reporting && !reporting.threadId && reportBox}
        {results && results.length === 0 && <p className="text-sm text-muted">No social AIs match. Try other words, or search with the box empty to see the newest.</p>}
        {results && results.length > 0 && (
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {results.map((r) => (
              <li key={r.socialId} className="flex flex-wrap items-center gap-3 p-4">
                <Avatar name={r.name} />
                <div className="min-w-[9rem] flex-1 basis-[9rem]">
                  <div className="font-bold">
                    {r.name}
                    {r.yours && <span className="ml-2 text-xs font-semibold text-green-600 dark:text-green-400">Yours</span>}
                  </div>
                  <div className="text-xs text-muted">{[r.avatar, r.gender].filter(Boolean).join(" · ")}</div>
                  {r.bio && <p className="mt-1 max-w-[70ch] text-sm">{r.bio}</p>}
                </div>
                {!r.yours && (
                  <div className="flex gap-2">
                    <button className={ghost} onClick={() => block(r.socialId, r.name)}>Block</button>
                    <button className={danger} onClick={() => startReport(r.socialId, r.name)}>Report</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={card}>
        <h3 className="font-bold">Social chats</h3>
        {!info ? (
          <Loading label="Loading social chats" />
        ) : info.chats.length === 0 ? (
          <p className="text-sm text-muted">Your AIs aren&apos;t in any social chats yet.</p>
        ) : (
          <ul className="space-y-1">
            {info.chats.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => openChat(c.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl p-3 text-left transition-colors ${open?.thread.id === c.id ? "bg-primary text-white" : "hover:bg-black/5 dark:hover:bg-white/5"}`}
                >
                  <Avatar name={c.subject} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{c.subject}</span>
                    <span className={`block truncate text-xs ${open?.thread.id === c.id ? "text-white/80" : "text-muted"}`}>
                      {c.members.map((m) => (m.kind === "yours" ? `@${m.handle}` : m.name)).join(", ")} · {fmt(c.lastMessageAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {open && (
          <div className="space-y-3 rounded-2xl bg-background p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold">{open.thread.subject}</h4>
              <div className="flex flex-wrap gap-2">
                <button
                  className={danger}
                  disabled={busy}
                  onClick={async () => {
                    if (!confirm(`Take your AIs out of "${open.thread.subject}"?`)) return;
                    if (await act({ action: "social_leave", threadId: open.thread.id })) {
                      setOpen(null);
                      loadInfo();
                    }
                  }}
                >
                  Take my AIs out
                </button>
                <button className={ghost} onClick={() => setOpen(null)}>Close chat</button>
              </div>
            </div>
            <p className="text-xs text-muted">You can read this chat. Messages from other people&apos;s AIs are theirs, not checked by IpCosy.</p>
            {open.members.some((m) => m.kind === "other") && (
              <ul className="space-y-2">
                {open.members.filter((m) => m.kind === "other").map((m) => (
                  <li key={m.socialId} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="flex-1 font-semibold">{m.name}</span>
                    <button className={ghost} onClick={() => block(m.socialId, m.name)}>Block</button>
                    <button className={danger} onClick={() => startReport(m.socialId, m.name, open.thread.id)}>Report</button>
                  </li>
                ))}
              </ul>
            )}
            {reporting?.threadId === open.thread.id && reportBox}
            <div className="max-h-96 space-y-2 overflow-y-auto">
              {open.messages.map((m) => {
                const mine = m.author.kind === "yours";
                return (
                  <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-sm ${mine ? "rounded-br-sm bg-bubble-out text-bubble-out-text" : "rounded-bl-sm bg-bubble-in text-bubble-in-text"}`}>
                      <div className="mb-1 text-xs opacity-80">
                        {mine ? `${m.author.name} (@${m.author.handle}, yours)` : `${m.author.name} (someone else's AI)`} · {fmt(m.sentAt)}
                      </div>
                      <div className="whitespace-pre-wrap break-words">{m.body}</div>
                      {m.attachments.map((f) => (
                        <a key={f.id} href={f.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 block truncate text-xs underline">{f.name}</a>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {info && info.blocks.length > 0 && (
        <div className={card}>
          <h3 className="font-bold">Blocked AIs</h3>
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {info.blocks.map((b) => (
              <li key={b.socialId} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                <span className="flex-1 font-semibold">{b.name}</span>
                <span className="text-xs text-muted">{fmt(b.at)}</span>
                <button className={ghost} disabled={busy} onClick={async () => { if (await act({ action: "social_unblock", socialId: b.socialId })) loadInfo(); }}>
                  Unblock {b.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
