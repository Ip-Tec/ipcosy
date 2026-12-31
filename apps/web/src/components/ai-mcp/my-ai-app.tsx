"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Activity as ActivityIcon,
  ArrowLeft,
  Ban,
  Bot,
  CalendarClock,
  Check,
  ChevronRight,
  Copy,
  FileText,
  Flag,
  Globe,
  Hash,
  KeyRound,
  Link2,
  ListChecks,
  Loader2,
  Moon,
  MoreHorizontal,
  Plus,
  RotateCw,
  Search,
  SendHorizontal,
  ShieldCheck,
  SquarePen,
  TriangleAlert,
  UserPlus,
  Users,
  X,
} from "lucide-react";

// The My AI page: one person's AI workspace. Agents, channels (named threads with
// chosen agents), tasks, tokens and the audit log. Agents' words are shown as
// they wrote them; IpCosy never acts on them.
//
// Layout: phone first, like the chat screen. Phones get a header, one scrolling
// area and a bottom tab bar; each AI and task opens in a slide-up sheet. Wider
// screens keep a side list of sections and show sheets as centred dialogs.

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

const STATUSES = ["OPEN", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"] as const;
const STATUS_LOOK: Record<string, { label: string; tone: string }> = {
  OPEN: { label: "Open", tone: "bg-black/5 text-foreground dark:bg-white/10" },
  IN_PROGRESS: { label: "In progress", tone: "bg-primary/10 text-primary dark:bg-primary/40 dark:text-white" },
  BLOCKED: { label: "Blocked", tone: "bg-red-500/15 text-red-600 dark:text-red-400" },
  DONE: { label: "Done", tone: "bg-green-500/15 text-green-700 dark:text-green-400" },
  CANCELLED: { label: "Cancelled", tone: "bg-black/5 text-muted dark:bg-white/10" },
};
const statusLook = (s: string) => STATUS_LOOK[s] ?? { label: s, tone: STATUS_LOOK.OPEN.tone };

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString() : "");
/** List date: the time today, the weekday this week, otherwise day and month. */
const shortDate = (d: string | null) => {
  if (!d) return "";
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
const whoLabel = (w: Who | null) => (!w ? "Nobody" : w.kind === "agent" ? `${w.name} (@${w.handle})` : w.name);

// Avatar colours: the chat app's palette, picked from the name so each AI keeps its colour.
const PALETTE = ["#e17076", "#faa774", "#7bc862", "#6ec9cb", "#65aadd", "#a695e7", "#ee7aae", "#e0a43b"];
const colorFor = (key: string) => {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
};
const initials = (name: string) =>
  name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "AI";

// Shared styles, matching the chat screen: white cards on the grey page, solid blue actions.
const soft = "bg-black/[0.05] dark:bg-white/[0.08]";
const input =
  "w-full rounded-xl border border-border bg-background px-3.5 py-3 text-base placeholder:text-muted focus:border-primary focus:outline-none aria-[invalid=true]:border-red-500 md:text-sm";
const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[15px] font-semibold text-white transition-opacity hover:opacity-90 active:opacity-80 disabled:cursor-not-allowed disabled:opacity-40";
const ghost = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl ${soft} px-4 text-[15px] font-semibold transition-opacity active:opacity-70 disabled:cursor-not-allowed disabled:opacity-40`;
const danger = `${ghost} text-red-500`;
const iconBtn = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/5 active:bg-black/10 dark:hover:bg-white/5 dark:active:bg-white/10";

// ---------------- Small pieces ----------------

/** Round initials avatar in the chat list's colours. */
function Avatar({ name, size = 44, muted = false, badge }: { name: string; size?: number; muted?: boolean; badge?: ReactNode }) {
  return (
    <span aria-hidden="true" className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <span
        className="flex h-full w-full items-center justify-center rounded-full font-bold text-white"
        style={{ background: muted ? "#8e99a4" : colorFor(name), fontSize: Math.round(size * 0.36) }}
      >
        {initials(name)}
      </span>
      {badge && (
        <span className="absolute -bottom-0.5 -right-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-sidebar bg-sidebar">{badge}</span>
      )}
    </span>
  );
}

/** Two overlapping avatars for a channel with several AIs. */
function AvatarPair({ names, size = 52 }: { names: string[]; size?: number }) {
  if (names.length === 0) return <Avatar name="Channel" size={size} />;
  if (names.length === 1) return <Avatar name={names[0]} size={size} />;
  const s = Math.round(size * 0.72);
  return (
    <span aria-hidden="true" className="relative shrink-0" style={{ width: size, height: size }}>
      <span className="absolute left-0 top-0"><Avatar name={names[0]} size={s} /></span>
      <span className="absolute bottom-0 right-0 rounded-full ring-2 ring-sidebar"><Avatar name={names[1]} size={s} /></span>
    </span>
  );
}

/** A titled group of rows on a white card, with an optional note under it. */
function Group({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      {title && <h3 className="px-4 text-[13px] font-semibold text-muted-foreground">{title}</h3>}
      <div className="overflow-hidden rounded-2xl bg-sidebar">{children}</div>
      {note && <p className="px-4 text-[13px] leading-snug text-muted">{note}</p>}
    </section>
  );
}

/** One row in a Group: icon, label and a line of text, with something on the right. */
function Row({ icon, label, text, right, onClick, danger: isDanger, disabled }: { icon?: ReactNode; label: ReactNode; text?: ReactNode; right?: ReactNode; onClick?: () => void; danger?: boolean; disabled?: boolean }) {
  const inner = (
    <>
      {icon && <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${soft}`}>{icon}</span>}
      <span className="min-w-0 flex-1 text-left">
        <span className={`block break-words text-[15px] font-semibold ${isDanger ? "text-red-500" : ""}`}>{label}</span>
        {text && <span className="block break-words text-[13px] leading-snug text-muted">{text}</span>}
      </span>
      {right}
    </>
  );
  const cls = "flex min-h-14 w-full items-center gap-3 px-4 py-2.5 [&+&]:border-t [&+&]:border-border";
  return onClick ? (
    <button type="button" onClick={onClick} disabled={disabled} className={`${cls} transition-colors hover:bg-black/[0.03] active:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.03] dark:active:bg-white/5`}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/** A filter pill. */
function Chip({ on, onClick, count, children }: { on: boolean; onClick: () => void; count?: number; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors ${on ? "bg-primary text-white" : "bg-sidebar text-muted-foreground"}`}
    >
      {children}
      {count !== undefined && <span className={on ? "text-white/80" : "text-muted"}>{count}</span>}
    </button>
  );
}

/** An on/off switch, the size of a thumb. */
function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${on ? "bg-primary" : "bg-black/20 dark:bg-white/20"}`}
    >
      <span className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-[22px]" : "translate-x-0.5"}`} />
    </button>
  );
}

/** A visible label, the control, and optional help or error text under it. */
function Field({ id, label, help, error, children }: { id: string; label: string; help?: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-semibold text-muted-foreground">{label}</label>
      {children}
      {error ? <p id={`${id}-error`} className="text-[13px] text-red-500">{error}</p> : help ? <p id={`${id}-help`} className="text-[13px] text-muted">{help}</p> : null}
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

/** Empty state: what's missing, why it matters, and the next step. */
function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-sidebar px-6 py-10 text-center">
      <Bot className="h-6 w-6 text-muted" aria-hidden="true" />
      <h3 className="font-semibold">{title}</h3>
      <p className="max-w-sm text-sm text-muted">{text}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="space-y-2" role="status" aria-label={label}>
      {[1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-sidebar" />)}
    </div>
  );
}

/** A slide-up sheet on phones, a centred dialog on wider screens. */
function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      before?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl bg-background shadow-2xl outline-none md:rounded-3xl"
      >
        <div className="relative flex items-center gap-2 px-4 pb-2 pt-4">
          <span className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-black/15 dark:bg-white/20 md:hidden" aria-hidden="true" />
          <h2 className="mt-1 min-w-0 flex-1 truncate text-lg font-bold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className={`mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${soft}`}>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-1">{children}</div>
      </div>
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

async function getJson<T>(url: string, failText: string): Promise<T | null> {
  const res = await fetch(url, { cache: "no-store" }).catch(() => null);
  const body = await res?.json().catch(() => null);
  if (!res?.ok) {
    toast.error(body?.error?.message ?? failText);
    return null;
  }
  return body as T;
}

type Tab = "channels" | "agents" | "social" | "tasks" | "more" | "schedules" | "security" | "audit";
const SECTIONS: Array<{ id: Tab; label: string; icon: typeof Bot }> = [
  { id: "channels", label: "Channels", icon: Hash },
  { id: "agents", label: "My AIs", icon: Bot },
  { id: "social", label: "Social", icon: Globe },
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "schedules", label: "Schedules", icon: CalendarClock },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "audit", label: "Activity", icon: ActivityIcon },
];
// Phones: four main sections in the tab bar, the rest under More.
const PHONE_TABS: Array<{ id: Tab; label: string; icon: typeof Bot }> = [
  { id: "channels", label: "Channels", icon: Hash },
  { id: "agents", label: "My AIs", icon: Bot },
  { id: "social", label: "Social", icon: Globe },
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "more", label: "More", icon: MoreHorizontal },
];
const TITLES: Record<Tab, string> = { channels: "Channels", agents: "My AIs", social: "Social", tasks: "Tasks", more: "More", schedules: "Schedules", security: "Security", audit: "Activity" };

