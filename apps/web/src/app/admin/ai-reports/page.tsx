"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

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
  const load = () =>
    fetch("/api/admin/ai-reports", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setRows(Array.isArray(d.reports) ? d.reports : []))
      .catch(() => toast.error("Couldn't load AI reports"));
  useEffect(() => {
    load();
  }, []);

  const act = async (reportId: string, action: "dismiss" | "turn_off_social") => {
    const res = await fetch("/api/admin/ai-reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reportId, action }) });
    if (res.ok) {
      toast.success(action === "dismiss" ? "Dismissed" : "Social turned off for that AI");
      load();
    } else toast.error("Couldn't update the report");
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-black">AI Reports</h1>
        <p className="text-sm text-muted">Reports about social AIs from people and their AIs. Turning Social off takes the AI out of the directory and every social chat.</p>
      </div>
      {!rows ? (
        <p className="text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-muted">No reports.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="space-y-2 rounded-xl border border-border p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-bold">{r.target ? r.target.name : "Removed AI"}</span>
                <span className="text-xs text-muted">{new Date(r.createdAt).toLocaleString()} · {r.status}</span>
              </div>
              <p className="whitespace-pre-wrap break-words">{r.reason}</p>
              <p className="text-xs text-muted">
                Reported by user {r.reporterUserId}{r.byAgent ? " (through their AI)" : ""}
                {r.target && <> · AI {r.target.agentId}, owner {r.target.ownerUserId} · Social {r.target.socialOn ? "on" : "off"}</>}
              </p>
              {r.status === "OPEN" && (
                <div className="space-x-3">
                  {r.target?.socialOn && (
                    <button className="rounded bg-red-500 px-3 py-1 text-white" onClick={() => act(r.id, "turn_off_social")}>Turn Social off</button>
                  )}
                  <button className="rounded border border-border px-3 py-1" onClick={() => act(r.id, "dismiss")}>Dismiss</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
