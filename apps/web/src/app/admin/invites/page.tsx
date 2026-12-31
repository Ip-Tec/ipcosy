"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminHeader, Chip, EmptyState, Panel, useConfirm } from "@/components/admin/ui";

type Invite = { id: string; code: string; expiresAt: string; isActive?: boolean };

export default function AdminInvitesPage() {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [making, setMaking] = useState(false);
  const { ask, sheet } = useConfirm();

  useEffect(() => {
    fetch("/api/admin/invites")
      .then((r) => r.json())
      .then((d) => setInvites(Array.isArray(d) ? d : []))
      .catch(() => {
        setInvites([]);
        toast.error("Couldn't load invite codes");
      });
  }, []);

  const make = async () => {
    setMaking(true);
    try {
      const res = await fetch("/api/admin/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ days: 7 }) });
      if (!res.ok) throw new Error();
      const invite = await res.json();
      setInvites((all) => [invite, ...(all || [])]);
      toast.success("New code ready");
    } catch {
      toast.error("Couldn't make a code. Try again.");
    } finally {
      setMaking(false);
    }
  };

  const remove = async (invite: Invite) => {
    const res = await fetch("/api/admin/invites", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: invite.id }) });
    if (!res.ok) {
      toast.error("Couldn't delete that code");
      return;
    }
    setInvites((all) => (all || []).filter((i) => i.id !== invite.id));
    toast.success("Code deleted");
  };

  const copy = (code: string) =>
    navigator.clipboard.writeText(code).then(
      () => toast.success("Code copied"),
      () => toast.error("Couldn't copy. Long-press the code to copy it."),
    );

  return (
    <>
      <AdminHeader
        title="Invite codes"
        detail="Codes that let new people join. Each lasts 7 days."
        action={
          <button type="button" onClick={make} disabled={making} className="flex shrink-0 cursor-pointer items-center gap-1 rounded-2xl bg-primary px-3 py-2.5 text-sm font-bold text-white disabled:opacity-60">
            <Plus className="h-4 w-4" /> New code
          </button>
        }
      />

      {!invites ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full rounded-3xl" />
          <Skeleton className="h-16 w-full rounded-3xl" />
        </div>
      ) : invites.length === 0 ? (
        <EmptyState icon={<KeyRound className="h-10 w-10" />} title="No invite codes" detail="Tap New code to make one." />
      ) : (
        <Panel className="overflow-hidden">
          <ul>
            {invites.map((inv) => {
              const expired = new Date(inv.expiresAt).getTime() < Date.now() || inv.isActive === false;
              return (
                <li key={inv.id} className="flex items-center gap-3 border-b border-border p-3 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-base font-bold tracking-wider">{inv.code}</p>
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      {expired ? <Chip tone="gray">Expired</Chip> : <Chip tone="green">Active</Chip>}
                      {expired ? "Ended" : "Until"} {new Date(inv.expiresAt).toLocaleDateString([], { day: "numeric", month: "short" })}
                    </p>
                  </div>
                  <button type="button" onClick={() => copy(inv.code)} aria-label={`Copy ${inv.code}`} className="cursor-pointer rounded-full p-2.5 text-[var(--accent-ink)] hover:bg-foreground/[0.06]">
                    <Copy className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${inv.code}`}
                    onClick={() => ask({ title: `Delete code ${inv.code}?`, body: "Anyone who hasn't used it yet won't be able to join with it.", confirmLabel: "Delete", danger: true, run: () => remove(inv) })}
                    className="cursor-pointer rounded-full p-2.5 text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-5 w-5" />
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      {sheet}
    </>
  );
}
