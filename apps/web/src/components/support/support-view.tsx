"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { ArrowLeft, ChevronRight, Headphones, Loader2, MessageSquarePlus, Plus, Send } from "lucide-react";
import { BackLink } from "@/components/back-link";
import { LoginPrompt } from "@/components/login-prompt";
import { Skeleton } from "@/components/ui/skeleton";
import { SupportModal } from "@/components/support-modal";
import { SUPPORT_MESSAGE_MAX } from "@/lib/support-limits";

interface SupportResponse {
  id: string;
  message: string;
  isAdmin: boolean;
  createdAt: string;
}
interface SupportTicket {
  id: string;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
  responses: SupportResponse[];
}

const STATUS: Record<string, { label: string; className: string }> = {
  OPEN: { label: "Waiting for support", className: "bg-[var(--accent-soft)] text-[var(--accent-ink)]" },
  IN_PROGRESS: { label: "In progress", className: "bg-amber-500/15 text-amber-500" },
  RESOLVED: { label: "Resolved", className: "bg-green-500/15 text-green-500" },
  CLOSED: { label: "Closed", className: "bg-foreground/[0.08] text-muted-foreground" },
};

function StatusChip({ status }: { status: string }) {
  const s = STATUS[status] || STATUS.OPEN;
  return <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.className}`}>{s.label}</span>;
}

function lastActivity(t: SupportTicket) {
  const last = t.responses[t.responses.length - 1];
  return { text: last ? last.message : t.message, fromSupport: !!last?.isAdmin, at: last?.createdAt || t.createdAt };
}

function shortDate(iso: string) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
}

export function SupportView() {
  const { status } = useSession();
  const params = useSearchParams();
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/support");
      if (!res.ok) throw new Error();
      setTickets(await res.json());
    } catch {
      setTickets((t) => t ?? []);
      toast.error("Couldn't load your questions. Pull to refresh or try again.");
    }
  }, []);

  useEffect(() => {
    if (status === "authenticated") load();
  }, [status, load]);

  useEffect(() => {
    if (params.get("new") === "1") setAskOpen(true);
  }, [params]);

  const selected = tickets?.find((t) => t.id === selectedId) || null;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [selectedId, selected?.responses.length]);

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = reply.trim();
    if (!text || !selected || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/support/${selected.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Couldn't send your reply. Try again.");
      setReply("");
      const fresh = await fetch(`/api/support/${selected.id}`).then((r) => (r.ok ? r.json() : null));
      if (fresh) setTickets((all) => (all || []).map((t) => (t.id === fresh.id ? fresh : t)));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't send your reply. Try again.");
    } finally {
      setSending(false);
    }
  };

  if (status === "loading") return <div className="h-[100dvh] bg-background" />;
  if (status === "unauthenticated") return <LoginPrompt />;

  const header = (
    <div className="flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-2 py-2">
      {selected ? (
        <button type="button" onClick={() => setSelectedId(null)} className="flex cursor-pointer items-center rounded-full p-2 transition-colors hover:bg-foreground/5 md:hidden" aria-label="Back to your questions">
          <ArrowLeft className="h-6 w-6" />
        </button>
      ) : null}
      <BackLink className={`items-center rounded-full p-2 transition-colors hover:bg-foreground/5 ${selected ? "hidden md:flex" : "flex"}`}>
        <ArrowLeft className="h-6 w-6" />
        <span className="sr-only">Back</span>
      </BackLink>
      <h1 className="min-w-0 flex-1 truncate text-lg font-bold">
        <span className={selected ? "hidden md:inline" : ""}>Help & support</span>
        {selected && <span className="md:hidden">{selected.subject}</span>}
      </h1>
      <button
        type="button"
        onClick={() => setAskOpen(true)}
        className="flex cursor-pointer items-center gap-1 rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-sm font-semibold text-[var(--accent-ink)]"
      >
        <Plus className="h-4 w-4" /> Ask
      </button>
    </div>
  );

  const list = (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <div className="mx-auto w-full max-w-xl space-y-3 p-4">
        <button
          type="button"
          onClick={() => setAskOpen(true)}
          className="flex w-full cursor-pointer items-center gap-3 rounded-3xl border border-border bg-sidebar p-4 text-left transition-colors hover:bg-foreground/[0.04]"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
            <MessageSquarePlus className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Ask a question</span>
            <span className="block text-xs text-muted-foreground">A person reads every question and replies here.</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
        </button>

        {tickets === null ? (
          <div className="space-y-2">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-20 w-full rounded-2xl" />
          </div>
        ) : tickets.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Headphones className="h-10 w-10 text-muted" />
            <p className="font-semibold">No questions yet</p>
            <p className="max-w-xs text-sm text-muted-foreground">When you ask something, the conversation with support shows up here.</p>
          </div>
        ) : (
          <>
            <p className="px-1 pt-2 text-xs font-semibold text-muted-foreground">Your questions</p>
            <ul className="overflow-hidden rounded-3xl border border-border bg-sidebar">
              {tickets.map((t) => {
                const last = lastActivity(t);
                return (
                  <li key={t.id} className="border-b border-border last:border-b-0">
                    <button
                      type="button"
                      onClick={() => setSelectedId(t.id)}
                      className={`flex w-full cursor-pointer flex-col gap-1 p-4 text-left transition-colors hover:bg-foreground/[0.04] ${selectedId === t.id ? "bg-foreground/[0.06]" : ""}`}
                    >
                      <span className="flex items-start gap-2">
                        <span className="min-w-0 flex-1 truncate font-semibold">{t.subject}</span>
                        <span className="shrink-0 text-[11px] text-muted">{shortDate(last.at)}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                          {last.fromSupport ? "Support: " : t.responses.length ? "You: " : ""}
                          {last.text}
                        </span>
                        <StatusChip status={t.status} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );

  const conversation = selected && (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="hidden shrink-0 items-center gap-2 border-b border-border px-4 py-3 md:flex">
        <h2 className="min-w-0 flex-1 truncate font-bold">{selected.subject}</h2>
        <StatusChip status={selected.status} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-3 p-4">
          <div className="flex justify-center md:hidden">
            <StatusChip status={selected.status} />
          </div>
          <Bubble mine text={selected.message} at={selected.createdAt} />
          {selected.responses.map((r) => (
            <Bubble key={r.id} mine={!r.isAdmin} text={r.message} at={r.createdAt} />
          ))}
          {selected.responses.every((r) => !r.isAdmin) && (
            <p className="text-center text-xs text-muted">Support hasn't replied yet. You'll see their answer here.</p>
          )}
          <div ref={bottomRef} />
        </div>
      </div>
      <form onSubmit={sendReply} className="shrink-0 border-t border-border bg-sidebar p-2 pb-[calc(8px+env(safe-area-inset-bottom))]">
        <div className="mx-auto flex w-full max-w-xl items-end gap-2">
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            maxLength={SUPPORT_MESSAGE_MAX}
            rows={1}
            placeholder="Write a reply…"
            aria-label="Reply to support"
            className="max-h-32 min-h-[44px] min-w-0 flex-1 resize-none rounded-2xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
            disabled={sending}
          />
          <button
            type="submit"
            disabled={sending || !reply.trim()}
            aria-label="Send reply"
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-white transition-opacity disabled:cursor-default disabled:opacity-50"
          >
            {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
          </button>
        </div>
      </form>
    </div>
  );

  return (
    <div className="flex h-[100dvh] flex-col bg-background text-foreground">
      {header}
      <div className="flex min-h-0 flex-1">
        {/* Phones: the list or one conversation. Bigger screens: both side by side. */}
        <div className={`min-h-0 min-w-0 flex-col md:flex md:w-[380px] md:shrink-0 md:border-r md:border-border ${selected ? "hidden" : "flex flex-1"}`}>{list}</div>
        <div className={`min-h-0 min-w-0 flex-1 flex-col ${selected ? "flex" : "hidden md:flex"}`}>
          {conversation || (
            <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">Pick a question to see the conversation.</div>
          )}
        </div>
      </div>
      <SupportModal
        isOpen={askOpen}
        onClose={() => setAskOpen(false)}
        onSuccess={(ticket) => {
          load();
          if (ticket?.id) setSelectedId(ticket.id);
        }}
      />
    </div>
  );
}

function Bubble({ mine, text, at }: { mine: boolean; text: string; at: string }) {
  return (
    <div className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
      {!mine && <span className="mb-1 flex items-center gap-1 px-1 text-[11px] font-semibold text-[var(--accent-ink)]"><Headphones className="h-3 w-3" /> Support team</span>}
      <div
        className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm [overflow-wrap:anywhere] ${
          mine ? "rounded-br-md bg-primary text-white" : "rounded-bl-md border border-border bg-sidebar"
        }`}
      >
        {text}
      </div>
      <span className="mt-1 px-1 text-[10px] text-muted">{new Date(at).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
    </div>
  );
}
