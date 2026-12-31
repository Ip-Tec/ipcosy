"use client";

import { Sheet } from "../sheet";

interface JoinGroupModalProps {
  show: boolean;
  setShow: (show: boolean) => void;
  joinCodeInput: string;
  setJoinCodeInput: (code: string) => void;
  handleJoinGroup: () => void;
  isPremium: boolean;
}

export function JoinGroupModal({ show, setShow, joinCodeInput, setJoinCodeInput, handleJoinGroup, isPremium }: JoinGroupModalProps) {
  const ready = joinCodeInput.length >= 4;
  return (
    <Sheet open={show} onClose={() => setShow(false)} title="Join with a code" subtitle="Type the code someone shared with you.">
      <form
        className="space-y-3 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) handleJoinGroup();
        }}
      >
        <label className="block">
          <span className="sr-only">Join code</span>
          <input
            type="text"
            value={joinCodeInput}
            onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
            placeholder="AB12XY"
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-2xl border border-border bg-background px-4 py-3 text-center font-mono text-2xl font-bold uppercase tracking-[0.3em] placeholder:tracking-[0.3em] placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
            autoFocus
          />
        </label>
        <button
          type="submit"
          disabled={!ready}
          className="w-full cursor-pointer rounded-2xl bg-primary py-3 text-sm font-semibold text-white shadow-md transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-50"
        >
          Join group
        </button>
        <p className="text-center text-xs text-muted">
          {isPremium ? "Premium: join as many groups as you like." : "Free plan: you can join up to 2 groups."}
        </p>
      </form>
    </Sheet>
  );
}
