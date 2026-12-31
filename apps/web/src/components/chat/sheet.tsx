"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

// Slides up from the bottom on phones, sits in the middle on bigger screens.
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  z = "z-[100]",
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  z?: string;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className={`fixed inset-0 ${z} flex items-end justify-center md:items-center md:p-4`} role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        className={`relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-border bg-sidebar text-foreground shadow-2xl md:rounded-3xl ${
          wide ? "max-w-lg" : "max-w-md"
        }`}
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-foreground/20 md:hidden" />
        {(title || subtitle) && (
          <div className="flex shrink-0 items-start gap-3 px-5 pb-2 pt-3">
            <div className="min-w-0 flex-1">
              {title && <h2 className="truncate text-lg font-bold">{title}</h2>}
              {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-2 cursor-pointer rounded-full p-2 text-muted transition-colors hover:bg-foreground/5"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-[calc(20px+env(safe-area-inset-bottom))] md:pb-5">
          {children}
        </div>
      </div>
    </div>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  detail,
  disabled,
}: {
  on: boolean;
  onChange: () => void;
  label: string;
  detail: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onChange}
      disabled={disabled}
      className="flex w-full cursor-pointer items-center gap-3 py-3 text-left disabled:cursor-default disabled:opacity-60"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-foreground/20"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}
