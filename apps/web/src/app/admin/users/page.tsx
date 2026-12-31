"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Ban, Crown, Search, ShieldCheck, UserSearch } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { colorFor, initials } from "@/components/chat/sidebar";
import { AdminHeader, Chip, EmptyState, Panel, useConfirm } from "@/components/admin/ui";

type User = { id: string; name?: string; email?: string; username?: string; image?: string; isAdmin: boolean; isPremium: boolean; isBanned: boolean };
type Field = "isAdmin" | "isPremium" | "isBanned";

export default function AdminUsersPage() {
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const [users, setUsers] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const { ask, sheet } = useConfirm();

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await fetch(`/api/admin/users?query=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error();
      setUsers(await res.json());
      setSearched(q);
    } catch {
      toast.error("Couldn't search people. Try again.");
    } finally {
      setSearching(false);
    }
  };

  const update = async (u: User, field: Field) => {
    const next = !u[field];
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: u.id, [field]: next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(data.error || "Couldn't update this person");
      return;
    }
    setUsers((all) => all.map((x) => (x.id === u.id ? (data.user ?? { ...x, [field]: next }) : x)));
    toast.success("Saved");
  };

  const name = (u: User) => u.name || (u.username ? `@${u.username}` : "This person");

  const confirmFor = (u: User, field: Field) => {
    const n = name(u);
    const copy: Record<Field, [string, string, string, boolean]> = {
      isAdmin: u.isAdmin
        ? [`Remove ${n} as an admin?`, "They lose admin access straight away.", "Remove admin", true]
        : [`Make ${n} an admin?`, "Admins can answer support questions and see other people's tickets. Only do this for someone you trust.", "Make admin", false],
      isPremium: u.isPremium
        ? [`Take Premium away from ${n}?`, "They go back to the free limits. Any payment they made isn't refunded by this.", "Remove Premium", true]
        : [`Give ${n} Premium?`, "They get Premium for free, without paying.", "Give Premium", false],
      isBanned: u.isBanned
        ? [`Unban ${n}?`, "They can sign in and send messages again.", "Unban", false]
        : [`Ban ${n}?`, "They can't sign in or send messages until you unban them.", "Ban", true],
    };
    const [title, body, confirmLabel, danger] = copy[field];
    ask({ title, body, confirmLabel, danger, run: () => update(u, field) });
  };

  return (
    <>
      <AdminHeader title="People" detail="Find someone to give Premium, make an admin, or ban." />

      <form onSubmit={search} className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, email or username"
            aria-label="Search people"
            className="w-full rounded-2xl border border-border bg-sidebar py-3 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
          />
        </label>
        <button type="submit" disabled={!query.trim() || searching} className="cursor-pointer rounded-2xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-50">
          Search
        </button>
      </form>

      {searching ? (
        <div className="space-y-2">
          <Skeleton className="h-28 w-full rounded-3xl" />
          <Skeleton className="h-28 w-full rounded-3xl" />
        </div>
      ) : !searched ? (
        <EmptyState icon={<UserSearch className="h-10 w-10" />} title="Search for someone" detail="Results show up to 20 people." />
      ) : users.length === 0 ? (
        <EmptyState icon={<UserSearch className="h-10 w-10" />} title={`No one matches "${searched}"`} />
      ) : (
        <ul className="space-y-2">
          {users.map((u) => (
            <li key={u.id}>
              <Panel className="p-4">
                <div className="flex items-center gap-3">
                  {u.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={u.image} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: colorFor(u.name || u.email || u.id) }}>
                      {initials(u.name || u.email || "?")}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{u.name || "No name"}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {u.username ? `@${u.username}` : "No username"}
                      {u.email ? ` · ${u.email}` : ""}
                    </p>
                  </div>
                </div>
                {(u.isAdmin || u.isPremium || u.isBanned) && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {u.isAdmin && <Chip tone="blue">Admin</Chip>}
                    {u.isPremium && <Chip tone="gold">Premium</Chip>}
                    {u.isBanned && <Chip tone="red">Banned</Chip>}
                  </div>
                )}
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3">
                  <ActionButton icon={<Crown className="h-4 w-4" />} label={u.isPremium ? "Remove Premium" : "Give Premium"} onClick={() => confirmFor(u, "isPremium")} />
                  <ActionButton icon={<ShieldCheck className="h-4 w-4" />} label={u.isAdmin ? "Remove admin" : "Make admin"} onClick={() => confirmFor(u, "isAdmin")} />
                  <ActionButton icon={<Ban className="h-4 w-4" />} label={u.isBanned ? "Unban" : "Ban"} danger={!u.isBanned} onClick={() => confirmFor(u, "isBanned")} />
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
      {sheet}
    </>
  );
}

function ActionButton({ icon, label, onClick, danger }: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-2xl bg-foreground/[0.05] px-1 py-2 text-[11px] font-semibold leading-tight transition-colors hover:bg-foreground/[0.09] ${danger ? "text-red-500" : ""}`}
    >
      {icon}
      <span className="text-center">{label}</span>
    </button>
  );
}
