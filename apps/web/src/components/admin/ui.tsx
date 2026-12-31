"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Sheet } from "@/components/chat/sheet";

/** Page title and one line on what the page is for. */
export function AdminHeader({ title, detail, action }: { title: string; detail?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {detail && <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p>}
      </div>
      {action}
    </div>
  );
}

export function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-3xl border border-border bg-sidebar ${className}`}>{children}</section>;
}

const TONES = {
  blue: "bg-[var(--accent-soft)] text-[var(--accent-ink)]",
  amber: "bg-amber-500/15 text-amber-500",
  green: "bg-green-500/15 text-green-500",
  red: "bg-red-500/15 text-red-500",
  gray: "bg-foreground/[0.08] text-muted-foreground",
  gold: "bg-[#d4a017]/15 text-[#d4a017]",
} as const;

export function Chip({ tone = "gray", children }: { tone?: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONES[tone]}`}>{children}</span>;
}

export function EmptyState({ icon, title, detail }: { icon: React.ReactNode; title: string; detail?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <span className="text-muted">{icon}</span>
      <p className="font-semibold">{title}</p>
      {detail && <p className="max-w-xs text-sm text-muted-foreground">{detail}</p>}
    </div>
  );
}

/** Filter chips that scroll sideways on narrow phones. */
export function FilterChips<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none]">
      <div className="flex w-max gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={value === o.value}
            className={`cursor-pointer whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold transition-colors ${
              value === o.value ? "bg-primary text-white" : "bg-foreground/[0.06] text-muted-foreground hover:text-foreground"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export type ConfirmRequest = {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  run: () => Promise<unknown>;
};

/** One shared "are you sure?" sheet. Call ask({...}) and render {sheet}. */
export function useConfirm() {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => !busy && setReq(null);
  const sheet = (
    <Sheet open={!!req} onClose={close} title={req?.title}>
      {req && (
        <div className="space-y-4 pt-1">
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{req.body}</p>
          <div className="flex gap-2">
            <button type="button" onClick={close} disabled={busy} className="flex-1 cursor-pointer rounded-2xl bg-foreground/[0.06] py-3 text-sm font-semibold">
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await req.run();
                } finally {
                  setBusy(false);
                  setReq(null);
                }
              }}
              className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold text-white disabled:opacity-60 ${req.danger ? "bg-red-500" : "bg-primary"}`}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {req.confirmLabel}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
  return { ask: setReq, sheet };
}

export function shortDate(iso: string) {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
