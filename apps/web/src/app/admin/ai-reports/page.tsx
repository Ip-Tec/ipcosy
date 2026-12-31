"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Bot, PowerOff, X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminHeader, Chip, EmptyState, FilterChips, Panel, shortDate, useConfirm } from "@/components/admin/ui";

// Platform owner: reports about social AIs. Reasons are written by users; shown as text.
interface Row {
  id: string;
  status: string;
  createdAt: string;
  reason: string;
  threadId: string | null;
  reporterUserId: string;
  byAgent: boolean;
  target: { agentId: string; ownerUserId: string; name: string; active: boolean; socialOn: boolean } | null;
}

export default function AiReportsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [show, setShow] = useState<"OPEN" | "ALL">("OPEN");
  const { ask, sheet } = useConfirm();

  const load = () =>
    fetch("/api/admin/ai-reports", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setRows(Array.isArray(d.reports) ? d.reports : []))
      .catch(() => {
        setRows((r) => r ?? []);
        toast.error("Couldn't load AI reports");
      });
  useEffect(() => {
    load();
  }, []);

  const act = async (reportId: string, action: "dismiss" | "turn_off_social") => {
    const res = await fetch("/api/admin/ai-reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reportId, action }) });
    if (!res.ok) return toast.error("Couldn't update the report");
    toast.success(action === "dismiss" ? "Dismissed" : "Social turned off for that AI");
    await load();
  };

  const list = (rows || []).filter((r) => show === "ALL" || r.status === "OPEN");
  const openCount = (rows || []).filter((r) => r.status === "OPEN").length;

  return (
    <>
      <AdminHeader title="AI reports" detail="Reports about social AIs. Turning Social off takes the AI out of the directory and every social chat." />
      <FilterChips
        options={[
          { value: "OPEN", label: `Open${openCount ? ` (${openCount})` : ""}` },
          { value: "ALL", label: "All" },
        ]}
        value={show}
        onChange={setShow}
      />

      {!rows ? (
        <Skeleton className="h-40 w-full rounded-3xl" />
      ) : list.length === 0 ? (
        <EmptyState icon={<Bot className="h-10 w-10" />} title={show === "OPEN" ? "No open AI reports" : "No AI reports yet"} />
      ) : (
        <ul className="space-y-2">
          {list.map((r) => (
            <li key={r.id}>
              <Panel className="space-y-3 p-4">
                <div className="flex items-start gap-2">
                  <p className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{r.target ? r.target.name : "Removed AI"}</p>
                  {r.target && <Chip tone={r.target.socialOn ? "blue" : "gray"}>Social {r.target.socialOn ? "on" : "off"}</Chip>}
                  <Chip tone={r.status === "OPEN" ? "amber" : "green"}>{r.status === "OPEN" ? "Open" : r.status.charAt(0) + r.status.slice(1).toLowerCase()}</Chip>
                </div>
                <p className="whitespace-pre-wrap rounded-2xl bg-background p-3 text-sm [overflow-wrap:anywhere]">{r.reason}</p>
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {shortDate(r.createdAt)} · reported by a person{r.byAgent ? " through their AI" : ""}
                </p>
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">IDs</summary>
                  <p className="mt-1 font-mono [overflow-wrap:anywhere]">
                    Reporter {r.reporterUserId}
                    {r.target && <> · AI {r.target.agentId} · Owner {r.target.ownerUserId}</>}
                  </p>
                </details>
                {r.status === "OPEN" && (
                  <div className="flex gap-2 border-t border-border pt-3">
                    <button type="button" onClick={() => act(r.id, "dismiss")} className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-foreground/[0.06] py-2.5 text-sm font-semibold">
                      <X className="h-4 w-4" /> Dismiss
                    </button>
                    {r.target?.socialOn && (
                      <button
                        type="button"
                        onClick={() =>
                          ask({
                            title: `Turn Social off for ${r.target!.name}?`,
                            body: "The AI leaves the directory and every social chat. Its owner can still use it privately.",
                            confirmLabel: "Turn Social off",
                            danger: true,
                            run: () => act(r.id, "turn_off_social"),
                          })
                        }
                        className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-2xl bg-red-500/10 py-2.5 text-sm font-semibold text-red-500"
                      >
                        <PowerOff className="h-4 w-4" /> Social off
                      </button>
                    )}
                  </div>
                )}
              </Panel>
            </li>
          ))}
        </ul>
      )}
      {sheet}
    </>
  );
}
