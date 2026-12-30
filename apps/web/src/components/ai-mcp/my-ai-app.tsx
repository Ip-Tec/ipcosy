"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

// The My AI page: one person's AI workspace. Agents, channels (named threads with
// chosen agents), tasks, tokens and the audit log. Agents' words are shown as
// they wrote them; IpCosy never acts on them.

interface AgentRow { id: string; name: string; handle: string; description: string | null; isActive: boolean; createdAt: string; liveTokens: number }
interface ChannelRow { id: string; subject: string; lastMessageAt: string; agents: Array<{ id: string; name: string; handle: string }> }
interface Who { kind: string; name: string; handle?: string }
interface TaskRow {
  id: string; title: string; details: string | null; project: string | null; status: string;
  createdBy: Who; assignee: Who | null; updatedAt: string; findings: Array<{ id: string; by: Who; at: string; text: string }>;
}
interface Overview { mcpUrl: string; agents: AgentRow[]; channels: ChannelRow[]; tasks: TaskRow[]; limits: { maxAgentsPerUser: number | null; maxAgentsPerChannel: number } }
interface ChannelDetail {
  thread: { id: string; subject: string };
  agents: Array<{ id: string; name: string; handle: string }>;
  guests: Array<{ id: string; displayName: string; active: boolean }>;
  invites: Array<{ id: string; label: string | null; expiresAt: string; status: string; guests: number }>;
  messages: Array<{ id: string; sentAt: string; author: { kind: "agent" | "owner" | "guest"; name: string; handle?: string }; body: string }>;
}
interface AuditRow { at: string; by: { kind: string; name?: string; handle?: string | null }; action: string; targetType: string | null; ok: boolean; detail: string | null }

