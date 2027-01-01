"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { toast } from "sonner";

// The bell in a chat's header: mute this chat for 8 hours, a week or always.
// Muting stops phone alerts and in-app notifications for this chat only.

type Mute = { muted: boolean; until: string | null } | null;

export function ChatMuteButton({ chatId, initial }: { chatId: string; initial: Mute }) {
  const [mute, setMute] = useState<Mute>(initial);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function set(choice: "8h" | "1w" | "always" | "off") {
    setBusy(true);
    try {
      const res = await fetch("/api/groups/mute", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chatId, mute: choice }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "That didn't work.");
      setMute({ muted: data.muted, until: data.mutedUntil });
      toast.success(choice === "off" ? "Alerts are back on for this chat." : "This chat is muted.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }

  const muted = !!mute?.muted;
  const untilText = mute?.until ? new Date(mute.until).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : null;

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        disabled={busy}
        onClick={() => (muted ? set("off") : setOpen((o) => !o))}
        className="cursor-pointer rounded-full p-2 text-muted transition-colors hover:bg-foreground/5"
        aria-label={muted ? "Unmute this chat" : "Mute this chat"}
        title={muted ? (untilText ? `Muted until ${untilText}. Tap to unmute.` : "Muted. Tap to unmute.") : "Mute this chat"}
      >
        {muted ? <BellOff className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-11 z-20 w-44 overflow-hidden rounded-2xl border border-border bg-sidebar shadow-lg">
          <p className="px-3 pb-1 pt-2 text-xs text-muted">Mute this chat</p>
          {([["8h", "For 8 hours"], ["1w", "For a week"], ["always", "Until I turn it back on"]] as const).map(([v, label]) => (
            <button key={v} type="button" role="menuitem" onClick={() => set(v)} className="block w-full cursor-pointer px-3 py-2 text-left text-sm hover:bg-foreground/5">
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
