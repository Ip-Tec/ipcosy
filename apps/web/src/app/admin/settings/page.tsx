"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Crown, Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminHeader, Panel } from "@/components/admin/ui";

export default function AdminSettingsPage() {
  const [price, setPrice] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/admin/config")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.premiumPrice === "number") {
          setPrice(String(d.premiumPrice));
          setSaved(d.premiumPrice);
        }
      })
      .catch(() => toast.error("Couldn't load settings"))
      .finally(() => setLoading(false));
  }, []);

  const value = Number(price);
  const valid = price.trim() !== "" && Number.isInteger(value) && value >= 1;
  const changed = valid && value !== saved;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changed) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ premiumPrice: value }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Couldn't save the price");
      setSaved(value);
      toast.success(`Premium is now ₦${value.toLocaleString()}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save the price");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <AdminHeader title="Settings" detail="Things that apply to everyone on IP~Cosy." />
      {loading ? (
        <Skeleton className="h-56 w-full rounded-3xl" />
      ) : (
        <Panel className="max-w-md p-4">
          <form onSubmit={save} className="space-y-3">
            <div className="flex items-center gap-2">
              <Crown className="h-5 w-5 text-[#d4a017]" />
              <h2 className="font-semibold">Premium price</h2>
            </div>
            <p className="text-sm text-muted-foreground">One payment in naira. The Premium page, the Me page and the checkout all use this price.</p>
            <label className="relative block">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-bold text-muted-foreground">₦</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                aria-label="Premium price in naira"
                className="w-full rounded-2xl border border-border bg-background py-3 pl-9 pr-4 text-lg font-bold focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
              />
            </label>
            {!valid && price.trim() !== "" && <p className="text-xs text-red-500">Use a whole number of at least ₦1.</p>}
            <p className="text-xs text-muted-foreground">People who already have Premium keep it. New payments use the new price straight away.</p>
            <button type="submit" disabled={!changed || saving} className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary py-3 text-sm font-bold text-white disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {changed ? `Save ₦${value.toLocaleString()}` : "Saved"}
            </button>
          </form>
        </Panel>
      )}
    </>
  );
}
