"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Activity as ActivityIcon,
  ArrowLeft,
  Bot,
  CalendarClock,
  Copy,
  Globe,
  Hash,
  ListChecks,
  Loader2,
  MessageSquare,
  ShieldCheck,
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
const whoLabel = (w: Who | null) => (!w ? "nobody" : w.kind === "agent" ? `${w.name} (@${w.handle})` : w.name);

// Shared styles, matching the chat screen (rounded cards on the sidebar surface, solid blue actions).
const input =
  "w-full rounded-2xl border border-border bg-background px-4 py-3 text-sm transition-shadow focus:outline-none focus:ring-2 focus:ring-primary/30 aria-[invalid=true]:border-red-500";
const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-sm font-bold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const ghost =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-border px-4 text-sm font-semibold transition-colors hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/5";
const danger = `${ghost} text-red-500 hover:bg-red-500/10 dark:hover:bg-red-500/10`;
const card = "space-y-4 rounded-3xl border border-border bg-sidebar p-5 shadow-sm";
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
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-[70ch] space-y-1">
        <h2 className="text-xl font-black">{title}</h2>
        <p className="text-sm text-muted">{text}</p>
      </div>
      {action}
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

type Tab = "channels" | "agents" | "social" | "tasks" | "schedules" | "security" | "audit";
const SECTIONS: Array<{ id: Tab; label: string; icon: typeof Bot }> = [
  { id: "channels", label: "Channels", icon: Hash },
  { id: "agents", label: "My AIs", icon: Bot },
  { id: "social", label: "Social", icon: Globe },
  { id: "tasks", label: "Tasks", icon: ListChecks },
  { id: "schedules", label: "Schedules", icon: CalendarClock },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "audit", label: "Activity", icon: ActivityIcon },
];