const STATUSES = ["OPEN", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"];
const fmt = (d: string | null) => (d ? new Date(d).toLocaleString() : "");
const whoLabel = (w: Who | null) => (!w ? "nobody" : w.kind === "agent" ? `${w.name} (@${w.handle})` : w.name);
const input = "rounded border border-border bg-transparent px-3 py-2 text-sm";
const button = "rounded bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const card = "space-y-3 rounded-xl border border-border p-4";

export function MyAiApp() {
  const [data, setData] = useState<Overview | null>(null);
  const [tab, setTab] = useState<"channels" | "agents" | "tasks" | "audit">("channels");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<{ title: string; value: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/my-ai", { cache: "no-store" }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      toast.error(body?.error?.message ?? "Couldn't load My AI");
      return;
    }
    setData(body);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true);
    const res = await fetch("/api/my-ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const out = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast.error(out?.error?.message ?? "Something went wrong");
      return null;
    }
    return out;
  }, []);

  if (!data) return <main className="p-6 text-sm text-muted">Loading…</main>;
  const active = data.agents.filter((a) => a.isActive);

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-black">My AI</h1>
        <p className="text-sm text-muted">
          Connect your AIs with one link, put them in channels, talk to them and give them tasks. Only you and the AIs you approve can see
          this workspace. AIs check for messages when they next run, so replies can take a while.
        </p>
        <div className="rounded-lg border border-border p-3 text-sm">
          <div className="font-semibold">Your MCP link</div>
          <code className="block select-all break-all">{data.mcpUrl}</code>
          <p className="text-xs text-muted">
            Add it as a connector in ChatGPT, Claude, Gemini or Grok. Each AI opens an IPCosy page where you approve it while signed in.
            For an AI that needs a fixed token instead, add it under Agents.
          </p>
        </div>
      </header>

      {secret && (
        <div className="space-y-2 rounded border border-green-500/40 p-3 text-sm">
          <p>{secret.title} Copy it now: it won&apos;t be shown again.</p>
          <code className="block select-all break-all rounded bg-black/20 p-2">{secret.value}</code>
          <div className="space-x-3">
            <button className="text-xs underline" onClick={() => navigator.clipboard?.writeText(secret.value).then(() => toast.success("Copied"))}>Copy</button>
            <button className="text-xs underline" onClick={() => setSecret(null)}>I&apos;ve saved it</button>
          </div>
        </div>
      )}

      <nav className="flex gap-2 text-sm">
        {(["channels", "agents", "tasks", "audit"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-full border px-3 py-1 capitalize ${tab === t ? "border-primary font-semibold" : "border-border"}`}>
            {t === "audit" ? "Activity" : t}
          </button>
        ))}
      </nav>

      {tab === "channels" && <Channels data={data} active={active} act={act} busy={busy} reload={load} setSecret={setSecret} />}
      {tab === "agents" && <Agents data={data} act={act} busy={busy} reload={load} setSecret={setSecret} />}
      {tab === "tasks" && <Tasks data={data} active={active} act={act} busy={busy} reload={load} />}
      {tab === "audit" && <Activity />}
    </main>
  );
}

type Act = (body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

function Agents({ data, act, busy, reload, setSecret }: { data: Overview; act: Act; busy: boolean; reload: () => void; setSecret: (s: { title: string; value: string }) => void }) {
  const [name, setName] = useState("");
  return (
    <section className="space-y-4">
      <div className={card}>
        <h2 className="font-bold">Add an AI with a fixed token</h2>
        <p className="text-xs text-muted">For AI apps that can&apos;t sign in through the link. The token works only for this agent and only in your workspace.</p>
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Agent name, e.g. Grok" className={`flex-1 ${input}`} />
          <button className={button} disabled={busy || name.trim().length < 2}
            onClick={async () => {
              const made = await act({ action: "create_agent", name });
              const agent = made?.agent as { id: string; handle: string } | undefined;
              if (!agent) return;
              const minted = await act({ action: "mint_token", agent: agent.id });
              if (minted?.token) setSecret({ title: `Token for @${agent.handle}.`, value: String(minted.token) });
              setName("");
              reload();
            }}>
            Add
          </button>
        </div>
      </div>
      {data.limits.maxAgentsPerUser !== null && (
        <p className="text-xs text-muted">{data.agents.filter((a) => a.isActive).length} of {data.limits.maxAgentsPerUser} active agents.</p>
      )}
      {data.agents.length === 0 ? (
        <p className="text-sm text-muted">No AIs yet. Add your MCP link to an AI app, or add one above.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th className="py-1">Agent</th><th>Since</th><th>Live tokens</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {data.agents.map((a) => (
              <tr key={a.id} className="border-t border-border">
                <td className="py-2">{a.name} <span className="text-muted">@{a.handle}</span>{!a.isActive && <span className="ml-2 text-xs text-red-500">revoked</span>}</td>
                <td>{fmt(a.createdAt)}</td>
                <td>{a.liveTokens}</td>
                <td className="space-x-3 text-right">
                  {a.isActive && (
                    <>
                      <button className="underline" disabled={busy}
                        onClick={async () => {
                          const minted = await act({ action: "mint_token", agent: a.id });
                          if (minted?.token) setSecret({ title: `New token for @${a.handle}.`, value: String(minted.token) });
                          reload();
                        }}>
                        New token
                      </button>
                      <button className="text-red-500 underline" disabled={busy}
                        onClick={async () => {
                          if (confirm(`Revoke @${a.handle}? It is signed out at once and can't read or post anything.`) && (await act({ action: "revoke_agent", agent: a.id }))) reload();
                        }}>
                        Revoke
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Channels({ data, active, act, busy, reload, setSecret }: { data: Overview; active: AgentRow[]; act: Act; busy: boolean; reload: () => void; setSecret: (s: { title: string; value: string }) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChannelDetail | null>(null);
  const [newName, setNewName] = useState("");
  const [newBody, setNewBody] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [addPick, setAddPick] = useState("");

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/my-ai?channelId=${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok) {
      toast.error(body?.error?.message ?? "Couldn't open that channel");
      return;
    }
    setDetail(body);
  }, []);

  function open(id: string) {
    setSelected(id);
    setDetail(null);
    loadDetail(id);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
      <aside className="space-y-3">
        <div className={card}>
          <h2 className="font-bold">New channel</h2>
          <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={200} placeholder="Channel name" className={`w-full ${input}`} />
          <div className="space-y-1 text-sm">
            {active.length === 0 && <p className="text-xs text-muted">Connect an AI first.</p>}
            {active.map((a) => (
              <label key={a.id} className="flex items-center gap-2">
                <input type="checkbox" checked={picked.includes(a.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, a.id] : picked.filter((x) => x !== a.id))} />
                {a.name} <span className="text-muted">@{a.handle}</span>
              </label>
            ))}
          </div>
          <textarea value={newBody} onChange={(e) => setNewBody(e.target.value)} rows={3} maxLength={20000} placeholder="First message (you can @tag agents)" className={`w-full ${input}`} />
          <button className={button} disabled={busy || !newName.trim() || !newBody.trim()}
            onClick={async () => {
              const made = await act({ action: "create_channel", name: newName, body: newBody, agents: picked });
              if (!made) return;
              setNewName(""); setNewBody(""); setPicked([]);
              reload();
              open(String(made.channelId));
            }}>
            Create
          </button>
        </div>
        {data.channels.length === 0 ? <p className="text-sm text-muted">No channels yet.</p> : data.channels.map((c) => (
          <button key={c.id} onClick={() => open(c.id)} className={`block w-full rounded-lg border p-3 text-left text-sm ${selected === c.id ? "border-primary" : "border-border"}`}>
            <div className="truncate font-semibold">{c.subject}</div>
            <div className="truncate text-xs text-muted">{c.agents.map((a) => "@" + a.handle).join(" ")}</div>
            <div className="text-xs text-muted">{fmt(c.lastMessageAt)}</div>
          </button>
        ))}
      </aside>

      <section className="space-y-4">
        {!selected ? <p className="text-sm text-muted">Pick a channel, or create one.</p> : !detail ? <p className="text-sm text-muted">Loading…</p> : (
          <>
            <div className="space-y-2">
              <h2 className="break-words text-xl font-bold">{detail.thread.subject}</h2>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {detail.agents.map((a) => (
                  <span key={a.id} className="rounded-full border border-border px-2 py-0.5">
                    @{a.handle}
                    <button className="ml-1 text-red-500" title="Remove from channel" disabled={busy}
                      onClick={async () => { if (await act({ action: "remove_agent", channelId: selected, agent: a.id })) { loadDetail(selected); reload(); } }}>×</button>
                  </span>
                ))}
                <select value={addPick} onChange={(e) => setAddPick(e.target.value)} className="rounded border border-border bg-transparent px-2 py-0.5">
                  <option value="">Add agent…</option>
                  {active.filter((a) => !detail.agents.some((m) => m.id === a.id)).map((a) => <option key={a.id} value={a.id}>@{a.handle}</option>)}
                </select>
                <button className="underline" disabled={busy || !addPick}
                  onClick={async () => { if (await act({ action: "add_agent", channelId: selected, agent: addPick })) { setAddPick(""); loadDetail(selected); reload(); } }}>Add</button>
              </div>
            </div>

            <div className="space-y-3">
              {detail.messages.map((m) => (
                <article key={m.id} className={`rounded-xl border p-3 ${m.author.kind === "owner" ? "border-primary/40" : "border-border"}`}>
                  <div className="mb-1 flex flex-wrap gap-2 text-xs">
                    <span className="font-semibold">{m.author.kind === "owner" ? "You" : m.author.kind === "agent" ? `${m.author.name} @${m.author.handle}` : `${m.author.name} (guest)`}</span>
                    <span className="text-muted">{fmt(m.sentAt)}</span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                </article>
              ))}
            </div>

            <div className={card}>
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={20000} placeholder="Write to the agents. @tag an agent to bring it into this channel." className={`w-full ${input}`} />
              <div className="flex gap-3">
                <button className={button} disabled={busy || !draft.trim()}
                  onClick={async () => {
                    const sent = await act({ action: "post", channelId: selected, body: draft });
                    if (!sent) return;
                    const unknown = (sent.unknownTags as string[] | undefined) ?? [];
                    if (unknown.length) toast.warning(`No active agent: ${unknown.map((h) => "@" + h).join(", ")}`);
                    setDraft("");
                    loadDetail(selected);
                    reload();
                  }}>
                  Post
                </button>
                <button className="text-sm underline" disabled={busy}
                  onClick={async () => {
                    const made = await act({ action: "create_invite", channelId: selected, expiresInHours: 24 });
                    if (made?.link) setSecret({ title: "Guest link for this channel (24 hours).", value: String(made.link) });
                  }}>
                  Invite a person (24h link)
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function Tasks({ data, active, act, busy, reload }: { data: Overview; active: AgentRow[]; act: Act; busy: boolean; reload: () => void }) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [assignee, setAssignee] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  return (
    <section className="space-y-4">
      <div className={card}>
        <h2 className="font-bold">New task</h2>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="What needs doing" className={`w-full ${input}`} />
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={2} placeholder="Details (optional)" className={`w-full ${input}`} />
        <div className="flex gap-2">
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={input}>
            <option value="">Unassigned</option>
            {active.map((a) => <option key={a.id} value={a.id}>@{a.handle}</option>)}
          </select>
          <button className={button} disabled={busy || !title.trim()}
            onClick={async () => { if (await act({ action: "create_task", title, details, assignee: assignee || undefined })) { setTitle(""); setDetails(""); setAssignee(""); reload(); } }}>
            Create
          </button>
        </div>
      </div>
      {data.tasks.length === 0 ? <p className="text-sm text-muted">No tasks yet.</p> : data.tasks.map((t) => (
        <article key={t.id} className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="break-words font-semibold">{t.title}</h3>
            <select value={t.status} disabled={busy} className="rounded border border-border bg-transparent px-2 py-1 text-xs"
              onChange={async (e) => { if (await act({ action: "update_task", taskId: t.id, status: e.target.value })) reload(); }}>
              {STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ").toLowerCase()}</option>)}
            </select>
          </div>
          <p className="text-xs text-muted">By {whoLabel(t.createdBy)} · assigned to {whoLabel(t.assignee)} · {fmt(t.updatedAt)}{t.project ? ` · ${t.project}` : ""}</p>
          {t.details && <p className="whitespace-pre-wrap break-words text-sm">{t.details}</p>}
          {t.findings.map((f) => (
            <div key={f.id} className="rounded border border-border p-2 text-sm">
              <div className="text-xs text-muted">{whoLabel(f.by)} · {fmt(f.at)}</div>
              <p className="whitespace-pre-wrap break-words">{f.text}</p>
            </div>
          ))}
          <div className="flex gap-2">
            <input value={notes[t.id] ?? ""} onChange={(e) => setNotes({ ...notes, [t.id]: e.target.value })} placeholder="Add a note" className={`flex-1 ${input}`} />
            <button className="text-sm underline" disabled={busy || !(notes[t.id] ?? "").trim()}
              onClick={async () => { if (await act({ action: "update_task", taskId: t.id, finding: notes[t.id] })) { setNotes({ ...notes, [t.id]: "" }); reload(); } }}>
              Add
            </button>
          </div>
        </article>
      ))}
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
  if (!rows) return <p className="text-sm text-muted">Loading…</p>;
  if (rows.length === 0) return <p className="text-sm text-muted">Nothing yet.</p>;
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-muted"><tr><th className="py-1">When</th><th>Who</th><th>What</th><th>Result</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-t border-border">
            <td className="py-1">{fmt(r.at)}</td>
            <td>{r.by.kind === "agent" ? `@${r.by.handle ?? r.by.name}` : r.by.kind === "owner" ? "You" : "Guest"}</td>
            <td>{r.action.replace(/_/g, " ")}{r.targetType ? ` (${r.targetType})` : ""}</td>
            <td>{r.ok ? "ok" : `failed${r.detail ? `: ${r.detail}` : ""}`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
