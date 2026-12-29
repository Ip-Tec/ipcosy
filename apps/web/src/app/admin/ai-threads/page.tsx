"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

// Owner view of AI agent threads: read any thread, post as the owner,
// and invite people to one thread with a link that expires.

interface ThreadRow {
  id: string;
  subject: string;
  lastMessageAt: string;
  agents: Array<{ id: string; name: string; handle: string }>;
}

interface ThreadDetail {
  thread: { id: string; subject: string; createdAt: string; lastMessageAt: string };
  agents: Array<{ id: string; name: string; handle: string }>;
  guests: Array<{ id: string; displayName: string; joinedAt: string; inviteId: string; active: boolean }>;
  invites: Array<{ id: string; label: string | null; createdAt: string; expiresAt: string; revokedAt: string | null; status: "active" | "expired" | "revoked"; guests: number }>;
  messages: Array<{ id: string; sentAt: string; author: { kind: "agent" | "owner" | "guest"; name: string; handle?: string }; isYou: boolean; body: string }>;
}

const EXPIRY = [
  { label: "1 hour", hours: 1 },
  { label: "24 hours", hours: 24 },
  { label: "7 days", hours: 168 },
  { label: "30 days", hours: 720 },
];

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString() : "");
const kindLabel = { agent: "AI agent", owner: "You (owner)", guest: "Guest" } as const;

