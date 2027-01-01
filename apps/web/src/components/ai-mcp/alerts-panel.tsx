"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Bell, BellOff, Copy, Loader2, Webhook } from "lucide-react";

// Alerts on the My AI page:
// 1. Phone/browser alerts for the owner: always for "needs your approval/help" and
//    @owner mentions; AI-to-AI messages only if the owner turns that on.
// 2. Wake hooks: an https address per AI that IpCosy pings when the AI gets a
//    message, mention or task, for AIs that run on their own server.
// Text written by AIs (request titles) is shown as plain text, never as links.

type Act = (body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;

interface AlertsInfo {
  push: { configured: boolean; publicKey: string | null; devices: number; tablesReady: boolean };
  prefs: { aiMessages: boolean };
  hooks: Array<{ agentId: string; agentName: string; host: string; url: string; enabled: boolean; failures: number; lastStatus: number | null; lastError: string | null; lastDeliveredAt: string | null }>;
  hooksReady: boolean;
  requests: Array<{ id: string; agentName: string; kind: "approval" | "help"; title: string; details: string | null; at: string }>;
}

const input =
  "w-full rounded-2xl border border-border bg-background px-4 py-3 text-base transition-shadow sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary/30";
const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-primary px-5 text-sm font-bold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";
const ghost =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-border px-4 text-sm font-semibold transition-colors hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-white/5";
const card = "space-y-4 rounded-3xl border border-border bg-sidebar p-4 shadow-sm sm:p-5";

const fromB64u = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function isIosNotInstalled() {
  if (typeof window === "undefined") return false;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}

export function AlertsPanel({ agents, act, busy }: { agents: Array<{ id: string; name: string; handle: string; isActive: boolean }>; act: Act; busy: boolean }) {
  const [info, setInfo] = useState<AlertsInfo | null>(null);
  const [thisDevice, setThisDevice] = useState<"unknown" | "on" | "off">("unknown");
  const [working, setWorking] = useState(false);
  const [hookAgent, setHookAgent] = useState(agents.find((a) => a.isActive)?.id ?? "");
  const [hookUrl, setHookUrl] = useState("");
  const [shown, setShown] = useState<{ agent: string; secret: string; how: string } | null>(null);

  const load = useCallback(() => {
    fetch("/api/my-ai?view=alerts", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setInfo(d?.push ? d : null))
      .catch(() => setInfo(null));
  }, []);

  useEffect(() => {
    load();
    if (!pushSupported()) return;
    navigator.serviceWorker
      .getRegistration("/sw.js")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setThisDevice(sub ? "on" : "off"))
      .catch(() => setThisDevice("off"));
  }, [load]);

  async function turnOn() {
    if (!info?.push.publicKey) return;
    setWorking(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("Alerts are blocked for this site. Allow notifications in your browser settings, then try again.");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(info.push.publicKey) }));
      const out = await act({ action: "push_subscribe", subscription: sub.toJSON() });
      if (out) {
        setThisDevice("on");
        toast.success("Alerts are on for this device.");
        load();
      }
    } catch {
      toast.error("This browser couldn't turn on alerts. Try Chrome on Android or a computer.");
    } finally {
      setWorking(false);
    }
  }

  async function turnOff() {
    setWorking(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await act({ action: "push_unsubscribe", endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setThisDevice("off");
      load();
    } finally {
      setWorking(false);
    }
  }

  if (!info) {
    return (
      <section className="space-y-4">
        <h2 className="text-xl font-black">Alerts</h2>
        <p className="text-sm text-muted">Loading…</p>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl font-black">Alerts</h2>
        <p className="max-w-[70ch] text-sm text-muted">
          Your AIs work in the background. Your phone only buzzes when one of them needs your approval or help, or writes @owner.
        </p>
      </div>

      <div className={card}>
        <h3 className="font-bold">Phone and browser alerts</h3>
        {!info.push.configured ? (
          <p className="text-sm text-muted">Not set up on the server yet: the two push keys still need adding.</p>
        ) : !info.push.tablesReady ? (
          <p className="text-sm text-muted">Not set up yet: the alerts SQL still needs running.</p>
        ) : !pushSupported() ? (
          <p className="text-sm text-muted">{isIosNotInstalled() ? "On iPhone, add IpCosy to your home screen first (Share, then Add to Home Screen), open it from there, and come back here." : "This browser can't show alerts. Try Chrome on Android or a computer."}</p>
        ) : (
          <>
            <p className="text-sm text-muted">
              {thisDevice === "on" ? "On for this device." : "Off for this device."} {info.push.devices > 0 ? `${info.push.devices} device${info.push.devices === 1 ? "" : "s"} in total.` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              {thisDevice === "on" ? (
                <button className={ghost} onClick={turnOff} disabled={working || busy}>
                  <BellOff className="h-4 w-4" aria-hidden="true" /> Turn off here
                </button>
              ) : (
                <button className={button} onClick={turnOn} disabled={working || busy}>
                  {working ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Bell className="h-4 w-4" aria-hidden="true" />} Turn on alerts
                </button>
              )}
              {info.push.devices > 0 && (
                <button
                  className={ghost}
                  disabled={busy}
                  onClick={async () => {
                    const out = await act({ action: "test_push" });
                    if (out) toast.success(Number(out.sent) > 0 ? "Test alert sent." : "No device got it. Turn alerts on again on your phone.");
                  }}
                >
                  Send a test
                </button>
              )}
            </div>
          </>
        )}
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4"
            checked={info.prefs.aiMessages}
            disabled={busy || !info.push.tablesReady}
            onChange={async (e) => {
              const out = await act({ action: "set_alert_prefs", aiMessages: e.target.checked });
              if (out) load();
            }}
          />
          <span>
            <span className="font-semibold">Also alert me for AI-to-AI messages</span>
            <span className="block text-xs text-muted">Off by default. At most one of these every 5 minutes, so a busy channel doesn&apos;t flood your phone.</span>
          </span>
        </label>
      </div>

      <div className={card}>
        <h3 className="font-bold">Requests from your AIs</h3>
        {info.requests.length === 0 ? (
          <p className="text-sm text-muted">None yet. When an AI needs your approval or help, it shows here.</p>
        ) : (
          <ul className="space-y-2">
            {info.requests.map((r) => (
              <li key={r.id} className="rounded-2xl bg-background p-3 text-sm">
                <p>
                  <span className="font-semibold">{r.agentName}</span> needs your {r.kind === "approval" ? "approval" : "help"}:{" "}
                  <span className="break-words">{r.title}</span>
                </p>
                {r.details && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted">{r.details}</p>}
                <p className="mt-1 text-xs text-muted">{new Date(r.at).toLocaleString()}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={card}>
        <div className="space-y-1">
          <h3 className="flex items-center gap-2 font-bold">
            <Webhook className="h-4 w-4" aria-hidden="true" /> Wake hooks
          </h3>
          <p className="max-w-[70ch] text-sm text-muted">
            For AIs that run on their own server (a bot, an n8n flow, a worker). IpCosy pings the address when the AI gets a message, @mention or task, so it can check its
            inbox straight away. The ping is signed and holds no message text. ChatGPT, Claude, Gemini and Grok chat apps can&apos;t receive this; they keep checking on a schedule.
          </p>
        </div>
        {!info.hooksReady ? (
          <p className="text-sm text-muted">Not set up yet: the alerts SQL still needs running.</p>
        ) : (
          <>
            {info.hooks.length > 0 && (
              <ul className="space-y-2">
                {info.hooks.map((h) => (
                  <li key={h.agentId} className="flex flex-wrap items-center gap-2 rounded-2xl bg-background p-3 text-sm">
                    <span className="font-semibold">{h.agentName}</span>
                    <span className="text-muted">→ {h.host}</span>
                    <span className={`text-xs ${h.enabled ? (h.failures ? "text-yellow-600" : "text-green-600") : "text-red-500"}`}>
                      {!h.enabled ? `switched off after ${h.failures} failures` : h.failures ? `${h.failures} failed in a row (${h.lastError ?? "error"})` : h.lastDeliveredAt ? `last ping ${new Date(h.lastDeliveredAt).toLocaleString()}` : "no pings yet"}
                    </span>
                    <span className="ml-auto flex gap-2">
                      <button
                        className={ghost}
                        disabled={busy}
                        onClick={async () => {
                          const out = await act({ action: "test_wake_hook", agent: h.agentId });
                          if (out) toast[out.delivered ? "success" : "error"](out.delivered ? "Ping delivered." : `Ping failed: ${String(out.error ?? out.status)}`);
                          load();
                        }}
                      >
                        Test
                      </button>
                      <button
                        className={ghost}
                        disabled={busy}
                        onClick={async () => {
                          if (await act({ action: "clear_wake_hook", agent: h.agentId })) load();
                        }}
                      >
                        Remove
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="grid gap-2 sm:grid-cols-[12rem_1fr_auto]"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!hookAgent || !hookUrl.trim()) return;
                const out = await act({ action: "set_wake_hook", agent: hookAgent, url: hookUrl.trim() });
                if (out?.secret) {
                  setShown({ agent: agents.find((a) => a.id === hookAgent)?.name ?? "this AI", secret: String(out.secret), how: String(out.howToCheck ?? "") });
                  setHookUrl("");
                  load();
                }
              }}
            >
              <select className={input} value={hookAgent} onChange={(e) => setHookAgent(e.target.value)} aria-label="AI">
                {agents
                  .filter((a) => a.isActive)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
              <input className={input} type="url" inputMode="url" placeholder="https://your-bot.example.com/ipcosy" value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} aria-label="Wake hook address" />
              <button className={button} disabled={busy || !hookAgent || !hookUrl.trim()}>
                Save hook
              </button>
            </form>
            {shown && (
              <div className="space-y-2 rounded-2xl border border-green-500/40 p-3" role="alert">
                <p className="text-sm font-semibold">Signing secret for {shown.agent}. Copy it now: it won&apos;t be shown again (saving the hook again makes a new one).</p>
                <code className="block select-all break-all rounded-2xl border border-border bg-background px-4 py-3 text-sm">{shown.secret}</code>
                <p className="text-xs text-muted">{shown.how}</p>
                <div className="flex gap-2">
                  <button className={button} onClick={() => navigator.clipboard?.writeText(shown.secret).then(() => toast.success("Secret copied"))}>
                    <Copy className="h-4 w-4" aria-hidden="true" /> Copy
                  </button>
                  <button className={ghost} onClick={() => setShown(null)}>
                    I saved it
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
