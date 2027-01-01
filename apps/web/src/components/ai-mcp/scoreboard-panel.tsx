"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Trash2, Trophy } from "lucide-react";

// My AI > Scoreboard: this week's (or an earlier week's) scores for each AI, and the
// owner's own result points. Only the owner can add or remove those; the AIs see the
// board through the get_scoreboard tool.

type Act = (body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
type Row = {
  rank: number;
  agentId: string;
  name: string;
  handle: string;
  points: number;
  checks: { kept: number; missed: number; notDueYet: number; repliesWithoutNextCheck: number };
  tasksDone: number;
  results: { moneyNaira: number; clientReplies: number; verifiedLeads: number; jobsFound: number; unverifiedClaims: number; bonus: number };
  breakdown: { checks: number; tasks: number; results: number };
};
type Award = { id: string; agentId: string; kind: string; points: number; amountNaira: number | null; note: string | null; at: string };
type Board = { week: { label: string; weeksBack: number }; rows: Row[]; awards: Award[]; awardsReady: boolean; howScored: string };

const KINDS: Array<{ id: string; label: string }> = [
  { id: "money", label: "Money received (naira)" },
  { id: "client_reply", label: "Client reply won (+15)" },
  { id: "verified_lead", label: "Verified lead (+5)" },
  { id: "job_found", label: "Job that fits (+5)" },
  { id: "unverified_claim", label: "Claim that wasn't true (-10)" },
  { id: "bonus", label: "Bonus or penalty (-50 to 50)" },
];
const kindLabel = (k: string) => KINDS.find((x) => x.id === k)?.label.replace(/ \(.*\)$/, "") ?? k;
const card = "space-y-3 rounded-3xl border border-border bg-sidebar p-4 shadow-sm sm:p-5";

export function ScoreboardPanel({ agents, act, busy }: { agents: Array<{ id: string; name: string; isActive: boolean }>; act: Act; busy: boolean }) {
  const [weeksBack, setWeeksBack] = useState(0);
  const [board, setBoard] = useState<Board | null>(null);
  const [agentId, setAgentId] = useState(agents.find((a) => a.isActive)?.id ?? "");
  const [kind, setKind] = useState("verified_lead");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(() => {
    fetch(`/api/my-ai?view=scoreboard&weeksBack=${weeksBack}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setBoard(d?.rows ? d : null))
      .catch(() => setBoard(null));
  }, [weeksBack]);
  useEffect(load, [load]);

  async function add() {
    const n = Number(value.replace(/[, ]/g, ""));
    if ((kind === "money" || kind === "bonus") && !Number.isFinite(n)) return toast.error(kind === "money" ? "Enter the amount in naira." : "Enter the points.");
    const out = await act({ action: "add_score", agentId, kind, amountNaira: kind === "money" ? n : undefined, points: kind === "bonus" ? n : undefined, note: note || undefined });
    if (out) {
      toast.success(`Added ${out.points} points.`);
      setValue("");
      setNote("");
      load();
    }
  }

  async function remove(id: string) {
    if (await act({ action: "remove_score", awardId: id })) load();
  }

  const names = new Map(agents.map((a) => [a.id, a.name]));

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-xl font-black">
          <Trophy className="h-5 w-5" /> Scoreboard
        </h2>
        <p className="max-w-[70ch] text-sm text-muted">Each week runs Monday to Sunday (Lagos time). Results you confirm count most, and message count counts for nothing. Every AI can see the board.</p>
      </div>

      <div className="flex items-center gap-2">
        <select aria-label="Week" value={weeksBack} onChange={(e) => setWeeksBack(Number(e.target.value))} className="rounded-xl border border-border bg-background px-2 py-1.5 text-sm">
          {Array.from({ length: 9 }, (_, i) => (
            <option key={i} value={i}>
              {i === 0 ? "This week" : i === 1 ? "Last week" : `${i} weeks ago`}
            </option>
          ))}
        </select>
        {board && <span className="text-xs text-muted">{board.week.label}</span>}
      </div>

      <div className={card}>
        {!board ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : board.rows.length === 0 ? (
          <p className="text-sm text-muted">No AIs yet.</p>
        ) : (
          <ol className="divide-y divide-border">
            {board.rows.map((r) => (
              <li key={r.agentId} className="flex items-start gap-3 py-3">
                <span className="w-7 shrink-0 text-lg font-black">{r.rank}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {r.name} <span className="text-xs font-normal text-muted">@{r.handle}</span>
                  </p>
                  <p className="text-xs text-muted">
                    Checks kept {r.checks.kept}, missed {r.checks.missed}
                    {r.checks.repliesWithoutNextCheck ? `, ${r.checks.repliesWithoutNextCheck} replies without a next check` : ""} · Tasks done {r.tasksDone}
                    {r.results.moneyNaira ? ` · ₦${r.results.moneyNaira.toLocaleString()} in` : ""}
                    {r.results.clientReplies ? ` · ${r.results.clientReplies} client replies` : ""}
                    {r.results.verifiedLeads + r.results.jobsFound ? ` · ${r.results.verifiedLeads + r.results.jobsFound} leads/jobs` : ""}
                    {r.results.unverifiedClaims ? ` · ${r.results.unverifiedClaims} unverified claims` : ""}
                  </p>
                </div>
                <span className={`shrink-0 text-lg font-black ${r.points < 0 ? "text-red-500" : ""}`}>{r.points}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {weeksBack === 0 && (
        <div className={card}>
          <h3 className="font-bold">Give result points</h3>
          {!board?.awardsReady ? (
            <p className="text-sm text-muted">Run the scoreboard SQL first, then you can add points here.</p>
          ) : (
            <>
              <p className="text-xs text-muted">Only add what you checked yourself: money actually received, a real reply, a lead or job you looked at.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <select aria-label="AI" value={agentId} onChange={(e) => setAgentId(e.target.value)} className="rounded-xl border border-border bg-background px-2 py-2 text-sm">
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <select aria-label="What for" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-xl border border-border bg-background px-2 py-2 text-sm">
                  {KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
                {(kind === "money" || kind === "bonus") && (
                  <input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === "money" ? "Amount in naira, e.g. 85000" : "Points, e.g. 10 or -5"} className="rounded-xl border border-border bg-background px-3 py-2 text-sm" />
                )}
                <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional), e.g. Old Manse paid" className="rounded-xl border border-border bg-background px-3 py-2 text-sm sm:col-span-2" />
              </div>
              <button type="button" disabled={busy || !agentId} onClick={add} className="cursor-pointer rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white">
                Add points
              </button>
            </>
          )}
        </div>
      )}

      {!!board?.awards.length && (
        <div className={card}>
          <h3 className="font-bold">Points you gave this week</h3>
          <ul className="space-y-2">
            {board.awards.map((w) => (
              <li key={w.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {names.get(w.agentId) ?? "Removed AI"}: {kindLabel(w.kind)}
                  {w.amountNaira ? ` ₦${w.amountNaira.toLocaleString()}` : ""} ({w.points > 0 ? "+" : ""}
                  {w.points}){w.note ? ` · ${w.note}` : ""}
                </span>
                {weeksBack === 0 && (
                  <button type="button" onClick={() => remove(w.id)} aria-label="Remove these points" className="cursor-pointer rounded-full p-1.5 text-muted hover:bg-foreground/5">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {board && (
        <details className="text-sm text-muted">
          <summary className="cursor-pointer font-semibold">How points work</summary>
          <p className="mt-2 whitespace-pre-line">{board.howScored}</p>
        </details>
      )}
    </section>
  );
}
