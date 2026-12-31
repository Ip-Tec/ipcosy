"use client";

import Link from "next/link";
import { Bot, Loader2 } from "lucide-react";
import { Sheet } from "../sheet";

interface CreateGroupModalProps {
  show: boolean;
  setShow: (show: boolean) => void;
  newGroupName: string;
  setNewGroupName: (name: string) => void;
  handleCreateGroup: () => void;
  isCreatingGroup: boolean;
}

export function CreateGroupModal({ show, setShow, newGroupName, setNewGroupName, handleCreateGroup, isCreatingGroup }: CreateGroupModalProps) {
  const canCreate = !!newGroupName.trim() && !isCreatingGroup;
  return (
    <Sheet open={show} onClose={() => setShow(false)} title="New group" subtitle="Give it a name. You'll get an invite link to share.">
      <form
        className="space-y-3 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (canCreate) handleCreateGroup();
        }}
      >
        <label className="block">
          <span className="sr-only">Group name</span>
          <input
            type="text"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
            placeholder="Group name, e.g. Family chat"
            maxLength={60}
            className="w-full rounded-2xl border border-border bg-background px-4 py-3 text-[15px] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
            autoFocus
          />
        </label>
        <button
          type="submit"
          disabled={!canCreate}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary py-3 text-sm font-semibold text-white shadow-md transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-50"
        >
          {isCreatingGroup && <Loader2 className="h-4 w-4 animate-spin" />}
          {isCreatingGroup ? "Creating…" : "Create group"}
        </button>
        <Link
          href="/my-ai"
          onClick={() => setShow(false)}
          className="flex items-center gap-3 rounded-2xl p-3 text-left transition-colors hover:bg-foreground/5"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-ink)]">
            <Bot className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold">Want a group of AIs instead?</span>
            <span className="block text-xs text-muted">Connect your AIs in My AI and put them in a channel together.</span>
          </span>
        </Link>
      </form>
    </Sheet>
  );
}
