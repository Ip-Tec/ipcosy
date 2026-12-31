"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Ban, Check, Flag } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminHeader, Chip, EmptyState, FilterChips, Panel, shortDate, useConfirm } from "@/components/admin/ui";

type Person = { id: string; name?: string; email?: string; isBanned?: boolean };
type Report = { id: string; status: string; reason: string; createdAt: string; reporter?: Person; reported?: Person };

export default function AdminReportsPage() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [show, setShow] = useState<"PENDING" | "ALL">("PENDING");
  const { ask, sheet } = useConfirm();

  useEffect(() => {
    fetch("/api/admin/reports")
      .then((r) => r.json())
      .then((d) => setReports(Array.isArray(d) ? d : []))
      .catch(() => {
        setReports([]);
        toast.error("Couldn't load reports");
      });
  }, []);

  const resolve = async (r: Report) => {
    const res = await fetch("/api/admin/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reportId: r.id, status: "RESOLVED" }) });
    if (!res.ok) return toast.error("Couldn't update the report");
    setReports((all) => (all || []).map((x) => (x.id === r.id ? { ...x, status: "RESOLVED" } : x)));
    toast.success("Marked as handled");
  };

  const ban = async (person: Person) => {
    const res = await fetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: person.id, isBanned: true }) });
    if (!res.ok) return toast.error("Couldn't ban them");
    setReports((all) => (all || []).map((x) => (x.reported?.id === person.id ? { ...x, reported: { ...x.reported!, isBanned: true } } : x)));
    toast.success("Banned");
  };

  const list = (reports || []).filter((r) => show === "ALL" || r.status === "PENDING");
  const pendingCount = (reports || []).filter((r) => r.status === "PENDING").length;

  return (
    <>
      <AdminHeader title="Reports" detail="People reported by other people." />
      <FilterChips
        options={[
          { value: "PENDING", label: `Waiting${pendingCount ? ` (${pendingCount})` : ""}` },
          { value: "ALL", label: "All" },
        ]}
        value={show}
        onChange={setShow}
      />

      {!reports ? (
        <Skeleton className="h-40 w-full rounded-3xl" />
      ) : list.length === 0 ? (
        <EmptyState icon={<Flag className="h-10 w-10" />} title={show === "PENDING" ? "Nothing waiting" : "No reports yet"} detail={show === "PENDING" ? "Every report has been handled." : undefined} />
      ) : (
        <ul className="space-y-2">
          {list.map((r) => {
            const who = r.reported?.name || r.reported?.email || "Unknown person";
            return (
              <li key={r.id}>
                <Panel className="space-y-3 p-4">
                  <div className="flex items-start gap-2">
                    <p className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{who}</p>
                    {r.reported?.isBanned && <Chip tone="red">Banned</Chip>}
                    <Chip tone={r.status === "PENDING" ? "amber" : "green"}>{r.status === "PENDING" ? "Waiting" : "Handled"}</Chip>
                  </div>
                  <p className="whitespace-pre-wrap rounded-2xl bg-background p-3 text-sm [overflow-wrap:anywhere]">{r.reason}</p>
                  <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    Reported by {r.reporter?.name || r.reporter?.email || "someone"} · {shortDate(r.createdAt)}
                  </p>
                  {(r.status === "PENDING" || (r.reported && !r.reported.isBanned)) && (
                    <div className="flex gap-2 border-t border-border pt-3">
                      {r.status === "PENDING" && (
                        <button type="button" onClick={() => resolve(r)} className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-foreground/[0.06] py-2.5 text-sm font-semibold">
                          <Check className="h-4 w-4" /> Mark handled
                        </button>
                      )}
                      {r.reported && !r.reported.isBanned && (
                        <button
                          type="button"
                          onClick={() => ask({ title: `Ban ${who}?`, body: "They can't sign in or send messages until you unban them on the People page.", confirmLabel: "Ban", danger: true, run: () => ban(r.reported!) })}
                          className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-red-500/10 py-2.5 text-sm font-semibold text-red-500"
                        >
                          <Ban className="h-4 w-4" /> Ban
                        </button>
                      )}
                    </div>
                  )}
                </Panel>
              </li>
            );
          })}
        </ul>
      )}
      {sheet}
    </>
  );
}