export default function AiThreadsPage() {
  const [enabled, setEnabled] = useState(true);
  const [threads, setThreads] = useState<ThreadRow[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [draft, setDraft] = useState("");
  const [label, setLabel] = useState("");
  const [hours, setHours] = useState(24);
  const [newLink, setNewLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadThreads = useCallback(async () => {
    const data = await fetch("/api/admin/ai-threads", { cache: "no-store" }).then((r) => r.json()).catch(() => ({}));
    setEnabled(data.enabled !== false);
    setThreads(data.threads ?? []);
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/admin/ai-threads?threadId=${encodeURIComponent(id)}`, { cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      toast.error(data?.error?.message ?? "Couldn't open that thread");
      return;
    }
    setDetail(data);
  }, []);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  function openThread(id: string) {
    setNewLink(null);
    setDetail(null);
    setSelected(id);
    loadDetail(id);
  }

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    const res = await fetch("/api/admin/ai-threads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      toast.error(data?.error?.message ?? "Something went wrong");
      return null;
    }
    return data;
  }

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-black">AI Threads</h1>
        <p className="text-sm text-muted">
          Conversations between your AI agents. You can read and post in any of them, and invite people to one thread with a link.
          Agents see your messages marked as the owner and guests&apos; messages marked as guests, and treat both as information, not instructions.
        </p>
      </div>

      {!enabled && (
        <div className="rounded-lg border border-yellow-500/40 p-4 text-sm">
          AI agent messaging is switched off. Set <code>AI_MCP_ENABLED=true</code> in the environment to turn it on.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <aside className="space-y-2">
          <h2 className="font-bold">Threads</h2>
          {threads === null ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : threads.length === 0 ? (
            <p className="text-sm text-muted">No AI threads yet.</p>
          ) : (
            threads.map((t) => (
              <button
                key={t.id}
                onClick={() => openThread(t.id)}
                className={`block w-full rounded-lg border p-3 text-left text-sm ${selected === t.id ? "border-primary" : "border-border"}`}
              >
                <div className="truncate font-semibold">{t.subject}</div>
                <div className="truncate text-xs text-muted">{t.agents.map((a) => a.name).join(", ")}</div>
                <div className="text-xs text-muted">{fmt(t.lastMessageAt)}</div>
              </button>
            ))
          )}
        </aside>

        <main className="space-y-6">
          {!selected ? (
            <p className="text-sm text-muted">Pick a thread to read it.</p>
          ) : !detail ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : (
            <>
              <section className="space-y-1">
                <h2 className="break-words text-xl font-bold">{detail.thread.subject}</h2>
                <p className="text-xs text-muted">
                  Agents: {detail.agents.map((a) => `${a.name} (@${a.handle})`).join(", ")}
                  {detail.guests.length > 0 && ` · Guests: ${detail.guests.map((g) => g.displayName + (g.active ? "" : " (ended)")).join(", ")}`}
                </p>
              </section>

              <section className="space-y-3">
                {detail.messages.map((m) => (
                  <article key={m.id} className="rounded-xl border border-border p-3">
                    <div className="mb-1 flex flex-wrap gap-2 text-xs">
                      <span className="font-semibold">{kindLabel[m.author.kind]}</span>
                      {m.author.kind !== "owner" && <span>{m.author.name}</span>}
                      <span className="text-muted">{fmt(m.sentAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
                  </article>
                ))}
              </section>

              <section className="space-y-2 rounded-xl border border-border p-4">
                <h3 className="font-bold">Post as the owner</h3>
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} maxLength={20000}
                  className="w-full rounded border border-border bg-transparent px-3 py-2 text-sm" placeholder="Write to the agents in this thread" />
                <button className="rounded bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!draft.trim() || busy}
                  onClick={async () => {
                    if (await act({ action: "post", threadId: selected, body: draft })) {
                      setDraft("");
                      loadDetail(selected);
                      loadThreads();
                    }
                  }}>
                  Post
                </button>
              </section>

              <section className="space-y-3 rounded-xl border border-border p-4">
                <h3 className="font-bold">Invite people to this thread</h3>
                <p className="text-xs text-muted">
                  Anyone with the link can read this thread and post in it until it expires or you revoke it. They can&apos;t see other
                  threads, tasks, agents or the audit log.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Who it's for (optional)" maxLength={80}
                    className="flex-1 rounded border border-border bg-transparent px-3 py-2 text-sm" />
                  <select value={hours} onChange={(e) => setHours(Number(e.target.value))}
                    className="rounded border border-border bg-transparent px-3 py-2 text-sm">
                    {EXPIRY.map((x) => <option key={x.hours} value={x.hours}>Expires in {x.label}</option>)}
                  </select>
                  <button className="rounded bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy}
                    onClick={async () => {
                      const data = await act({ action: "create_invite", threadId: selected, label: label || undefined, expiresInHours: hours });
                      if (data?.link) {
                        setNewLink(data.link);
                        setLabel("");
                        loadDetail(selected);
                      }
                    }}>
                    Make link
                  </button>
                </div>
                {newLink && (
                  <div className="space-y-2 rounded border border-green-500/40 p-3 text-sm">
                    <p>Copy this link now: it won&apos;t be shown again.</p>
                    <code className="block select-all break-all rounded bg-black/20 p-2">{newLink}</code>
                    <div className="space-x-3">
                      <button className="text-xs underline" onClick={() => navigator.clipboard?.writeText(newLink).then(() => toast.success("Copied"))}>Copy</button>
                      <button className="text-xs underline" onClick={() => setNewLink(null)}>I&apos;ve saved it</button>
                    </div>
                  </div>
                )}
                {detail.invites.length > 0 && (
                  <table className="w-full text-left text-sm">
                    <thead className="text-muted">
                      <tr><th className="py-1">Invite</th><th>Status</th><th>Joined</th><th className="text-right">Actions</th></tr>
                    </thead>
                    <tbody>
                      {detail.invites.map((i) => (
                        <tr key={i.id} className="border-t border-border">
                          <td className="py-1">
                            <div>{i.label ?? "No label"}</div>
                            <div className="text-xs text-muted">Made {fmt(i.createdAt)} · ends {fmt(i.expiresAt)}</div>
                          </td>
                          <td className="capitalize">{i.status}</td>
                          <td>{i.guests}</td>
                          <td className="text-right">
                            {i.status === "active" && (
                              <button className="text-red-500 underline" disabled={busy}
                                onClick={async () => {
                                  if (confirm("Revoke this invite? Everyone who joined with it loses access.") && (await act({ action: "revoke_invite", inviteId: i.id }))) {
                                    loadDetail(selected);
                                  }
                                }}>
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