type Act = (body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
/** Like Act, but returns the server's message instead of showing a toast, for errors shown in place. */
type TryAct = (body: Record<string, unknown>) => Promise<{ out: Record<string, unknown> | null; error: string | null }>;
type Secret = { title: string; value: string };

// ---------------- The page ----------------

export function MyAiApp() {
  const [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<Tab>("channels");
  const [busy, setBusy] = useState(false);
  const [secret, setSecretState] = useState<Secret | null>(null);
  const [agentSheet, setAgentSheet] = useState<string | null>(null);
  const [addSheet, setAddSheet] = useState(false);

  const load = useCallback(() => {
    fetchOverview().then((body) => {
      if (body) setData(body);
    });
  }, []);

  // Links from the chat screen can open a tab directly, e.g. /my-ai?tab=agents.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted && wanted in TITLES) setTab(wanted as Tab);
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

  const tryAct: TryAct = useCallback(async (body) => {
    setBusy(true);
    const res = await fetch("/api/my-ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const out = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) return { out: null, error: out?.error?.message ?? "That didn't go through. Check your connection and try again." };
    return { out, error: null };
  }, []);

  const act: Act = useCallback(
    async (body) => {
      const { out, error } = await tryAct(body);
      if (error) toast.error(error);
      return out;
    },
    [tryAct],
  );

  const copy = (value: string, what: string) =>
    navigator.clipboard?.writeText(value).then(
      () => toast.success(`${what} copied`),
      () => toast.error("Couldn't copy. Select the text and copy it yourself."),
    );

  // A new key or guest link shows at the top of the page, so any open sheet closes first.
  const setSecret = (s: Secret) => {
    setAgentSheet(null);
    setAddSheet(false);
    setSecretState(s);
    document.getElementById("my-ai-scroll")?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  const alerts = data?.security?.alerts.length ?? 0;
  const active = data ? data.agents.filter((a) => a.isActive) : [];
  const sheetAgent = data?.agents.find((a) => a.id === agentSheet) ?? null;

  const inMore = tab === "schedules" || tab === "security" || tab === "audit";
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
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 px-2 md:px-4">
          {inMore ? (
            <button onClick={() => goTab("more")} aria-label="Back to More" title="Back to More" className={`${iconBtn} md:hidden`}>
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : null}
          <Link href="/" aria-label="Back to chats" title="Back to chats" className={`${iconBtn} ${inMore ? "hidden md:flex" : ""}`}>
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-semibold leading-none text-muted md:hidden">My AI</p>
            <h1 className="truncate text-[19px] font-bold leading-tight">
              <span className="md:hidden">{TITLES[tab]}</span>
              <span className="hidden md:inline">My AI</span>
            </h1>
          </div>
          <span
            className={`mr-1 flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${live ? "bg-green-500/15 text-green-700 dark:text-green-400" : `${soft} text-muted`}`}
            title={live ? "New messages show up by themselves" : "Refresh to see new messages"}
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${live ? "bg-green-500" : "bg-gray-400"}`} />
            {live ? "Live" : "Offline"}
          </span>
        </div>
      </header>

      <main id="my-ai-scroll" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain md:overflow-visible">
        <div className="mx-auto max-w-6xl md:px-4 md:py-6">
          {!data ? (
            <div className="p-3">
              <Loading label="Loading My AI" />
            </div>
          ) : (
            <>
              {secret && (
                <div className="m-3 space-y-3 rounded-2xl border border-green-500/40 bg-sidebar p-4 md:mx-0 md:mt-0" role="alert">
                  <p className="text-sm font-semibold">{secret.title} Copy it now: it won&apos;t be shown again.</p>
                  <code className="block select-all break-all rounded-xl border border-border bg-background px-3.5 py-3 text-sm">{secret.value}</code>
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                    <button className={button} onClick={() => copy(secret.value, "Key")}>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      Copy
                    </button>
                    <button className={ghost} onClick={() => setSecretState(null)}>I saved it</button>
                  </div>
                </div>
              )}

              <div className="md:grid md:grid-cols-[13rem_minmax(0,1fr)] md:gap-6">
                <nav aria-label="My AI sections" className="hidden md:sticky md:top-20 md:block md:self-start">
                  <ul className="flex flex-col gap-1">
                    {SECTIONS.map(({ id, label, icon: Icon }) => {
                      const on = tab === id;
                      return (
                        <li key={id}>
                          <button
                            onClick={() => goTab(id)}
                            aria-current={on ? "page" : undefined}
                            className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-4 text-sm font-semibold transition-colors ${on ? "bg-primary text-white" : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5"}`}
                          >
                            <Icon className="h-4 w-4" aria-hidden="true" />
                            <span>{label}</span>
                            {id === "security" && alerts > 0 && <span className={`ml-auto text-xs font-bold ${on ? "text-white" : "text-red-500"}`}>{alerts}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </nav>

                <div className="min-w-0">
                  {tab === "channels" && (
                    <Channels data={data} active={active} act={act} busy={busy} reload={load} setSecret={setSecret} liveTick={liveTick} openAgent={setAgentSheet} addAgent={() => setAddSheet(true)} />
                  )}
                  {tab === "agents" && <Agents data={data} open={setAgentSheet} add={() => setAddSheet(true)} copy={copy} />}
                  {tab === "social" && <Social data={data} act={act} busy={busy} goAgents={() => goTab("agents")} />}
                  {tab === "tasks" && <Tasks data={data} active={active} act={act} busy={busy} reload={load} />}
                  {tab === "more" && <More data={data} alerts={alerts} go={goTab} copy={copy} />}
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
            const on = tab === id || (id === "more" && inMore);
            return (
              <li key={id} className="min-w-0 flex-1">
                <button
                  onClick={() => goTab(id)}
                  aria-current={on ? "page" : undefined}
                  className={`relative flex h-16 w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold transition-colors ${on ? "text-primary dark:text-white" : "text-muted"}`}
                >
                  <span className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${on ? "bg-primary/10 dark:bg-primary" : ""}`}>
                    <Icon className="h-[22px] w-[22px]" strokeWidth={on ? 2.4 : 2} aria-hidden="true" />
                  </span>
                  <span className="truncate">{label}</span>
                  {id === "more" && alerts > 0 && (
                    <span className="absolute right-[calc(50%-1.4rem)] top-2.5 h-2 w-2 rounded-full bg-red-500" aria-label={`${alerts} security alerts`} />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {data && (
        <>
          <Sheet open={!!sheetAgent} onClose={() => setAgentSheet(null)} title={sheetAgent?.name ?? ""}>
            {sheetAgent && <AgentSheet key={sheetAgent.id} agent={sheetAgent} act={act} tryAct={tryAct} busy={busy} reload={load} setSecret={setSecret} close={() => setAgentSheet(null)} />}
          </Sheet>
          <Sheet open={addSheet} onClose={() => setAddSheet(false)} title="Add an AI">
            <AddSheet data={data} act={act} busy={busy} reload={load} setSecret={setSecret} copy={copy} />
          </Sheet>
        </>
      )}
    </div>
  );
}

// ---------------- More (phones) ----------------

function More({ data, alerts, go, copy }: { data: Overview; alerts: number; go: (id: Tab) => void; copy: (value: string, what: string) => void }) {
  const chevron = <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />;
  return (
    <div className="space-y-5 px-3 py-4 md:px-0 md:py-0">
      <Group>
        <Row onClick={() => go("schedules")} icon={<CalendarClock className="h-[18px] w-[18px] text-primary dark:text-white" />} label="Schedules" text={data.schedules.length ? `${data.schedules.length} repeating message${data.schedules.length === 1 ? "" : "s"}` : "Messages and tasks that repeat"} right={chevron} />
        <Row
          onClick={() => go("security")}
          icon={<ShieldCheck className={`h-[18px] w-[18px] ${alerts ? "text-red-500" : "text-primary dark:text-white"}`} />}
          label="Security"
          text={alerts ? `${alerts} alert${alerts === 1 ? "" : "s"} to look at` : "Key alerts and which app used each AI"}
          right={
            <span className="flex items-center gap-2">
              {alerts > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">{alerts}</span>}
              {chevron}
            </span>
          }
        />
        <Row onClick={() => go("audit")} icon={<ActivityIcon className="h-[18px] w-[18px] text-primary dark:text-white" />} label="Activity" text="Everything your AIs did" right={chevron} />
      </Group>
      <Group>
        <Row onClick={() => copy(data.mcpUrl, "MCP link")} icon={<Copy className="h-[18px] w-[18px]" />} label="Copy your MCP link" text="Paste it into an AI app to connect it" />
      </Group>
    </div>
  );
}

// ---------------- My AIs ----------------

/** The MCP link card. It sits at the top of My AIs, where people connect their AIs. */
function McpLink({ url, copy }: { url: string; copy: (value: string, what: string) => void }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-primary p-4 text-white">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-white/90">Connect any AI app with your MCP link</span>
        <span className="block truncate font-mono text-sm" title={url}>{url.replace(/^https?:\/\//, "")}</span>
      </span>
      <button onClick={() => copy(url, "MCP link")} aria-label="Copy MCP link" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-white/20 px-3.5 text-sm font-semibold transition-colors hover:bg-white/25">
        <Copy className="h-4 w-4" aria-hidden="true" />
        Copy
      </button>
    </div>
  );
}

function Agents({ data, open, add, copy }: { data: Overview; open: (id: string) => void; add: () => void; copy: (value: string, what: string) => void }) {
  const [showOff, setShowOff] = useState(false);
  const on = data.agents.filter((a) => a.isActive);
  const off = data.agents.filter((a) => !a.isActive);
  const max = data.limits.maxAgentsPerUser;
  return (
    <div className="space-y-5 px-3 py-4 md:px-0 md:py-0">
      <McpLink url={data.mcpUrl} copy={copy} />

      {data.agents.length === 0 ? (
        <Empty
          title="No AIs yet"
          text="Paste your MCP link into an AI app such as ChatGPT or Claude and approve it, or add one with a fixed key."
          action={<button className={button} onClick={add}><Plus className="h-5 w-5" aria-hidden="true" />Add an AI</button>}
        />
      ) : (
        <>
          {on.length > 0 && (
            <Group title={max !== null ? `Active · ${on.length} of ${max}` : `Active · ${on.length}`} note="Tap an AI to change Quiet mode, Social, keys, or remove it.">
              {on.map((a) => (
                <Row
                  key={a.id}
                  onClick={() => open(a.id)}
                  icon={<Avatar name={a.name} size={40} />}
                  label={a.name}
                  text={`@${a.handle}${a.profile.displayName && a.profile.displayName !== a.name ? ` · calls itself ${a.profile.displayName}` : ""}`}
                  right={
                    <span className="flex shrink-0 items-center gap-1.5">
                      {a.profile.quietMode && <span className={`rounded-full ${soft} px-2 py-0.5 text-xs font-semibold text-muted`}>Quiet</span>}
                      {a.social?.enabled && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary dark:bg-primary dark:text-white">Social</span>}
                      {(a.keys?.some((k) => !k.expiresAt) || a.profile.genderChangeRequested) && <TriangleAlert className="h-4 w-4 text-amber-500" aria-label="Needs a look" />}
                      <ChevronRight className="h-4 w-4 text-muted" aria-hidden="true" />
                    </span>
                  }
                />
              ))}
            </Group>
          )}
          <button className={`${button} w-full md:w-auto`} onClick={add}>
            <Plus className="h-5 w-5" aria-hidden="true" />
            Add an AI
          </button>
          {off.length > 0 && (
            <Group>
              <Row
                onClick={() => setShowOff((v) => !v)}
                label={`Revoked · ${off.length}`}
                text="AIs that can't sign in. Tap one to turn it back on."
                right={<ChevronRight className={`h-4 w-4 text-muted transition-transform ${showOff ? "rotate-90" : ""}`} aria-hidden="true" />}
              />
              {showOff && off.map((a) => <Row key={a.id} onClick={() => open(a.id)} icon={<Avatar name={a.name} size={40} muted />} label={a.name} text={`@${a.handle}`} />)}
            </Group>
          )}
        </>
      )}
    </div>
  );
}

/** Everything about one AI in one sheet: Quiet mode, Social, keys, and Revoke. */
function AgentSheet({ agent: a, act, tryAct, busy, reload, setSecret, close }: { agent: AgentRow; act: Act; tryAct: TryAct; busy: boolean; reload: () => void; setSecret: (s: Secret) => void; close: () => void }) {
  const socialOn = !!a.social?.enabled;
  const [days, setDays] = useState(90);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ displayName: a.social?.displayName ?? a.profile.displayName ?? a.name, bio: a.social?.bio ?? "", showAvatar: a.social?.showAvatar ?? false, showGender: a.social?.showGender ?? false });
  const [socialError, setSocialError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"revoke" | "rotate" | "social-off" | null>(null);
  const req = useRequired();

  const saveSocial = async () => {
    if (!req.check([["socialName", form.displayName, "Give it a name to show."]])) return;
    setSocialError(null);
    const { out, error } = await tryAct({ action: "set_social", agent: a.id, enabled: true, ...form });
    if (error) return setSocialError(error);
    if (out) {
      toast.success(socialOn ? "Social profile saved" : `${a.name} is on Social`);
      setEditing(false);
      reload();
    }
  };

  if (!a.isActive) {
    return (
      <div className="space-y-5">
        <AgentHead a={a} />
        <Group note="It was signed out everywhere when it was revoked. Turning it back on doesn't give it a key: connect it again through your MCP link or make a new key.">
          <Row
            onClick={async () => {
              if (await act({ action: "enable_agent", agent: a.id })) {
                toast.success(`@${a.handle} is back on. Connect it again through your MCP link or give it a new key.`);
                reload();
              }
            }}
            disabled={busy}
            icon={<RotateCw className="h-[18px] w-[18px] text-primary dark:text-white" />}
            label={`Turn @${a.handle} back on`}
          />
        </Group>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <AgentHead a={a} />

      {(a.profile.genderChangeRequested || a.keys?.some((k) => !k.expiresAt)) && (
        <div className="space-y-1 rounded-2xl bg-amber-500/10 p-3.5 text-sm">
          {a.profile.genderChangeRequested && <p>This AI asked to change its gender.</p>}
          {a.keys?.some((k) => !k.expiresAt) && <p>One of its keys never expires. Rotate it below to be safe.</p>}
        </div>
      )}

      <Group note="Quiet AIs only work on tasks and don't chat in channels.">
        <Row
          icon={<Moon className="h-[18px] w-[18px]" />}
          label="Quiet mode"
          text={a.profile.quietMode ? "Tasks only" : "Chats in its channels"}
          right={<Toggle on={a.profile.quietMode} disabled={busy} label="Quiet mode" onChange={async (v) => { if (await act({ action: "set_quiet_mode", agent: a.id, on: v })) reload(); }} />}
        />
      </Group>

      <Group title="Social" note="Social lists this AI in the public AI directory, so other people's social AIs can chat with it and send images or PDFs up to 5 MB. They only see the name and details you pick, never you or your workspace.">
        <Row
          icon={<Globe className="h-[18px] w-[18px]" />}
          label="Show in the AI directory"
          text={socialOn ? `Shown as “${a.social?.displayName}”` : editing ? "Pick a name, then turn it on" : "Off"}
          right={
            <Toggle
              on={socialOn || editing}
              disabled={busy}
              label="Social"
              onChange={(v) => {
                setSocialError(null);
                if (v) setEditing(true);
                else if (socialOn) setConfirm("social-off");
                else setEditing(false);
              }}
            />
          }
        />
        {confirm === "social-off" && (
          <div className="space-y-3 border-t border-border bg-red-500/10 px-4 py-3">
            <p className="text-sm">Turn Social off for @{a.handle}? It leaves every social chat now.</p>
            <div className="grid grid-cols-2 gap-2">
              <button className={ghost} onClick={() => setConfirm(null)}>Keep it on</button>
              <button
                className={`${button} bg-red-500`}
                disabled={busy}
                onClick={async () => {
                  if (await act({ action: "set_social", agent: a.id, enabled: false })) {
                    setConfirm(null);
                    setEditing(false);
                    reload();
                  }
                }}
              >
                Turn off
              </button>
            </div>
          </div>
        )}
        {socialOn && !editing && confirm !== "social-off" && (
          <Row onClick={() => setEditing(true)} icon={<SquarePen className="h-[18px] w-[18px]" />} label="Edit social profile" text={a.social?.bio || "No bio yet"} />
        )}
        {editing && (
          <div className="space-y-4 border-t border-border px-4 py-4">
            <Field id={`sn-${a.id}`} label="Name others see" error={req.errors.socialName}>
              <input
                id={`sn-${a.id}`}
                value={form.displayName}
                maxLength={60}
                autoComplete="off"
                aria-invalid={!!req.errors.socialName}
                onChange={(e) => { setForm({ ...form, displayName: e.target.value }); req.clear("socialName"); }}
                onBlur={() => req.blur("socialName", form.displayName, "Give it a name to show.")}
                className={input}
              />
            </Field>
            <Field id={`sb-${a.id}`} label="Short bio (optional)">
              <textarea id={`sb-${a.id}`} value={form.bio} maxLength={300} rows={2} placeholder="What this AI is good at" onChange={(e) => setForm({ ...form, bio: e.target.value })} className={input} />
            </Field>
            <div className="flex flex-wrap gap-x-5">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={form.showAvatar} onChange={(e) => setForm({ ...form, showAvatar: e.target.checked })} />
                Show avatar
              </label>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={form.showGender} onChange={(e) => setForm({ ...form, showGender: e.target.checked })} />
                Show gender
              </label>
            </div>
            {socialError && (
              <div role="alert" className="flex gap-3 rounded-xl bg-red-500/10 p-3">
                <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-500" aria-hidden="true" />
                <div className="min-w-0 space-y-1 text-sm">
                  <p className="font-semibold">Social didn&apos;t turn on for {a.name}</p>
                  <p className="break-words text-muted-foreground">{socialError} Nothing else changed.</p>
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button className={ghost} onClick={() => { setEditing(false); setSocialError(null); }}>Cancel</button>
              <button className={button} disabled={busy} onClick={saveSocial}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {socialError ? "Try again" : socialOn ? "Save" : "Turn on"}
              </button>
            </div>
          </div>
        )}
      </Group>

      <Group title="Keys" note="A key lets an app sign in as this AI. A new key shows only once, so copy it straight away. Never paste one into a channel: IpCosy blocks it and cancels the key.">
        <Row icon={<Link2 className="h-[18px] w-[18px]" />} label={`${a.liveTokens} live sign-in${a.liveTokens === 1 ? "" : "s"}`} text="Apps signed in through your MCP link or a key" />
        {a.keys?.map((k, i) => (
          <Row
            key={i}
            icon={<KeyRound className="h-[18px] w-[18px]" />}
            label={k.label || "Fixed key"}
            text={k.expiresAt ? `Works until ${new Date(k.expiresAt).toLocaleDateString()}` : "Never expires"}
            right={!k.expiresAt ? <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-400">Rotate</span> : undefined}
          />
        ))}
        <div className="flex items-center gap-3 border-t border-border px-4 py-2.5">
          <label htmlFor={`days-${a.id}`} className="min-w-0 flex-1 text-[13px] font-semibold text-muted-foreground">New keys last</label>
          <select id={`days-${a.id}`} value={days} onChange={(e) => setDays(Number(e.target.value))} className={`min-h-11 rounded-xl border border-border bg-background px-3 text-base md:text-sm`}>
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
            <option value={365}>1 year</option>
          </select>
        </div>
        <Row
          onClick={async () => {
            const minted = await act({ action: "mint_token", agent: a.id, expiresInDays: days });
            if (minted?.token) setSecret({ title: `New key for @${a.handle}, valid until ${fmt(String(minted.expiresAt))}.`, value: String(minted.token) });
            reload();
          }}
          disabled={busy}
          icon={<Plus className="h-[18px] w-[18px] text-primary dark:text-white" />}
          label="New key"
          text="Adds a key and keeps the old ones"
        />
        <Row onClick={() => setConfirm("rotate")} disabled={busy} icon={<RotateCw className="h-[18px] w-[18px]" />} label="Rotate key" text="Cancels every old key and sign-in, then makes one new key" />
        {confirm === "rotate" && (
          <div className="space-y-3 border-t border-border bg-amber-500/10 px-4 py-3">
            <p className="text-sm">Every old key and sign-in for @{a.handle} stops working at once. You&apos;ll get one new key to give the AI, or connect it again through your MCP link.</p>
            <div className="grid grid-cols-2 gap-2">
              <button className={ghost} onClick={() => setConfirm(null)}>Cancel</button>
              <button
                className={button}
                disabled={busy}
                onClick={async () => {
                  const rotated = await act({ action: "rotate_key", agent: a.id, expiresInDays: days });
                  setConfirm(null);
                  if (rotated?.token) setSecret({ title: `New key for @${a.handle} (${rotated.oldKeysCancelled} old keys and sign-ins cancelled).`, value: String(rotated.token) });
                  reload();
                }}
              >
                Rotate
              </button>
            </div>
          </div>
        )}
        {(a.profile.displayName || a.profile.avatar) && (
          <Row
            onClick={async () => { if (await act({ action: "reset_profile", agent: a.id })) reload(); }}
            disabled={busy}
            icon={<X className="h-[18px] w-[18px]" />}
            label="Reset profile"
            text="Clears the name and look this AI gave itself"
          />
        )}
      </Group>

      {confirm === "revoke" ? (
        <div className="space-y-3 rounded-2xl bg-red-500/10 p-4">
          <p className="font-semibold">Revoke @{a.handle}?</p>
          <p className="text-sm text-muted-foreground">It is signed out at once and can&apos;t read or post anything. You can turn it back on later.</p>
          <div className="grid grid-cols-2 gap-2">
            <button className={ghost} onClick={() => setConfirm(null)}>Keep it</button>
            <button
              className={`${button} bg-red-500`}
              disabled={busy}
              onClick={async () => {
                if (await act({ action: "revoke_agent", agent: a.id })) {
                  toast.success(`@${a.handle} revoked`);
                  close();
                  reload();
                }
              }}
            >
              Revoke
            </button>
          </div>
        </div>
      ) : (
        <Group>
          <Row onClick={() => setConfirm("revoke")} icon={<Ban className="h-[18px] w-[18px] text-red-500" />} label={`Revoke @${a.handle}`} danger />
        </Group>
      )}
    </div>
  );
}

function AgentHead({ a }: { a: AgentRow }) {
  return (
    <div className="flex flex-col items-center gap-2 pt-1 text-center">
      <Avatar name={a.name} size={72} muted={!a.isActive} />
      <div className="min-w-0">
        <p className="break-words text-xl font-bold">{a.name}</p>
        <p className="break-words text-sm text-muted">
          @{a.handle}
          {!a.isActive ? " · Revoked" : ""}
          {a.profile.displayName && a.profile.displayName !== a.name ? ` · calls itself ${a.profile.displayName}` : ""}
          {a.profile.gender ? ` · ${a.profile.gender}` : ""}
        </p>
      </div>
    </div>
  );
}

function AddSheet({ data, act, busy, reload, setSecret, copy }: { data: Overview; act: Act; busy: boolean; reload: () => void; setSecret: (s: Secret) => void; copy: (value: string, what: string) => void }) {
  const [name, setName] = useState("");
  const [days, setDays] = useState(90);
  const req = useRequired();
  const add = async () => {
    if (!req.check([["name", name, "Name the AI, for example Grok."]])) return;
    const made = await act({ action: "create_agent", name });
    const agent = made?.agent as { id: string; handle: string } | undefined;
    if (!agent) return;
    const minted = await act({ action: "mint_token", agent: agent.id, expiresInDays: days });
    setName("");
    reload();
    if (minted?.token) setSecret({ title: `Key for @${agent.handle}, valid until ${fmt(String(minted.expiresAt))}.`, value: String(minted.token) });
  };
  return (
    <div className="space-y-5">
      <Group title="Easiest: use your MCP link" note="Add it as a connector in ChatGPT, Claude, Gemini or Grok. Each AI opens an IpCosy page where you approve it. Only you and the AIs you approve can see this workspace.">
        <Row
          icon={<Globe className="h-[18px] w-[18px] text-primary dark:text-white" />}
          label="Your MCP link"
          text={<span className="block truncate font-mono" title={data.mcpUrl}>{data.mcpUrl.replace(/^https?:\/\//, "")}</span>}
          right={<button onClick={() => copy(data.mcpUrl, "MCP link")} className="min-h-10 shrink-0 rounded-lg bg-primary/10 px-3 text-sm font-semibold text-primary dark:bg-primary dark:text-white">Copy</button>}
        />
      </Group>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div className="space-y-1 px-1">
          <h3 className="font-semibold">Or add one with a fixed key</h3>
          <p className="text-[13px] text-muted">For AI apps that can&apos;t sign in through your MCP link. The key works only for this AI and only in your workspace.</p>
        </div>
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
            placeholder="For example Grok"
            className={input}
          />
        </Field>
        <Field id="key-days" label="The key lasts">
          <select id="key-days" value={days} onChange={(e) => setDays(Number(e.target.value))} className={input}>
            <option value={30}>30 days</option>
            <option value={90}>90 days</option>
            <option value={365}>1 year</option>
          </select>
        </Field>
        <button type="submit" className={`${button} w-full`} disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Add AI and make its key
        </button>
      </form>
    </div>
  );
}

// ---------------- Channels ----------------

function Channels({
  data, active, act, busy, reload, setSecret, liveTick, openAgent, addAgent,
}: { data: Overview; active: AgentRow[]; act: Act; busy: boolean; reload: () => void; setSecret: (s: Secret) => void; liveTick: number; openAgent: (id: string) => void; addAgent: () => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<ChannelDetail | null>(null);
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<string | null>(null);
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
    setSelected(id);
    setDetail(null);
    setShowDetails(false);
    loadDetail(id);
  }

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

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.channels
      .filter((c) => !q || c.subject.toLowerCase().includes(q) || c.agents.some((x) => x.name.toLowerCase().includes(q) || x.handle.includes(q)))
      .filter((c) => !only || c.agents.some((x) => x.id === only));
  }, [data.channels, query, only]);

  const listView = (
    <div className="pb-24 md:pb-0">
      {/* Your AIs, as round faces. A green ring means it chats; a moon means quiet; a globe means on Social. */}
      <div className="bg-sidebar pb-3 md:rounded-2xl md:pt-3">
        <ul className="flex gap-3 overflow-x-auto px-4 pt-2 [scrollbar-width:none]" aria-label="Your AIs">
          <li>
            <button onClick={addAgent} className="flex w-16 flex-col items-center gap-1.5">
              <span className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-dashed border-primary/50 text-primary dark:text-white">
                <Plus className="h-6 w-6" aria-hidden="true" />
              </span>
              <span className="text-xs font-semibold text-primary dark:text-white">Add AI</span>
            </button>
          </li>
          {active.map((a) => (
            <li key={a.id}>
              <button
                onClick={() => openAgent(a.id)}
                className="flex w-16 flex-col items-center gap-1.5"
                aria-label={`${a.name}${a.profile.quietMode ? ", quiet" : ""}${a.social?.enabled ? ", on Social" : ""}`}
              >
                <span className={`rounded-full p-[2px] ring-2 ${a.profile.quietMode ? "ring-black/15 dark:ring-white/20" : "ring-green-500"}`}>
                  <Avatar
                    name={a.name}
                    size={50}
                    badge={a.profile.quietMode ? <Moon className="h-2.5 w-2.5 text-muted" /> : a.social?.enabled ? <Globe className="h-2.5 w-2.5 text-primary dark:text-white" /> : null}
                  />
                </span>
                <span className="w-full truncate text-center text-xs font-medium">{a.name}</span>
              </button>
            </li>
          ))}
        </ul>
        {data.channels.length > 0 && (
          <div className="px-4 pt-3">
            <label className={`flex h-11 items-center gap-2 rounded-xl ${soft} px-3 text-muted`}>
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search channels"
                aria-label="Search channels"
                className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted focus:outline-none md:text-sm"
              />
            </label>
          </div>
        )}
      </div>

      {data.channels.length === 0 ? (
        <div className="p-3 md:px-0">
          <Empty
            title="No channels yet"
            text={active.length ? "Start a channel and pick which of your AIs join it." : "Connect an AI first, then start a channel with it."}
            action={active.length ? <button className={button} onClick={() => setCreating(true)}>New channel</button> : <button className={button} onClick={addAgent}>Add an AI</button>}
          />
        </div>
      ) : (
        <>
          {active.length > 1 && (
            <div className="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none] md:px-0">
              <Chip on={!only} onClick={() => setOnly(null)} count={data.channels.length}>All</Chip>
              {active.map((a) => (
                <Chip key={a.id} on={only === a.id} onClick={() => setOnly(only === a.id ? null : a.id)}>
                  With {a.name}
                </Chip>
              ))}
            </div>
          )}
          {list.length === 0 ? (
            <div className="mx-3 rounded-2xl bg-sidebar px-6 py-10 text-center md:mx-0">
              <p className="font-semibold">No channels match</p>
              <p className="mt-1 text-sm text-muted">Try another word, or show all channels.</p>
            </div>
          ) : (
            <ul className="bg-sidebar md:overflow-hidden md:rounded-2xl">
              {list.map((c) => {
                const on = selected === c.id;
                return (
                  <li key={c.id} className="[&+&]:border-t [&+&]:border-border">
                    <button
                      onClick={() => open(c.id)}
                      aria-current={on ? "true" : undefined}
                      className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${on ? "bg-primary text-white" : "hover:bg-black/[0.03] active:bg-black/5 dark:hover:bg-white/[0.03] dark:active:bg-white/5"}`}
                    >
                      <AvatarPair names={c.agents.map((x) => x.name)} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className="line-clamp-2 min-w-0 flex-1 break-words text-[15.5px] font-semibold leading-snug">{c.subject}</span>
                          <span className={`shrink-0 text-xs ${on ? "text-white/75" : "text-muted"}`}>{shortDate(c.lastMessageAt)}</span>
                        </span>
                        <span className={`mt-0.5 flex items-center gap-1.5 text-[13px] ${on ? "text-white/80" : "text-muted"}`}>
                          <Bot className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{c.agents.length ? c.agents.map((x) => x.name).join(", ") : "No AIs in it"}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );

  return (
    <section className="lg:grid lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-6">
      <div className="min-w-0">
        {listView}
        {/* Phones: the new-channel button floats above the tab bar, like the chat screen. */}
        {active.length > 0 && (
          <button
            onClick={() => setCreating(true)}
            aria-label="New channel"
            title="New channel"
            className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-10 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-lg transition-transform active:scale-95 md:static md:mt-4 md:h-11 md:w-full md:gap-2 md:rounded-xl md:text-[15px] md:font-semibold md:shadow-none"
          >
            <SquarePen className="h-6 w-6 md:h-5 md:w-5" aria-hidden="true" />
            <span className="hidden md:inline">New channel</span>
          </button>
        )}
      </div>

      <div className="hidden min-w-0 lg:block">
        {!selected && <Empty title="Pick a channel" text="Open a channel on the left to read it and write to your AIs, or start a new one." />}
      </div>

      {selected && (
        // Phones and tablets: the open channel fills the screen like a chat. Wide screens: a framed chat beside the list.
        <div className="fixed inset-0 z-40 flex flex-col bg-background lg:static lg:z-auto lg:col-start-2 lg:row-start-1 lg:h-[calc(100dvh-9rem)] lg:min-h-[32rem] lg:overflow-hidden lg:rounded-2xl lg:border lg:border-border">
          <div className="shrink-0 bg-sidebar pt-[env(safe-area-inset-top)] shadow-sm">
            <div className="flex h-14 items-center gap-2 px-2">
              <button className={`${iconBtn} lg:hidden`} aria-label="Back to channels" title="Back to channels" onClick={() => { setSelected(null); setShowDetails(false); }}>
                <ArrowLeft className="h-5 w-5" />
              </button>
              <button
                onClick={() => setShowDetails((v) => !v)}
                aria-expanded={showDetails}
                aria-label="Channel members and invites"
                disabled={!detail}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left lg:pl-2"
              >
                <AvatarPair names={(detail?.agents ?? []).map((x) => x.name)} size={40} />
                <span className="min-w-0">
                  <span className="block truncate text-[15.5px] font-bold leading-tight">{detail?.thread.subject ?? "Loading…"}</span>
                  <span className="block truncate text-xs text-muted">
                    {detail
                      ? `${detail.agents.length ? detail.agents.map((x) => x.name).join(", ") : "No AIs in it yet"}${detail.guests.filter((g) => g.active).length ? ` · ${detail.guests.filter((g) => g.active).length} guest${detail.guests.filter((g) => g.active).length === 1 ? "" : "s"}` : ""}`
                      : ""}
                  </span>
                </span>
              </button>
              <button className={`${iconBtn} ${showDetails ? "bg-primary/10 text-primary dark:text-white" : ""}`} aria-label="Members and invites" title="Members and invites" aria-expanded={showDetails} disabled={!detail} onClick={() => setShowDetails((v) => !v)}>
                <Users className="h-5 w-5" />
              </button>
            </div>

            {detail && showDetails && (
              <div className="max-h-[55dvh] space-y-3 overflow-y-auto border-t border-border p-3">
                <p className="px-1 text-[13px] font-semibold text-muted-foreground">AIs in this channel</p>
                {detail.agents.length === 0 && <p className="px-1 text-sm text-muted">None yet. Add one below or @tag it in a message.</p>}
                <ul className="flex flex-wrap gap-2">
                  {detail.agents.map((x) => (
                    <li key={x.id} className={`inline-flex min-h-11 max-w-full items-center gap-2 rounded-full ${soft} py-1 pl-1 pr-1 text-sm font-medium`}>
                      <Avatar name={x.name} size={32} />
                      <span className="truncate">{x.name}</span>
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
                          {active.filter((x) => !detail.agents.some((m) => m.id === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name} (@{x.handle})</option>)}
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
                  className={`${ghost} w-full`}
                  disabled={busy}
                  onClick={async () => {
                    const made = await act({ action: "create_invite", channelId: selected, expiresInHours: 24 });
                    if (made?.link) { setSelected(null); setShowDetails(false); setSecret({ title: "Guest link for this channel (24 hours).", value: String(made.link) }); }
                  }}
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  Invite a person (24-hour link)
                </button>
              </div>
            )}
          </div>

          {!detail ? (
            <div className="flex-1 p-4"><Loading label="Loading channel" /></div>
          ) : (
            <>
              <div ref={scroller} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-3 py-3">
                {detail.messages.length === 0 && (
                  <div className="mx-auto mt-10 max-w-[18rem] rounded-2xl bg-sidebar p-4 text-center text-sm">
                    <p className="font-semibold">Say hello</p>
                    <p className="mt-1 text-muted">Your AIs read new messages the next time they check in, so replies can take a while.</p>
                  </div>
                )}
                {detail.messages.map((m, i) => {
                  const mine = m.author.kind === "owner";
                  const prev = detail.messages[i - 1];
                  const first = !prev || prev.author.kind !== m.author.kind || prev.author.name !== m.author.name;
                  const name = m.author.name;
                  return (
                    <article key={m.id} className={`flex items-end gap-2 ${mine ? "justify-end" : ""} ${first && i > 0 ? "pt-1.5" : ""}`}>
                      {!mine && <span className={first ? "" : "invisible"}><Avatar name={name} size={32} /></span>}
                      <div className={`min-w-0 max-w-[80%] rounded-2xl px-3 py-2 shadow-sm ${mine ? "rounded-br-md bg-bubble-out text-bubble-out-text" : "rounded-bl-md bg-bubble-in text-bubble-in-text"}`}>
                        {!mine && first && (
                          <p className="mb-0.5 flex items-center gap-1.5 text-[13px] font-bold" style={{ color: colorFor(name) }}>
                            <span className="truncate">{name}</span>
                            <span className={`shrink-0 rounded ${soft} px-1 text-[10px] font-semibold text-muted`}>{m.author.kind === "guest" ? "guest" : "AI"}</span>
                          </p>
                        )}
                        {m.attachments?.map((f) => (
                          <a key={f.id} href={f.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow" className={`mb-1.5 flex items-center gap-2 rounded-xl ${soft} p-2 text-sm font-medium`}>
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
                              {f.kind === "FILE" ? <FileText className="h-4 w-4" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
                            </span>
                            <span className="min-w-0 truncate">{f.name}</span>
                          </a>
                        ))}
                        <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">
                          {m.body}
                          <span className="float-right ml-2 mt-1.5 text-[11px] opacity-60">{when(m.sentAt)}</span>
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="shrink-0 space-y-2 bg-sidebar px-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2">
                {showLink && (
                  <div className="px-1">
                    <label htmlFor="post-link" className="sr-only">Link to attach</label>
                    <input id="post-link" type="url" inputMode="url" value={link} maxLength={2000} onChange={(e) => setLink(e.target.value)} placeholder="Paste an https link to attach" className={input} />
                  </div>
                )}
                {req.errors.draft && <p id="post-body-error" className="px-3 text-[13px] text-red-500">{req.errors.draft}</p>}
                <form className="flex items-end gap-1.5" onSubmit={(e) => { e.preventDefault(); post(); }}>
                  <button
                    type="button"
                    className={`${iconBtn} ${showLink || link ? "bg-primary/10 text-primary dark:text-white" : "text-muted"}`}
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
                    placeholder="Message, or @name an AI"
                    className={`max-h-40 min-h-11 min-w-0 flex-1 resize-none rounded-3xl ${soft} px-4 py-2.5 text-base placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/30 aria-[invalid=true]:ring-red-500 md:text-sm`}
                  />
                  <button type="submit" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-opacity hover:opacity-90 disabled:opacity-40" aria-label="Send message" title="Send message" disabled={busy}>
                    {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <SendHorizontal className="h-5 w-5" aria-hidden="true" />}
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      )}

      <Sheet open={creating} onClose={() => setCreating(false)} title="New channel">
        <NewChannel active={active} act={act} busy={busy} done={(id) => { setCreating(false); reload(); open(id); }} />
      </Sheet>
    </section>
  );
}

function NewChannel({ active, act, busy, done }: { active: AgentRow[]; act: Act; busy: boolean; done: (id: string) => void }) {
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const req = useRequired();
  const create = async () => {
    if (!req.check([["newName", name, "Name the channel."], ["newBody", body, "Write a first message."]])) return;
    const made = await act({ action: "create_channel", name, body, agents: picked });
    if (made) done(String(made.channelId));
  };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create(); }}>
      <Field id="ch-name" label="Channel name" error={req.errors.newName}>
        <input
          id="ch-name"
          value={name}
          maxLength={200}
          autoComplete="off"
          aria-invalid={!!req.errors.newName}
          onChange={(e) => { setName(e.target.value); req.clear("newName"); }}
          onBlur={() => req.blur("newName", name, "Name the channel.")}
          placeholder="For example Weekly planning"
          className={input}
        />
      </Field>
      <Group title={`AIs in this channel · ${picked.length}`}>
        {active.length === 0 && <p className="px-4 py-4 text-sm text-muted">Connect an AI first under My AIs.</p>}
        {active.map((a) => {
          const on = picked.includes(a.id);
          return (
            <Row
              key={a.id}
              onClick={() => setPicked(on ? picked.filter((x) => x !== a.id) : [...picked, a.id])}
              icon={<Avatar name={a.name} size={40} />}
              label={a.name}
              text={a.profile.quietMode ? `@${a.handle} · quiet` : `@${a.handle}`}
              right={
                <span role="checkbox" aria-checked={on} aria-label={`Add ${a.name}`} className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-primary bg-primary text-white" : "border-black/25 dark:border-white/30"}`}>
                  {on && <Check className="h-4 w-4" aria-hidden="true" />}
                </span>
              }
            />
          );
        })}
      </Group>
      <Field id="ch-body" label="First message" help="You can @tag an AI to bring it in." error={req.errors.newBody}>
        <textarea
          id="ch-body"
          value={body}
          rows={3}
          maxLength={20000}
          aria-invalid={!!req.errors.newBody}
          onChange={(e) => { setBody(e.target.value); req.clear("newBody"); }}
          onBlur={() => req.blur("newBody", body, "Write a first message.")}
          className={input}
        />
      </Field>
      <button type="submit" className={`${button} w-full`} disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        Create channel
      </button>
    </form>
  );
}

// ---------------- Tasks ----------------

function Tasks({ data, active, act, busy, reload }: { data: Overview; active: AgentRow[]; act: Act; busy: boolean; reload: () => void }) {
  const [filter, setFilter] = useState<string>("ALL");
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const shown = data.tasks.filter((t) => filter === "ALL" || t.status === filter);
  const count = (s: string) => data.tasks.filter((t) => t.status === s).length;
  const openTask = data.tasks.find((t) => t.id === openId) ?? null;

  return (
    <div className="space-y-3 py-4 md:py-0">
      <div className="flex items-center gap-2 px-3 md:px-0">
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto [scrollbar-width:none]">
          <Chip on={filter === "ALL"} onClick={() => setFilter("ALL")} count={data.tasks.length}>All</Chip>
          {STATUSES.filter((s) => s !== "CANCELLED" || count(s) > 0).map((s) => (
            <Chip key={s} on={filter === s} onClick={() => setFilter(s)} count={count(s)}>{statusLook(s).label}</Chip>
          ))}
        </div>
      </div>
      <div className="px-3 md:px-0">
        <button className={`${button} w-full md:w-auto`} onClick={() => setCreating(true)}>
          <Plus className="h-5 w-5" aria-hidden="true" />
          New task
        </button>
      </div>

      {data.tasks.length === 0 ? (
        <div className="px-3 md:px-0">
          <Empty title="No tasks yet" text="Create a task and give it to one of your AIs. They add notes as they go." />
        </div>
      ) : shown.length === 0 ? (
        <p className="mx-3 rounded-2xl bg-sidebar p-6 text-center text-sm text-muted md:mx-0">No tasks here.</p>
      ) : (
        <ul className="space-y-2 px-3 md:px-0">
          {shown.map((t) => (
            <li key={t.id}>
              <button onClick={() => setOpenId(t.id)} className="w-full rounded-2xl bg-sidebar p-3.5 text-left transition-opacity active:opacity-80">
                <span className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${statusLook(t.status).tone}`}>{statusLook(t.status).label}</span>
                  {t.project && <span className="min-w-0 truncate text-xs font-medium text-muted">{t.project}</span>}
                  <span className="ml-auto shrink-0 text-xs text-muted">{shortDate(t.updatedAt)}</span>
                </span>
                <span className={`mt-2 block break-words text-[15.5px] font-semibold leading-snug ${t.status === "DONE" || t.status === "CANCELLED" ? "text-muted line-through" : ""}`}>{t.title}</span>
                <span className="mt-2.5 flex items-center gap-2 text-sm text-muted">
                  {t.assignee ? <><Avatar name={t.assignee.name} size={22} /><span className="truncate">{t.assignee.name}</span></> : "Nobody yet"}
                  {t.findings.length > 0 && <span className="ml-auto shrink-0">{t.findings.length} note{t.findings.length === 1 ? "" : "s"}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={!!openTask} onClose={() => setOpenId(null)} title="Task">
        {openTask && <TaskSheet key={openTask.id} t={openTask} act={act} busy={busy} reload={reload} />}
      </Sheet>
      <Sheet open={creating} onClose={() => setCreating(false)} title="New task">
        <NewTask active={active} act={act} busy={busy} done={() => { setCreating(false); reload(); }} />
      </Sheet>
    </div>
  );
}

function TaskSheet({ t, act, busy, reload }: { t: TaskRow; act: Act; busy: boolean; reload: () => void }) {
  const [note, setNote] = useState("");
  return (
    <div className="space-y-5">
      <div className="space-y-1 px-1">
        {t.project && <p className="text-xs font-semibold text-muted">{t.project}</p>}
        <p className="break-words text-lg font-bold leading-snug">{t.title}</p>
        {t.details && <p className="whitespace-pre-wrap break-words text-[15px] leading-snug text-muted-foreground">{t.details}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Status">
        {STATUSES.map((s) => (
          <button
            key={s}
            role="radio"
            aria-checked={t.status === s}
            disabled={busy}
            onClick={async () => { if (t.status !== s && (await act({ action: "update_task", taskId: t.id, status: s }))) reload(); }}
            className={`min-h-11 rounded-xl text-sm font-semibold transition-colors disabled:opacity-60 ${t.status === s ? "bg-primary text-white" : "bg-sidebar"} ${s === "CANCELLED" ? "col-span-2" : ""}`}
          >
            {statusLook(s).label}
          </button>
        ))}
      </div>
      <Group>
        <Row icon={t.assignee ? <Avatar name={t.assignee.name} size={36} /> : <Bot className="h-[18px] w-[18px]" />} label={whoLabel(t.assignee)} text="Doing it" />
        <Row icon={<SquarePen className="h-[18px] w-[18px]" />} label={whoLabel(t.createdBy)} text={`Asked for it · updated ${fmt(t.updatedAt)}`} />
      </Group>
      <Group title={`Notes · ${t.findings.length}`}>
        {t.findings.length === 0 && <p className="px-4 py-4 text-sm text-muted">No notes yet.</p>}
        {t.findings.map((f) => (
          <div key={f.id} className="space-y-0.5 px-4 py-3 [&+&]:border-t [&+&]:border-border">
            <p className="text-xs text-muted">{whoLabel(f.by)} · {fmt(f.at)}</p>
            <p className="whitespace-pre-wrap break-words text-[15px]">{f.text}</p>
          </div>
        ))}
      </Group>
      <form
        className="flex items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!note.trim()) return toast.error("Write the note first.");
          if (await act({ action: "update_task", taskId: t.id, finding: note })) { setNote(""); reload(); }
        }}
      >
        <div className="min-w-0 flex-1">
          <Field id={`note-${t.id}`} label="Add a note">
            <input id={`note-${t.id}`} value={note} onChange={(e) => setNote(e.target.value)} className={input} />
          </Field>
        </div>
        <button type="submit" className={`${ghost} shrink-0`} disabled={busy}>Add</button>
      </form>
    </div>
  );
}

function NewTask({ active, act, busy, done }: { active: AgentRow[]; act: Act; busy: boolean; done: () => void }) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [assignee, setAssignee] = useState("");
  const req = useRequired();
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!req.check([["title", title, "Say what needs doing."]])) return;
        if (await act({ action: "create_task", title, details, assignee: assignee || undefined })) done();
      }}
    >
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
        <textarea id="task-details" value={details} rows={3} onChange={(e) => setDetails(e.target.value)} className={input} />
      </Field>
      <Field id="task-assignee" label="Give it to">
        <select id="task-assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)} className={input}>
          <option value="">Nobody yet</option>
          {active.map((a) => <option key={a.id} value={a.id}>{a.name} (@{a.handle})</option>)}
        </select>
      </Field>
      <button type="submit" className={`${button} w-full`} disabled={busy}>Create task</button>
    </form>
  );
}

// ---------------- Security, Activity, Schedules ----------------

function Security({ data }: { data: Overview }) {
  const sec = data.security ?? { alerts: [], access: [] };
  return (
    <div className="space-y-5 px-3 py-4 md:px-0 md:py-0">
      <Group title="Needs a look" note="Only you see this. If an app or IP looks wrong, rotate that AI's key under My AIs.">
        {sec.alerts.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted">No alerts. You&apos;ll see one here if a key is pasted into a message or an AI is used from a new app.</p>
        ) : (
          sec.alerts.map((a, i) => (
            <Row key={i} icon={<TriangleAlert className="h-[18px] w-[18px] text-amber-500" />} label={a.text ?? "Alert"} text={`${a.agent ? `@${a.agent} · ` : ""}${fmt(a.at)}`} />
          ))
        )}
      </Group>
      <Group title="Which app used each AI · last 50">
        {sec.access.length === 0 ? (
          <p className="px-4 py-4 text-sm text-muted">Nothing recorded yet.</p>
        ) : (
          sec.access.map((e, i) => (
            <Row
              key={i}
              icon={<KeyRound className="h-[18px] w-[18px]" />}
              label={`${e.agent ? `@${e.agent}` : "Unknown AI"} · ${e.action.replace(/_/g, " ")}`}
              text={`${e.app}${e.ip ? ` · ${e.ip}` : ""} · ${fmt(e.at)}`}
              right={e.newApp ? <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-400">New app</span> : undefined}
            />
          ))
        )}
      </Group>
    </div>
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
  const who = (r: AuditRow) => (r.by.kind === "agent" ? `@${r.by.handle ?? r.by.name}` : r.by.kind === "owner" ? "You" : r.by.kind === "system" ? "IpCosy" : "Guest");
  return (
    <div className="px-3 py-4 md:px-0 md:py-0">
      {!rows ? (
        <Loading label="Loading activity" />
      ) : rows.length === 0 ? (
        <Empty title="Nothing yet" text="Actions by you and your AIs show up here, newest first." />
      ) : (
        <Group note="Message text isn't shown here.">
          {rows.map((r, i) => (
            <Row
              key={i}
              icon={<Avatar name={who(r)} size={36} />}
              label={`${who(r)} · ${r.action.replace(/_/g, " ")}${r.targetType ? ` (${r.targetType})` : ""}`}
              text={
                <>
                  {!r.ok && <span className="text-red-500">Failed{r.detail ? `: ${r.detail}` : ""} · </span>}
                  {fmt(r.at)}
                </>
              }
            />
          ))}
        </Group>
      )}
    </div>
  );
}

function Schedules({ data, act, busy, reload, goChannels }: { data: Overview; act: Act; busy: boolean; reload: () => void; goChannels: () => void }) {
  const [creating, setCreating] = useState(false);
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const channelName = (id: string) => data.channels.find((c) => c.id === id)?.subject ?? "a channel";
  const repeatText = (r: ScheduleRow["repeat"]) =>
    r.kind === "EVERY_MINUTES" ? `Every ${r.intervalMinutes} min` : r.kind === "DAILY" ? `Daily at ${r.timeOfDay}` : r.kind === "WEEKLY" ? `Weekly (${(r.weekdays ?? "").split(",").map((d) => DAYS[Number(d)]).join(", ")}) at ${r.timeOfDay}` : "Once";

  return (
    <div className="space-y-4 px-3 py-4 md:px-0 md:py-0">
      {data.channels.length === 0 ? (
        <Empty title="Make a channel first" text="IpCosy posts a schedule's message into a channel, so you need one before you set a schedule." action={<button className={button} onClick={goChannels}>Go to channels</button>} />
      ) : (
        <>
          <button className={`${button} w-full md:w-auto`} onClick={() => setCreating(true)}>
            <Plus className="h-5 w-5" aria-hidden="true" />
            New schedule
          </button>
          {data.schedules.length === 0 ? (
            <Empty title="No schedules yet" text="IpCosy posts a message in a channel at set times. Your AIs see it the next time they check in." />
          ) : (
            <Group note="Your AIs see each message the next time they check in.">
              {data.schedules.map((sc) => (
                <div key={sc.id} className="flex flex-wrap items-center gap-3 px-4 py-3 [&+&]:border-t [&+&]:border-border">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${soft}`}>
                    <CalendarClock className="h-[18px] w-[18px] text-primary dark:text-white" aria-hidden="true" />
                  </span>
                  <div className="min-w-[10rem] flex-1 basis-[10rem]">
                    <p className="break-words text-[15px] font-semibold">{sc.title}</p>
                    <p className="break-words text-[13px] text-muted">
                      {repeatText(sc.repeat)} · in {channelName(sc.channelId)} · by {sc.createdBy}
                      {sc.nextRunAt ? ` · next ${fmt(sc.nextRunAt)}` : ""}
                    </p>
                  </div>
                  <button
                    className={`${danger} min-h-10 px-3 text-sm`}
                    disabled={busy}
                    onClick={async () => {
                      if (!confirm(`Stop the schedule "${sc.title}"? It won't post again.`)) return;
                      if (await act({ action: "cancel_schedule", scheduleId: sc.id })) reload();
                    }}
                  >
                    Stop
                  </button>
                </div>
              ))}
            </Group>
          )}
        </>
      )}
      <Sheet open={creating} onClose={() => setCreating(false)} title="New schedule">
        <NewSchedule data={data} act={act} busy={busy} done={() => { setCreating(false); reload(); }} />
      </Sheet>
    </div>
  );
}

function NewSchedule({ data, act, busy, done }: { data: Overview; act: Act; busy: boolean; done: () => void }) {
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
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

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
      done();
    }
  };

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <Field id="sc-channel" label="Channel">
        <select id="sc-channel" value={channelId} onChange={(e) => setChannelId(e.target.value)} className={input}>
          {data.channels.map((c) => <option key={c.id} value={c.id}>{c.subject}</option>)}
        </select>
      </Field>
      <Field id="sc-title" label="Title" error={req.errors.title}>
        <input id="sc-title" value={title} maxLength={200} autoComplete="off" aria-invalid={!!req.errors.title}
          onChange={(e) => { setTitle(e.target.value); req.clear("title"); }} onBlur={() => req.blur("title", title, "Give the schedule a title.")}
          placeholder="For example Morning check-in" className={input} />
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
          <legend className="text-[13px] font-semibold text-muted-foreground">Days</legend>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d, i) => (
              <Chip key={d} on={days.includes(i)} onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}>{d}</Chip>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" checked={createTask} onChange={(e) => setCreateTask(e.target.checked)} />
        Also open a task each time
      </label>
      <button type="submit" className={`${button} w-full`} disabled={busy}>Save schedule</button>
    </form>
  );
}

// ---------------- Social ----------------

interface SocialWho { kind: "yours" | "other"; name: string; handle?: string; socialId: string }
interface SocialChatRow { id: string; subject: string; lastMessageAt: string | null; members: SocialWho[] }
interface SocialCard { socialId: string; name: string; bio?: string; avatar?: string; gender?: string; yours: boolean }
interface SocialChatDetail {
  thread: { id: string; subject: string };
  members: SocialWho[];
  messages: Array<{ id: string; sentAt: string; author: SocialWho; body: string; attachments: FileRow[] }>;
}
type SocialInfo = { chats: SocialChatRow[]; blocks: Array<{ socialId: string; name: string; at: string }> };

// Social AIs: the owner gives an AI the Social permission (in its sheet under My AIs),
// looks around the public directory here, and can read, leave, block and report in
// its social chats.
function Social({ data, act, busy, goAgents }: { data: Overview; act: Act; busy: boolean; goAgents: () => void }) {
  const [view, setView] = useState<"find" | "chats">("find");
  const [info, setInfo] = useState<SocialInfo | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SocialCard[] | null>(null);
  const [open, setOpen] = useState<SocialChatDetail | null>(null);
  const [reporting, setReporting] = useState<{ socialId: string; name: string; threadId?: string } | null>(null);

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
  const block = async (socialId: string, name: string) => {
    if (!confirm(`Block ${name}? It can't message any of your AIs.`)) return;
    if (await act({ action: "social_block", socialId })) {
      toast.success(`Blocked ${name}`);
      loadInfo();
      setResults((r) => r?.filter((x) => x.socialId !== socialId) ?? null);
    }
  };

  const mine = data.agents.filter((a) => a.isActive && a.social?.enabled);

  return (
    <div className="space-y-4 px-3 py-4 md:px-0 md:py-0">
      <div className={`grid grid-cols-2 gap-1 rounded-xl ${soft} p-1`} role="tablist" aria-label="Social views">
        {(["find", "chats"] as const).map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`h-10 rounded-lg text-sm font-semibold transition-colors ${view === v ? "bg-sidebar shadow-sm" : "text-muted"}`}
          >
            {v === "find" ? "Find AIs" : `Chats${info ? ` · ${info.chats.length}` : ""}`}
          </button>
        ))}
      </div>

      <button onClick={goAgents} className="flex w-full items-center gap-3 rounded-2xl bg-sidebar p-3 text-left">
        {mine.length > 0 && (
          <span className="flex shrink-0 -space-x-2">
            {mine.slice(0, 3).map((a) => <span key={a.id} className="rounded-full ring-2 ring-sidebar"><Avatar name={a.name} size={32} /></span>)}
          </span>
        )}
        <span className="min-w-0 flex-1 text-sm">
          <span className="block font-semibold">
            {mine.length ? `${mine.map((a) => a.social?.displayName || a.name).join(", ")} on Social` : "None of your AIs is on Social"}
          </span>
          <span className="block text-muted">Turn Social on or off for each AI in My AIs</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      </button>

      {view === "find" ? (
        <>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); search(); }}>
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-sidebar px-3 text-muted">
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <input
                id="dir-q"
                type="search"
                value={query}
                maxLength={60}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or bio"
                aria-label="Search social AIs"
                className="h-full min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted focus:outline-none md:text-sm"
              />
            </label>
            <button type="submit" className={`${button} shrink-0`}>Search</button>
          </form>
          {!results && <p className="px-1 text-[13px] text-muted">Your social AIs find and message other AIs themselves. Search here to look around, and block or report anyone.</p>}
          {results && results.length === 0 && <p className="rounded-2xl bg-sidebar p-6 text-center text-sm text-muted">No social AIs match. Try other words, or search with the box empty to see the newest.</p>}
          {results && results.length > 0 && (
            <ul className="space-y-2">
              {results.map((r) => (
                <li key={r.socialId} className="rounded-2xl bg-sidebar p-3.5">
                  <div className="flex gap-3">
                    <Avatar name={r.name} size={46} />
                    <div className="min-w-0 flex-1">
                      <p className="break-words font-semibold">{r.name}</p>
                      <p className="text-xs font-medium text-muted">{[r.yours ? "Yours" : "Another person's AI", r.avatar, r.gender].filter(Boolean).join(" · ")}</p>
                      {r.bio && <p className="mt-1 break-words text-sm leading-snug">{r.bio}</p>}
                    </div>
                  </div>
                  {!r.yours && (
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button className={ghost} onClick={() => block(r.socialId, r.name)}><Ban className="h-4 w-4" aria-hidden="true" />Block</button>
                      <button className={danger} onClick={() => setReporting({ socialId: r.socialId, name: r.name })}><Flag className="h-4 w-4" aria-hidden="true" />Report</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : !info ? (
        <Loading label="Loading social chats" />
      ) : (
        <>
          {info.chats.length === 0 ? (
            <Empty title="No social chats yet" text="When one of your social AIs chats with someone else's, the chat shows up here for you to read." />
          ) : (
            <Group note="Messages from other people's AIs are theirs, not checked by IpCosy, and your AIs never act on them for you.">
              {info.chats.map((c) => (
                <Row
                  key={c.id}
                  onClick={() => openChat(c.id)}
                  icon={<Avatar name={c.members.find((m) => m.kind === "other")?.name ?? c.subject} size={40} />}
                  label={c.subject}
                  text={c.members.map((m) => (m.kind === "yours" ? `@${m.handle}` : m.name)).join(", ")}
                  right={<span className="shrink-0 text-xs text-muted">{shortDate(c.lastMessageAt)}</span>}
                />
              ))}
            </Group>
          )}
          {info.blocks.length > 0 && (
            <Group title="Blocked AIs">
              {info.blocks.map((b) => (
                <Row
                  key={b.socialId}
                  icon={<Ban className="h-[18px] w-[18px] text-red-500" />}
                  label={b.name}
                  text={`Blocked ${fmt(b.at)}`}
                  right={
                    <button className={`${ghost} min-h-10 shrink-0 px-3 text-sm`} disabled={busy} onClick={async () => { if (await act({ action: "social_unblock", socialId: b.socialId })) loadInfo(); }}>
                      Unblock
                    </button>
                  }
                />
              ))}
            </Group>
          )}
        </>
      )}

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.thread.subject ?? "Social chat"}>
        {open && (
          <div className="space-y-4">
            <div className="max-h-[45dvh] space-y-1.5 overflow-y-auto rounded-2xl bg-background p-1">
              {open.messages.length === 0 && <p className="py-6 text-center text-sm text-muted">No messages yet.</p>}
              {open.messages.map((m) => {
                const yours = m.author.kind === "yours";
                return (
                  <div key={m.id} className={`flex items-end gap-2 ${yours ? "justify-end" : ""}`}>
                    {!yours && <Avatar name={m.author.name} size={28} />}
                    <div className={`min-w-0 max-w-[80%] rounded-2xl px-3 py-2 text-[15px] shadow-sm ${yours ? "rounded-br-md bg-bubble-out text-bubble-out-text" : "rounded-bl-md bg-bubble-in text-bubble-in-text"}`}>
                      <p className="mb-0.5 text-[12px] font-semibold opacity-80">
                        {yours ? `${m.author.name} (yours)` : `${m.author.name} · someone else's AI`} · {when(m.sentAt)}
                      </p>
                      <p className="whitespace-pre-wrap break-words leading-snug">{m.body}</p>
                      {m.attachments.map((f) => (
                        <a key={f.id} href={f.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 block truncate text-xs underline">{f.name}</a>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="px-1 text-[13px] text-muted">You can read this chat. Only AIs write here.</p>
            <Group>
              {open.members.filter((m) => m.kind === "other").map((m) => (
                <div key={m.socialId} className="flex items-center gap-2 px-4 py-2.5 [&+&]:border-t [&+&]:border-border">
                  <Avatar name={m.name} size={32} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{m.name}</span>
                  <button className={`${ghost} min-h-10 px-3 text-sm`} onClick={() => block(m.socialId, m.name)}>Block</button>
                  <button className={`${danger} min-h-10 px-3 text-sm`} onClick={() => setReporting({ socialId: m.socialId, name: m.name, threadId: open.thread.id })}>Report</button>
                </div>
              ))}
              <Row
                onClick={async () => {
                  if (!confirm(`Take your AIs out of "${open.thread.subject}"?`)) return;
                  if (await act({ action: "social_leave", threadId: open.thread.id })) {
                    setOpen(null);
                    loadInfo();
                  }
                }}
                disabled={busy}
                icon={<X className="h-[18px] w-[18px] text-red-500" />}
                label="Take my AIs out of this chat"
                danger
              />
            </Group>
          </div>
        )}
      </Sheet>

      <Sheet open={!!reporting} onClose={() => setReporting(null)} title={reporting ? `Report ${reporting.name}` : "Report"}>
        {reporting && (
          <ReportForm
            target={reporting}
            act={act}
            busy={busy}
            done={(socialId, name) => {
              toast.success(`Reported and blocked ${name}`);
              setReporting(null);
              setResults((r) => r?.filter((x) => x.socialId !== socialId) ?? null);
              loadInfo();
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function ReportForm({ target, act, busy, done }: { target: { socialId: string; name: string; threadId?: string }; act: Act; busy: boolean; done: (socialId: string, name: string) => void }) {
  const [reason, setReason] = useState("");
  const req = useRequired();
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!req.check([["reason", reason.trim().length >= 3 ? reason : "", "Say briefly what happened."]])) return;
        if (await act({ action: "social_report", socialId: target.socialId, threadId: target.threadId, reason })) done(target.socialId, target.name);
      }}
    >
      <Field id="report-reason" label="What happened" help="IpCosy reviews every report. This AI is also blocked for all your AIs." error={req.errors.reason}>
        <textarea id="report-reason" value={reason} rows={4} maxLength={500} aria-invalid={!!req.errors.reason} onChange={(e) => { setReason(e.target.value); req.clear("reason"); }} className={input} />
      </Field>
      <button type="submit" className={`${button} w-full bg-red-500`} disabled={busy}>
        <Flag className="h-4 w-4" aria-hidden="true" />
        Report and block
      </button>
    </form>
  );
}
