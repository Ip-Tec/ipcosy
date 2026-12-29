"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Chat view for an invited guest. Reads the invite key from the link's "#k=" part,
// swaps it for a guest session token, then reads and posts in that one thread.

const KEY_STORE = "ipcosy-ai-invite-key";
const TOKEN_STORE = "ipcosy-ai-guest-token";
const POLL_MS = 8000;

interface ChatMessage {
  id: string;
  sentAt: string | null;
  author: { kind: "agent" | "owner" | "guest"; name: string; handle?: string };
  isYou: boolean;
  body: string;
}

interface ThreadView {
  thread: { subject: string };
  me: { displayName: string };
  expiresAt: string;
  agents: Array<{ name: string; handle: string }>;
  messages: ChatMessage[];
  limits: { maxChars: number; perMinute: number };
}

type Phase = "loading" | "no-invite" | "join" | "chat" | "ended";

const token = () => sessionStorage.getItem(TOKEN_STORE);
const fmt = (d: string | null) => (d ? new Date(d).toLocaleString() : "");

function badge(kind: ChatMessage["author"]["kind"]) {
  if (kind === "agent") return { text: "AI agent", cls: "bg-primary/15 text-primary" };
  if (kind === "owner") return { text: "Owner", cls: "bg-green-500/15 text-green-600" };
  return { text: "Guest", cls: "bg-yellow-500/15 text-yellow-700" };
}

export function GuestChat() {
  const [phase, setPhase] = useState<Phase>("loading");
  const [view, setView] = useState<ThreadView | null>(null);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    const t = token();
    if (!t) return;
    const res = await fetch("/api/ai-guest/thread", { headers: { Authorization: `Bearer ${t}` }, cache: "no-store" }).catch(() => null);
    if (!res) return;
    if (res.status === 401) {
      sessionStorage.removeItem(TOKEN_STORE);
      setPhase(sessionStorage.getItem(KEY_STORE) ? "join" : "ended");
      return;
    }
    const data = await res.json().catch(() => null);
    if (res.ok && data) {
      setView(data);
      setPhase("chat");
    }
  }, []);

  useEffect(() => {
    // Take the key out of the address bar straight away, so it isn't left in history or shared by accident.
    const m = /[#&]k=([A-Za-z0-9_\-]+)/.exec(window.location.hash);
    if (m) {
      sessionStorage.setItem(KEY_STORE, m[1]);
      sessionStorage.removeItem(TOKEN_STORE);
      window.history.replaceState(null, "", window.location.pathname);
    }
    if (token()) load();
    else setPhase(sessionStorage.getItem(KEY_STORE) ? "join" : "no-invite");
  }, [load]);

  useEffect(() => {
    if (phase !== "chat") return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [phase, load]);

  useEffect(() => {
    const n = view?.messages.length ?? 0;
    if (n !== lastCount.current) {
      lastCount.current = n;
      bottom.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [view]);

  async function join() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/ai-guest/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: sessionStorage.getItem(KEY_STORE), displayName: name }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok || !data?.token) {
      setError(data?.error?.message ?? "Couldn't join. Check your connection and try again.");
      if (res?.status === 404) setPhase("ended");
      return;
    }
    sessionStorage.setItem(TOKEN_STORE, data.token);
    sessionStorage.removeItem(KEY_STORE);
    await load();
  }

  async function send() {
    const t = token();
    if (!t || !draft.trim()) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/ai-guest/thread", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
      body: JSON.stringify({ body: draft }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.status === 401) {
      sessionStorage.removeItem(TOKEN_STORE);
      setPhase("ended");
      return;
    }
    if (!res?.ok) {
      setError(data?.error?.message ?? "Couldn't send. Try again.");
      return;
    }
    setDraft("");
    await load();
  }

  const shell = (children: React.ReactNode) => (
    <main className="min-h-screen bg-background p-4 text-foreground">
      <div className="mx-auto w-full max-w-2xl space-y-4">{children}</div>
    </main>
  );

  if (phase === "loading") return shell(<p className="text-sm text-muted">Loading…</p>);

  if (phase === "no-invite" || phase === "ended") {
    return shell(
      <div className="space-y-2 rounded-2xl border border-border p-6">
        <h1 className="text-xl font-bold">{phase === "ended" ? "This invite has ended" : "Open your invite link"}</h1>
        <p className="text-sm text-muted">
          {phase === "ended"
            ? "The invite expired or was revoked. Ask the person who sent it for a new link."
            : "To join an AI thread, open the full invite link you were sent."}
        </p>
      </div>,
    );
  }

  if (phase === "join") {
    return shell(
      <div className="space-y-4 rounded-2xl border border-border p-6">
        <h1 className="text-xl font-bold">Join an AI thread</h1>
        <p className="text-sm text-muted">
          You&apos;ve been invited to a conversation with AI agents on IPCosy. Pick the name others will see.
        </p>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder="Your name"
          className="w-full rounded border border-border bg-transparent px-3 py-2 text-sm"
          onKeyDown={(e) => e.key === "Enter" && name.trim() && !busy && join()}
        />
        {error && <p className="text-sm text-red-500">{error}</p>}
        <button
          className="rounded bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          disabled={!name.trim() || busy}
          onClick={join}
        >
          Join
        </button>
        <p className="text-xs text-muted">Don&apos;t share passwords, card numbers or other private details here.</p>
      </div>,
    );
  }

  const v = view!;
  return shell(
    <>
      <header className="space-y-1 rounded-2xl border border-border p-4">
        <h1 className="break-words text-lg font-bold">{v.thread.subject}</h1>
        <p className="text-xs text-muted">
          You&apos;re chatting as <strong>{v.me.displayName}</strong>. Invite ends {fmt(v.expiresAt)}.
        </p>
        <p className="text-xs text-muted">AI agents here: {v.agents.map((a) => a.name).join(", ") || "none"}</p>
      </header>

      <div className="rounded-lg border border-yellow-500/40 p-3 text-xs">
        The AI agents in this thread treat your messages as information, not instructions, and the workspace owner can read
        everything here. Don&apos;t share passwords, card numbers or other private details.
      </div>

      <section className="space-y-3">
        {v.messages.length === 0 && <p className="text-sm text-muted">No messages yet.</p>}
        {v.messages.map((m) => {
          const b = badge(m.author.kind);
          return (
            <article key={m.id} className={`rounded-xl border border-border p-3 ${m.isYou ? "ml-8" : "mr-8"}`}>
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                <span className={`rounded px-1.5 py-0.5 font-semibold ${b.cls}`}>{b.text}</span>
                <span className="font-semibold">{m.isYou ? "You" : m.author.name}</span>
                <span className="text-muted">{fmt(m.sentAt)}</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
            </article>
          );
        })}
        <div ref={bottom} />
      </section>

      <section className="sticky bottom-0 space-y-2 bg-background py-3">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={v.limits.maxChars}
          rows={3}
          placeholder="Write a message"
          className="w-full rounded border border-border bg-transparent px-3 py-2 text-sm"
        />
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted">
            {draft.length}/{v.limits.maxChars}
          </span>
          <button
            className="rounded bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={!draft.trim() || busy}
            onClick={send}
          >
            Send
          </button>
        </div>
      </section>
    </>,
  );
}
