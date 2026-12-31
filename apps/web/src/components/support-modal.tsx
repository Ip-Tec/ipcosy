"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Send } from "lucide-react";
import { Sheet } from "@/components/chat/sheet";
import { SUPPORT_MESSAGE_MAX, SUPPORT_SUBJECT_MAX } from "@/lib/support-limits";

interface SupportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (ticket?: any) => void;
}

/** "Ask a question" form. Slides up on phones, sits in the middle on bigger screens. */
export function SupportModal({ isOpen, onClose, onSuccess }: SupportModalProps) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const canSend = subject.trim().length > 0 && message.trim().length > 0 && !isLoading;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;

    setIsLoading(true);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: subject.trim(), message: message.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Couldn't send your question. Try again.");

      toast.success("Question sent. We'll reply here.");
      setSubject("");
      setMessage("");
      onClose();
      onSuccess?.(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't send your question. Try again.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Sheet open={isOpen} onClose={() => !isLoading && onClose()} title="Ask support" subtitle="A person reads every question. Replies show on your Help page.">
      <form onSubmit={handleSubmit} className="space-y-3 pt-1">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">What's it about?</span>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={SUPPORT_SUBJECT_MAX}
            placeholder="For example: I can't join a group"
            className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
            disabled={isLoading}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-medium">Tell us more</span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            maxLength={SUPPORT_MESSAGE_MAX}
            placeholder="What happened, and what did you expect? Leave out passwords and card numbers."
            rows={6}
            className="w-full resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
            disabled={isLoading}
          />
          <span className="mt-1 block text-right text-[11px] text-muted">
            {message.length.toLocaleString()} / {SUPPORT_MESSAGE_MAX.toLocaleString()}
          </span>
        </label>

        <button
          type="submit"
          disabled={!canSend}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-50"
        >
          {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          Send question
        </button>
      </form>
    </Sheet>
  );
}
