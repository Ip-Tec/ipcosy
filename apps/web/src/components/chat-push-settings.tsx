"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Smartphone } from "lucide-react";

// Settings > Notifications: phone alerts for your own chats and groups.
// The device part is shared with My AI > Alerts: one subscription per device.

type GroupMode = "all" | "mentions" | "off";
type Prefs = { enabled: boolean; dms: boolean; groupMode: GroupMode; preview: boolean };
type Info = { configured: boolean; publicKey: string | null; devices: number; ready: boolean; prefs: Prefs };

const fromB64u = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function isIosNotInstalled() {
  if (typeof window === "undefined") return false;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

async function post(body: unknown) {
  const res = await fetch("/api/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "That didn't work. Try again.");
  return data;
}

function Toggle({ on, onChange, label, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`flex items-center justify-between gap-3 py-2 ${disabled ? "opacity-50" : "cursor-pointer"}`}>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-foreground/20"}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : "translate-x-0.5"}`} />
      </button>
    </label>
  );
}

export function ChatPushSettings() {
  const [info, setInfo] = useState<Info | null>(null);
  const [device, setDevice] = useState<"unknown" | "on" | "off">("unknown");
  const [working, setWorking] = useState(false);

  const load = useCallback(() => {
    fetch("/api/push", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setInfo(d?.prefs ? d : null))
      .catch(() => setInfo(null));
  }, []);

  useEffect(() => {
    load();
    if (!pushSupported()) return;
    navigator.serviceWorker
      .getRegistration("/sw.js")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setDevice(sub ? "on" : "off"))
      .catch(() => setDevice("off"));
  }, [load]);

  async function save(change: Partial<Prefs>) {
    if (!info) return;
    const before = info.prefs;
    setInfo({ ...info, prefs: { ...before, ...change } });
    try {
      const out = await post({ action: "set_prefs", prefs: change });
      setInfo((i) => (i ? { ...i, prefs: out.prefs } : i));
    } catch (e) {
      setInfo((i) => (i ? { ...i, prefs: before } : i));
      toast.error(e instanceof Error ? e.message : "That didn't save.");
    }
  }

  async function turnOnDevice() {
    if (!info?.publicKey) return;
    setWorking(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("Alerts are blocked for this site. Allow notifications in your browser settings, then try again.");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(info.publicKey) }));
      await post({ action: "subscribe", subscription: sub.toJSON() });
      setDevice("on");
      if (!info.prefs.enabled) await save({ enabled: true });
      toast.success("Chat alerts are on for this device.");
      load();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "This browser couldn't turn on alerts. Try Chrome on Android or a computer.");
    } finally {
      setWorking(false);
    }
  }

  async function turnOffDevice() {
    setWorking(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await post({ action: "unsubscribe", endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
      setDevice("off");
      load();
    } finally {
      setWorking(false);
    }
  }

  async function test() {
    setWorking(true);
    try {
      const out = await post({ action: "test" });
      toast.success(out.sent ? "Test sent. Check your phone." : "No device got it. Turn alerts on for this device first.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Test failed.");
    } finally {
      setWorking(false);
    }
  }

  if (!info) return null;
  const off = !info.prefs.enabled;

  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex items-center gap-2">
        <Smartphone className="h-5 w-5 text-[var(--accent-ink)]" />
        <p className="font-semibold">Phone alerts for chats</p>
      </div>
      {!info.configured ? (
        <p className="text-xs text-muted">Phone alerts aren't set up on the server yet.</p>
      ) : !info.ready ? (
        <p className="text-xs text-muted">Chat alerts are almost ready. They'll appear here once IpCosy finishes setting them up.</p>
      ) : !pushSupported() ? (
        <p className="text-xs text-muted">This browser can't get phone alerts. Try Chrome on Android, or a computer.</p>
      ) : (
        <>
          {isIosNotInstalled() && <p className="text-xs text-muted">On iPhone, add IpCosy to your Home Screen first (Share, then Add to Home Screen), then open it from there.</p>}
          <div className="flex flex-wrap items-center gap-2">
            {device === "on" ? (
              <>
                <span className="text-xs text-green-500">This device gets alerts.</span>
                <button type="button" disabled={working} onClick={test} className="cursor-pointer rounded-xl border border-border px-3 py-1.5 text-sm">
                  Send a test
                </button>
                <button type="button" disabled={working} onClick={turnOffDevice} className="cursor-pointer rounded-xl px-3 py-1.5 text-sm text-muted hover:text-foreground">
                  Stop alerts on this device
                </button>
              </>
            ) : (
              <button type="button" disabled={working || device === "unknown"} onClick={turnOnDevice} className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-primary px-3 py-1.5 text-sm font-semibold text-white">
                {working && <Loader2 className="h-4 w-4 animate-spin" />}
                Turn on for this device
              </button>
            )}
          </div>
          {device === "on" && <p className="text-xs text-muted">Stopping alerts on this device also stops My AI alerts here.</p>}
          <Toggle on={info.prefs.enabled} onChange={(v) => save({ enabled: v })} label="Chat alerts" hint="Your own messages never alert you. Muted chats stay quiet." />
          <Toggle on={info.prefs.dms} disabled={off} onChange={(v) => save({ dms: v })} label="Direct messages" hint="One alert per chat each minute at most." />
          <div className={`flex items-center justify-between gap-3 py-2 ${off ? "opacity-50" : ""}`}>
            <span className="min-w-0">
              <span className="block text-sm font-medium">Groups</span>
              <span className="block text-xs text-muted">"Mentions" means someone wrote @your-username.</span>
            </span>
            <select
              aria-label="Group alerts"
              disabled={off}
              value={info.prefs.groupMode}
              onChange={(e) => save({ groupMode: e.target.value as GroupMode })}
              className="rounded-xl border border-border bg-background px-2 py-1.5 text-sm"
            >
              <option value="mentions">Only mentions</option>
              <option value="all">Every message</option>
              <option value="off">Off</option>
            </select>
          </div>
          <Toggle on={info.prefs.preview} disabled={off} onChange={(v) => save({ preview: v })} label="Show message text" hint="Off shows only “New message” on the lock screen." />
        </>
      )}
    </div>
  );
}