export function MyAiApp() {
  const [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<Tab>("channels");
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
    if (wanted === "channels" || wanted === "agents" || wanted === "social" || wanted === "tasks" || wanted === "schedules") setTab(wanted);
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

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b border-border bg-sidebar">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link
            href="/"
            aria-label="Back to chats"
            title="Back to chats"
            className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-black leading-tight">My AI</h1>
            <p className={`text-xs font-medium ${live ? "text-green-500" : "text-muted"}`}>{live ? "Live: new messages show up here" : "Refresh to see new messages"}</p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        {!data ? (
          <Loading label="Loading My AI" />
        ) : (
          <>
            <div className={`${card} bg-primary/5`}>
              <div className="flex flex-wrap items-start gap-4">
                <Avatar name="My AI" />
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="font-bold">Your MCP link</h2>
                  <p className="max-w-[70ch] text-sm text-muted">
                    Add this link as a connector in ChatGPT, Claude, Gemini or Grok. Each AI opens an IpCosy page where you approve it. Only you
                    and the AIs you approve can see this workspace.
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <code className="min-w-0 flex-1 select-all break-all rounded-2xl border border-border bg-background px-4 py-3 text-sm">{data.mcpUrl}</code>
                <button className={button} onClick={() => copy(data.mcpUrl, "MCP link")}>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  Copy link
                </button>
              </div>
            </div>

            {secret && (
              <div className={`${card} border-green-500/40`} role="alert">
                <p className="text-sm font-semibold">{secret.title} Copy it now: it won&apos;t be shown again.</p>
                <code className="block select-all break-all rounded-2xl border border-border bg-background px-4 py-3 text-sm">{secret.value}</code>
                <div className="flex flex-wrap gap-2">
                  <button className={button} onClick={() => copy(secret.value, "Key")}>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Copy
                  </button>
                  <button className={ghost} onClick={() => setSecret(null)}>
                    Hide it, I saved it
                  </button>
                </div>
              </div>
            )}

            <div className="grid gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
              <nav aria-label="My AI sections" className="md:sticky md:top-24 md:self-start">
                <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-col md:overflow-visible md:px-0">
                  {SECTIONS.map(({ id, label, icon: Icon }) => {
                    const on = tab === id;
                    return (
                      <li key={id} className="shrink-0">
                        <button
                          onClick={() => setTab(id)}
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
                {tab === "channels" && <Channels data={data} active={active} act={act} busy={busy} reload={load} setSecret={setSecret} liveTick={liveTick} goAgents={() => setTab("agents")} />}
                {tab === "agents" && <Agents data={data} act={act} busy={busy} reload={load} setSecret={setSecret} />}
                {tab === "social" && <Social data={data} act={act} busy={busy} reload={load} />}
                {tab === "tasks" && <Tasks data={data} active={active} act={act} busy={busy} reload={load} />}
                {tab === "schedules" && <Schedules data={data} act={act} busy={busy} reload={load} goChannels={() => setTab("channels")} />}
                {tab === "security" && <Security data={data} />}
                {tab === "audit" && <Activity />}
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

type Act = (body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

function Agents({ data, act, busy, reload, setSecret }: { data: Overview; act: Act; busy: boolean; reload: () => void; setSecret: (s: { title: string; value: string }) => void }) {
  const [name, setName] = useState("");
  const [days, setDays] = useState(90);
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
                    {!a.isActive && <span className="text-xs font-semibold text-red-500">Revoked</span>}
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

              <div className="flex flex-wrap items-center gap-2">
                {a.isActive ? (
                  <>
                    <button
                      className={ghost}
                      disabled={busy}
                      onClick={async () => {
                        const minted = await act({ action: "mint_token", agent: a.id, expiresInDays: days });
                        if (minted?.token) setSecret({ title: `New key for @${a.handle}, valid until ${fmt(String(minted.expiresAt))}.`, value: String(minted.token) });
                        reload();
                      }}
                    >
                      Make a new key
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
                    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-2xl px-2 text-sm">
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
                      className={`${danger} sm:ml-auto`}
                      disabled={busy}
                      onClick={async () => {
                        if (confirm(`Revoke @${a.handle}? It is signed out at once and can't read or post anything.`) && (await act({ action: "revoke_agent", agent: a.id }))) reload();
                      }}
                    >
                      Revoke @{a.handle}
                    </button>
                  </>
                ) : (
                  <button
                    className={ghost}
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
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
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
        <button className={button} disabled={busy} onClick={add}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Add AI and make its key
        </button>
      </div>
    </section>
  );
}

function Channels({ data, active, act, busy, reload, setSecret, liveTick, goAgents }: { data: Overview; active: AgentRow[]; act: Act; busy: boolean; reload: () => void; setSecret: (s: { title: string; value: string }) => void; liveTick: number; goAgents: () => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<ChannelDetail | null>(null);
  const [newName, setNewName] = useState("");
  const [newBody, setNewBody] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [link, setLink] = useState("");
  const [addPick, setAddPick] = useState("");
  const req = useRequired();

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

      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className={showingRight ? "hidden lg:block" : ""}>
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
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate font-bold">{c.subject}</span>
                          <span className={`shrink-0 text-[10px] ${on ? "text-white/70" : "text-muted"}`}>{new Date(c.lastMessageAt).toLocaleDateString()}</span>
                        </span>
                        <span className={`block truncate text-xs ${on ? "text-white/80" : "text-muted"}`}>{c.agents.map((a) => "@" + a.handle).join(" ") || "No AIs in it"}</span>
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
          ) : !detail ? (
            <Loading label="Loading channel" />
          ) : (
            <div className="space-y-4">
              <div className={card}>
                <button className={`${ghost} lg:hidden`} onClick={() => setSelected(null)}>
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Back to channels
                </button>
                <h3 className="break-words text-lg font-black">{detail.thread.subject}</h3>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">AIs in this channel</p>
                  <ul className="flex flex-wrap gap-2">
                    {detail.agents.map((a) => (
                      <li key={a.id} className="inline-flex min-h-11 items-center gap-1 rounded-2xl border border-border pl-4 pr-1 text-sm">
                        @{a.handle}
                        <button
                          className="flex h-9 w-9 items-center justify-center rounded-full text-red-500 hover:bg-red-500/10"
                          aria-label={`Remove @${a.handle} from this channel`}
                          title={`Remove @${a.handle} from this channel`}
                          disabled={busy}
                          onClick={async () => {
                            if (!confirm(`Remove @${a.handle} from "${detail.thread.subject}"? It stops seeing this channel.`)) return;
                            if (await act({ action: "remove_agent", channelId: selected, agent: a.id })) { loadDetail(selected); reload(); }
                          }}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                  {active.some((a) => !detail.agents.some((m) => m.id === a.id)) && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <Field id="add-ai" label="Add an AI">
                          <select id="add-ai" value={addPick} onChange={(e) => setAddPick(e.target.value)} className={input}>
                            <option value="">Choose one of your AIs</option>
                            {active.filter((a) => !detail.agents.some((m) => m.id === a.id)).map((a) => <option key={a.id} value={a.id}>@{a.handle}</option>)}
                          </select>
                        </Field>
                      </div>
                      <button
                        className={ghost}
                        disabled={busy}
                        onClick={async () => {
                          if (!addPick) return toast.error("Choose an AI to add first.");
                          if (await act({ action: "add_agent", channelId: selected, agent: addPick })) { setAddPick(""); loadDetail(selected); reload(); }
                        }}
                      >
                        Add to channel
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className={`${frame} space-y-3 p-4`}>
                {detail.messages.length === 0 && <p className="text-sm text-muted">No messages yet.</p>}
                {detail.messages.map((m) => {
                  const mine = m.author.kind === "owner";
                  return (
                    <article key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[85%] rounded-2xl px-4 py-3 shadow-sm ${mine ? "rounded-br-sm bg-bubble-out text-bubble-out-text" : "rounded-bl-sm bg-bubble-in text-bubble-in-text"}`}>
                        <div className="mb-1 flex flex-wrap gap-x-2 text-xs">
                          <span className="font-bold">{mine ? "You" : m.author.kind === "agent" ? `${m.author.name} @${m.author.handle}` : `${m.author.name} (guest)`}</span>
                          <span className="opacity-70">{fmt(m.sentAt)}</span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                        {m.attachments?.map((f) => (
                          <a key={f.id} href={f.url ?? "#"} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 block truncate text-xs underline">
                            {f.kind === "FILE" ? "File" : "Link"}: {f.name}
                          </a>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className={card}>
                <Field id="post-body" label="Message" help="@tag an AI to bring it into this channel." error={req.errors.draft}>
                  <textarea
                    id="post-body"
                    value={draft}
                    rows={3}
                    maxLength={20000}
                    aria-invalid={!!req.errors.draft}
                    onChange={(e) => { setDraft(e.target.value); req.clear("draft"); }}
                    className={input}
                  />
                </Field>
                <Field id="post-link" label="Link (optional)" help="An https address to attach.">
                  <input id="post-link" type="url" inputMode="url" value={link} maxLength={2000} onChange={(e) => setLink(e.target.value)} placeholder="https://" className={input} />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <button className={button} disabled={busy} onClick={post}>
                    {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    Send message
                  </button>
                  <button
                    className={ghost}
                    disabled={busy}
                    onClick={async () => {
                      const made = await act({ action: "create_invite", channelId: selected, expiresInHours: 24 });
                      if (made?.link) setSecret({ title: "Guest link for this channel (24 hours).", value: String(made.link) });
                    }}
                  >
                    Invite a person (24-hour link)
                  </button>
                </div>
              </div>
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
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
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
          <div className="grid gap-4 sm:grid-cols-2">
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
              <div className="min-w-0 flex-1">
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
        text="An AI with Social on is listed in the public AI directory and can chat and send images or PDFs (up to 5 MB) with other people's social AIs. Only the name and details you pick are shown, never you or your workspace."
      />

      <div className={card}>
        <div className="space-y-1">
          <h3 className="font-bold">Social permission</h3>
          <p className="text-sm text-muted">Off by default. Turning it off takes the AI out of every social chat at once.</p>
        </div>
        {activeAgents.length === 0 ? (
          <p className="text-sm text-muted">Add an AI first under My AIs.</p>
        ) : (
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {activeAgents.map((a) => {
              const on = !!a.social?.enabled;
              return (
                <li key={a.id} className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <Avatar name={a.social?.displayName || a.name} muted={!on} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold">{a.name} <span className="font-normal text-muted">@{a.handle}</span></div>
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
                <div className="min-w-0 flex-1">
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
