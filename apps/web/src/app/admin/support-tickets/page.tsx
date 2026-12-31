"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Headphones, LifeBuoy, Loader2, Send } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminHeader, Chip, EmptyState, FilterChips, Panel, shortDate } from "@/components/admin/ui";
import { SUPPORT_MESSAGE_MAX } from "@/lib/support-limits";

interface Ticket {
  id: string;
  subject: string;
  message: string;
  status: string;
  createdAt: string;
  user: { id: string; name?: string; email?: string; username?: string };
  responses: { id: string; message: string; isAdmin: boolean; createdAt: string }[];
}

type Filter = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED" | "ALL";
const STATUS: Record<string, { label: string; tone: "blue" | "amber" | "green" | "gray" }> = {
  OPEN: { label: "New", tone: "blue" },
  IN_PROGRESS: { label: "In progress", tone: "amber" },
  RESOLVED: { label: "Resolved", tone: "green" },
  CLOSED: { label: "Closed", tone: "gray" },
};

const who = (t: Ticket) => t.user?.name || (t.user?.username ? `@${t.user.username}` : t.user?.email) || "Someone";

export default function AdminSupportTicketsPage() {
  const [filter, setFilter] = useState<Filter>("OPEN");
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (f: Filter) => {
    setTickets(null);
    try {
      const res = await fetch(`/api/admin/support-tickets${f === "ALL" ? "" : `?status=${f}`}`);
      if (res.status === 403) {
        setForbidden(true);
        setTickets([]);
        return;
      }
      if (!res.ok) throw new Error();
      setTickets(await res.json());
    } catch {
      setTickets([]);
      toast.error("Couldn't load support questions");
    }
  }, []);

  useEffect(() => {
    load(filter);
  }, [filter, load]);

  const open = tickets?.find((t) => t.id === openId) || null;
  useEffect(() => {
    if (open) setStatus(open.status);
  }, [open?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [open?.id, open?.responses.length]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!open || busy) return;
    const text = reply.trim();
    const statusChanged = status && status !== open.status;
    if (!text && !statusChanged) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/support-tickets/${open.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, status: statusChanged ? status : undefined }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error || "Couldn't send. Try again.");
      setReply("");
      const fresh = await fetch(`/api/admin/support-tickets/${open.id}`).then((r) => (r.ok ? r.json() : null));
      if (fresh) setTickets((all) => (all || []).map((t) => (t.id === fresh.id ? { ...t, ...fresh } : t)));
      toast.success(text ? "Reply sent" : "Status saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (open) {
    const statusChanged = status && status !== open.status;
    return (
      <div className="space-y-3">
        <button type="button" onClick={() => setOpenId(null)} className="flex cursor-pointer items-center gap-1 text-sm font-semibold text-[var(--accent-ink)]">
          <ArrowLeft className="h-4 w-4" /> All questions
        </button>
        <Panel className="p-4">
          <div className="flex items-start gap-2">
            <h1 className="min-w-0 flex-1 text-lg font-bold [overflow-wrap:anywhere]">{open.subject}</h1>
            <Chip tone={STATUS[open.status]?.tone || "gray"}>{STATUS[open.status]?.label || open.status}</Chip>
          </div>
          <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            From {who(open)}
            {open.user?.email && who(open) !== open.user.email ? ` · ${open.user.email}` : ""} · {shortDate(open.createdAt)}
          </p>
        </Panel>

        <div className="flex flex-col gap-3">
          <Bubble fromSupport={false} name={who(open)} text={open.message} at={open.createdAt} />
          {open.responses.map((r) => (
            <Bubble key={r.id} fromSupport={r.isAdmin} name={r.isAdmin ? "You (support)" : who(open)} text={r.message} at={r.createdAt} />
          ))}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={submit} className="sticky bottom-0 -mx-4 space-y-2 border-t border-border bg-background/95 px-4 pb-[calc(10px+env(safe-area-inset-bottom))] pt-3 backdrop-blur md:mx-0 md:rounded-3xl md:border md:bg-sidebar md:p-3">
          <div className="flex items-center gap-2">
            <label htmlFor="ticket-status" className="text-xs font-semibold text-muted-foreground">
              Status
            </label>
            <select
              id="ticket-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-border bg-background px-2 py-1.5 text-sm"
            >
              {Object.entries(STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <textarea
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              maxLength={SUPPORT_MESSAGE_MAX}
              rows={2}
              placeholder={`Reply to ${who(open)}…`}
              aria-label="Reply"
              className="max-h-40 min-w-0 flex-1 resize-none rounded-2xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || (!reply.trim() && !statusChanged)}
              className="flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {reply.trim() ? "Send" : "Save"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <>
      <AdminHeader title="Support" detail="Questions people sent from their Help page." />
      <FilterChips
        options={[
          { value: "OPEN", label: "New" },
          { value: "IN_PROGRESS", label: "In progress" },
          { value: "RESOLVED", label: "Resolved" },
          { value: "CLOSED", label: "Closed" },
          { value: "ALL", label: "All" },
        ]}
        value={filter}
        onChange={(f) => {
          setOpenId(null);
          setFilter(f);
        }}
      />

      {forbidden ? (
        <EmptyState
          icon={<LifeBuoy className="h-10 w-10" />}
          title="Your account isn't marked as an admin"
          detail="Support questions need the admin switch on your own account. Turn it on for yourself on the People page."
        />
      ) : !tickets ? (
        <div className="space-y-2">
          <Skeleton className="h-20 w-full rounded-3xl" />
          <Skeleton className="h-20 w-full rounded-3xl" />
        </div>
      ) : tickets.length === 0 ? (
        <EmptyState icon={<LifeBuoy className="h-10 w-10" />} title="Nothing here" detail="No questions with this status." />
      ) : (
        <Panel className="overflow-hidden">
          <ul>
            {tickets.map((t) => {
              const last = t.responses[t.responses.length - 1];
              return (
                <li key={t.id} className="border-b border-border last:border-b-0">
                  <button type="button" onClick={() => setOpenId(t.id)} className="flex w-full min-w-0 cursor-pointer flex-col gap-1 p-4 text-left hover:bg-foreground/[0.04]">
                    <span className="flex min-w-0 items-start gap-2">
                      <span className="min-w-0 flex-1 truncate font-semibold">{t.subject}</span>
                      <span className="shrink-0 text-[11px] text-muted">{shortDate(last?.createdAt || t.createdAt)}</span>
                    </span>
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                        {who(t)}: {last ? (last.isAdmin ? `You replied: ${last.message}` : last.message) : t.message}
                      </span>
                      <Chip tone={STATUS[t.status]?.tone || "gray"}>{STATUS[t.status]?.label || t.status}</Chip>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </>
  );
}

function Bubble({ fromSupport, name, text, at }: { fromSupport: boolean; name: string; text: string; at: string }) {
  return (
    <div className={`flex flex-col ${fromSupport ? "items-end" : "items-start"}`}>
      <span className="mb-1 flex items-center gap-1 px-1 text-[11px] font-semibold text-muted-foreground">
        {fromSupport && <Headphones className="h-3 w-3" />}
        {name}
      </span>
      <div
        className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm [overflow-wrap:anywhere] ${
          fromSupport ? "rounded-br-md bg-primary text-white" : "rounded-bl-md border border-border bg-sidebar"
        }`}
      >
        {text}
      </div>
      <span className="mt-1 px-1 text-[10px] text-muted">{new Date(at).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
    </div>
  );
}
