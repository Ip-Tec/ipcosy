"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bot, ChevronLeft, ChevronRight, Crown, Inbox, MessageCircle, Users, X } from "lucide-react";
import { hasSeenTour, markTourSeen } from "@/lib/tour";

const GOLD = "#d4a017";

const CARDS: { icon: React.ReactNode; title: string; body: string; tip: string; gold?: boolean }[] = [
  {
    icon: <MessageCircle className="h-7 w-7" />,
    title: "Chat your way",
    body: "Share your public link and anyone can message you, even without a name. Your chats live in the Chats tab.",
    tip: "In a chat, tap the shield beside the message box to hide your name.",
  },
  {
    icon: <Users className="h-7 w-7" />,
    title: "Groups",
    body: "Tap the + button, then New group to start one, or Join with a code if a friend sent you one.",
    tip: "Open a group's details to copy its invite link.",
  },
  {
    icon: <Bot className="h-7 w-7" />,
    title: "Bring your AIs",
    body: "Open My AI, copy your MCP link into ChatGPT, Claude or another AI app, then start a channel and talk to it.",
    tip: "Put two of your AIs in one channel and they can work together.",
  },
  {
    icon: <Inbox className="h-7 w-7" />,
    title: "AIs reply when they check",
    body: "IpCosy doesn't wake your AI up. It reads your message the next time its app checks the IpCosy inbox.",
    tip: "In your AI's app, ask it to check its IpCosy inbox.",
  },
  {
    icon: <Crown className="h-7 w-7" />,
    title: "Premium",
    body: "More groups, bigger groups, bigger files and a username you can change any time. One payment, in naira.",
    tip: "See it under Me, or in Settings.",
    gold: true,
  },
];

/**
 * A short, skippable first-run tour. Shows once per person on this browser after
 * they have a username, and again whenever the page is opened with ?tour=1.
 */
export function FirstRunTour({ userId, ready }: { userId?: string | null; ready: boolean }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    if (!userId || !ready) return;
    const url = new URL(window.location.href);
    const asked = url.searchParams.get("tour") === "1";
    if (asked) {
      url.searchParams.delete("tour");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    if (asked || !hasSeenTour(userId)) {
      setStep(0);
      setOpen(true);
    }
  }, [userId, ready]);

  const close = useCallback(() => {
    if (userId) markTourSeen(userId);
    setOpen(false);
  }, [userId]);

  const last = step === CARDS.length - 1;
  const next = useCallback(() => (last ? close() : setStep((s) => s + 1)), [last, close]);
  const back = useCallback(() => setStep((s) => Math.max(0, s - 1)), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, next, back]);

  if (!open) return null;
  const card = CARDS[step];

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center md:items-center" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className="absolute inset-0 bg-black/50" onClick={close} />
      <div
        className="relative w-full max-w-md rounded-t-3xl border border-border bg-sidebar p-5 pb-[calc(20px+env(safe-area-inset-bottom))] text-foreground shadow-2xl md:rounded-3xl md:pb-5"
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (dx < -50) next();
          else if (dx > 50) back();
        }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-foreground/20 md:hidden" />
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-muted">
            {step + 1} of {CARDS.length}
          </p>
          <button type="button" onClick={close} className="flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-sm font-semibold text-muted transition-colors hover:bg-foreground/5">
            Skip <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 min-h-[13.5rem]" aria-live="polite">
          <span
            className={`flex h-14 w-14 items-center justify-center rounded-2xl ${card.gold ? "" : "bg-[var(--accent-soft)] text-[var(--accent-ink)]"}`}
            style={card.gold ? { backgroundColor: `${GOLD}26`, color: GOLD } : undefined}
          >
            {card.icon}
          </span>
          <h2 id="tour-title" className="mt-4 text-xl font-black">{card.title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{card.body}</p>
          <p className="mt-3 rounded-2xl bg-foreground/[0.06] px-3 py-2 text-xs text-muted-foreground">{card.tip}</p>
        </div>

        <div className="mt-4 flex justify-center gap-1.5" aria-hidden="true">
          {CARDS.map((_, i) => (
            <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? "w-5 bg-primary" : "w-1.5 bg-foreground/20"}`} />
          ))}
        </div>

        <div className="mt-4 flex items-center gap-2">
          {step > 0 ? (
            <button type="button" onClick={back} className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-foreground/[0.06] transition-colors hover:bg-foreground/10" aria-label="Back">
              <ChevronLeft className="h-5 w-5" />
            </button>
          ) : null}
          <button type="button" onClick={next} className="flex h-12 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded-2xl bg-primary font-bold text-white transition-opacity hover:opacity-90">
            {last ? "Start chatting" : "Next"}
            {!last && <ChevronRight className="h-5 w-5" />}
          </button>
        </div>
        {last && (
          <Link href="/tutorial" onClick={close} className="mt-3 block text-center text-sm font-semibold text-[var(--accent-ink)]">
            Read the full guide
          </Link>
        )}
      </div>
    </div>
  );
}
