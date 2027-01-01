"use client";

export const dynamic = "force-dynamic";

import { useTheme } from "next-themes";
import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import { toast } from "sonner";
import { LoginPrompt } from "@/components/login-prompt";
import { BackLink } from "@/components/back-link";
import { APP_VERSION } from "@/lib/constants";
import { Skeleton } from "@/components/ui/skeleton";
import { SupportModal } from "@/components/support-modal";
import { ChatPushSettings } from "@/components/chat-push-settings";
import {
  ArrowLeft,
  AtSign,
  Bell,
  BookOpen,
  BellOff,
  Check,
  ChevronDown,
  ChevronRight,
  Crown,
  Loader2,
  LifeBuoy,
  Lock,
  Monitor,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
  Undo2,
} from "lucide-react";

const USERNAME_RULE = /^[a-zA-Z0-9_]{3,20}$/;
const GOLD = "#d4a017";

export default function SettingsPage() {
  const { data: session, status } = useSession();
  const { theme, setTheme } = useTheme();
  const [isMounted, setIsMounted] = useState(false);
  const [dbUser, setDbUser] = useState<any>(null);
  const [premiumPrice, setPremiumPrice] = useState(450);
  const [username, setUsername] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState("");
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | "unsupported">("default");
  const [supportOpen, setSupportOpen] = useState(false);
  const [openTickets, setOpenTickets] = useState(0);
  const [deletionDate, setDeletionDate] = useState<Date | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);

  const loadTickets = useCallback(() => {
    fetch("/api/support")
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data)) setOpenTickets(data.filter((t: any) => t.status === "OPEN" || t.status === "IN_PROGRESS").length);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setIsMounted(true);
    setNotifPermission("Notification" in window ? Notification.permission : "unsupported");
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    fetch("/api/user/status")
      .then((res) => res.json())
      .then((data) => {
        if (!data || data.error) return;
        setDbUser(data);
        setUsername(data.username || "");
        setDeletionDate(data.deletionRequestedAt ? new Date(new Date(data.deletionRequestedAt).getTime() + 35 * 864e5) : null);
      })
      .catch(() => {});
    fetch("/api/admin/config")
      .then((res) => res.json())
      .then((data) => {
        if (data?.premiumPrice) setPremiumPrice(data.premiumPrice);
      })
      .catch(() => {});
    loadTickets();
  }, [session, status, loadTickets]);

  const user = dbUser || (session?.user as any);
  const isPremium = !!user?.isPremium;
  const savedName: string = dbUser?.username || "";
  const canChangeName = isPremium || !savedName;

  const saveName = async () => {
    const value = username.trim();
    if (!USERNAME_RULE.test(value)) {
      setNameError("Use 3 to 20 letters, numbers or underscores.");
      return;
    }
    setSavingName(true);
    setNameError("");
    try {
      const res = await fetch("/api/user/username", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: value }),
      });
      if (res.ok) {
        toast.success("Username saved");
        setDbUser({ ...(dbUser || {}), username: value });
        setEditingName(false);
      } else {
        setNameError((await res.text()) || "Couldn't save that username");
      }
    } catch {
      setNameError("Couldn't reach IP~Cosy. Check your connection and try again.");
    } finally {
      setSavingName(false);
    }
  };

  const askNotifications = async () => {
    if (!("Notification" in window)) return;
    const result = await Notification.requestPermission();
    setNotifPermission(result);
    if (result === "granted") toast.success("Notifications turned on");
  };

  const requestDeletion = async () => {
    setDeleteBusy(true);
    try {
      const res = await fetch("/api/user/delete-account", { method: "POST", headers: { "Content-Type": "application/json" } });
      if (!res.ok) return toast.error((await res.text()) || "Couldn't schedule the deletion");
      const data = await res.json();
      setDeletionDate(new Date(data.deletionDate));
      setConfirmDelete(false);
      toast.success("Your account will be deleted in 35 days unless you cancel");
    } catch {
      toast.error("Couldn't reach IP~Cosy. Try again.");
    } finally {
      setDeleteBusy(false);
    }
  };

  const cancelDeletion = async () => {
    setDeleteBusy(true);
    try {
      const res = await fetch("/api/user/delete-account", { method: "DELETE", headers: { "Content-Type": "application/json" } });
      if (!res.ok) return toast.error((await res.text()) || "Couldn't cancel the deletion");
      setDeletionDate(null);
      toast.success("Deletion cancelled. Your account stays.");
    } catch {
      toast.error("Couldn't reach IP~Cosy. Try again.");
    } finally {
      setDeleteBusy(false);
    }
  };

  if (!isMounted || status === "loading")
    return (
      <div className="flex h-[100dvh] flex-col bg-background text-foreground">
        <div className="flex items-center gap-3 border-b border-border bg-sidebar px-3 py-3">
          <Skeleton className="h-6 w-28" />
        </div>
        <div className="mx-auto w-full max-w-xl flex-1 space-y-3 p-4">
          <Skeleton className="h-28 w-full rounded-3xl" />
          <Skeleton className="h-20 w-full rounded-3xl" />
          <Skeleton className="h-36 w-full rounded-3xl" />
        </div>
      </div>
    );
  if (status === "unauthenticated") return <LoginPrompt />;

  const themes = [
    { value: "light", label: "Light", icon: <Sun className="h-4 w-4" /> },
    { value: "dark", label: "Dark", icon: <Moon className="h-4 w-4" /> },
    { value: "system", label: "Phone", icon: <Monitor className="h-4 w-4" /> },
  ];

  return (
    <div className="flex h-[100dvh] flex-col bg-background text-foreground">
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-2 py-2">
        <BackLink className="flex items-center rounded-full p-2 transition-colors hover:bg-foreground/5">
          <ArrowLeft className="h-6 w-6" />
          <span className="sr-only">Back</span>
        </BackLink>
        <h1 className="text-lg font-bold">Settings</h1>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto w-full max-w-xl space-y-3 p-3 pb-[calc(24px+env(safe-area-inset-bottom))] md:p-6">
          {/* Account */}
          <Group label="Account">
            <div className="px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="text-[var(--accent-ink)]">
                  <AtSign className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">Username</p>
                  {!editingName && <p className="truncate text-xs text-muted">{savedName ? `@${savedName}` : "Not set yet"}</p>}
                </div>
                {!editingName &&
                  (canChangeName ? (
                    <button
                      type="button"
                      onClick={() => {
                        setUsername(savedName);
                        setNameError("");
                        setEditingName(true);
                      }}
                      className="cursor-pointer rounded-xl px-3 py-1.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-foreground/5"
                    >
                      {savedName ? "Change" : "Set"}
                    </button>
                  ) : (
                    <Link href="/premium" className="flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold" style={{ color: GOLD }}>
                      <Lock className="h-3.5 w-3.5" /> Premium
                    </Link>
                  ))}
              </div>
              {editingName && (
                <form
                  className="mt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveName();
                  }}
                >
                  <div className="flex items-center rounded-2xl border border-border bg-background pl-3 focus-within:ring-2 focus-within:ring-[var(--accent-soft)]">
                    <span className="text-muted">@</span>
                    <input
                      autoFocus
                      value={username}
                      onChange={(e) => {
                        setUsername(e.target.value.replace(/\s/g, ""));
                        setNameError("");
                      }}
                      maxLength={20}
                      autoCapitalize="none"
                      autoComplete="off"
                      spellCheck={false}
                      aria-label="New username"
                      className="min-w-0 flex-1 bg-transparent px-1 py-2.5 text-[15px] focus:outline-none"
                    />
                  </div>
                  <p className={`mt-1.5 text-xs ${nameError ? "text-red-500" : "text-muted"}`}>
                    {nameError || "3 to 20 letters, numbers or underscores. It's also your message-me link."}
                  </p>
                  {!isPremium && !savedName && <p className="mt-1 text-xs text-muted">On the free plan you can set it once. Premium lets you change it later.</p>}
                  <div className="mt-3 flex justify-end gap-2">
                    <button type="button" onClick={() => setEditingName(false)} className="cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold hover:bg-foreground/5">
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingName || username.trim() === savedName}
                      className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {savingName ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
                    </button>
                  </div>
                </form>
              )}
            </div>
            {!isPremium && (
              <RowLink
                href="/premium"
                icon={<Crown className="h-5 w-5" style={{ color: GOLD }} />}
                label="Get Premium"
                detail={`Change your username, bigger groups and files · ₦${premiumPrice.toLocaleString()}`}
              />
            )}
          </Group>

          {/* Appearance */}
          <Group label="Appearance">
            <div className="px-4 py-3">
              <p className="mb-2 text-sm font-semibold">Theme</p>
              <div className="grid grid-cols-3 gap-1 rounded-2xl bg-foreground/[0.06] p-1" role="radiogroup" aria-label="Theme">
                {themes.map((t) => {
                  const active = (theme || "light") === t.value;
                  return (
                    <button
                      key={t.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setTheme(t.value)}
                      className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-medium transition-colors ${
                        active ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:bg-foreground/5"
                      }`}
                    >
                      {t.icon}
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted">Phone follows your phone or computer's own light or dark setting.</p>
            </div>
          </Group>

          {/* Notifications */}
          <Group label="Notifications">
            <div className="flex items-center gap-3 px-4 py-3">
              <span className={notifPermission === "granted" ? "text-green-500" : notifPermission === "denied" ? "text-red-500" : "text-[var(--accent-ink)]"}>
                {notifPermission === "granted" ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Message alerts</p>
                <p className="text-xs text-muted">
                  {notifPermission === "granted"
                    ? "On. You get alerts while IP~Cosy is open."
                    : notifPermission === "denied"
                      ? "Blocked. Allow notifications for this site in your browser settings."
                      : notifPermission === "unsupported"
                        ? "This browser doesn't support notifications."
                        : "Off. Turn on to get alerts while IP~Cosy is open."}
                </p>
              </div>
              {notifPermission === "default" && (
                <button type="button" onClick={askNotifications} className="cursor-pointer rounded-xl bg-primary px-3 py-1.5 text-sm font-semibold text-white">
                  Turn on
                </button>
              )}
            </div>
            <div className="px-4 pb-3">
              <ChatPushSettings />
            </div>
          </Group>

          {/* Help */}
          <Group label="Help">
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="flex w-full cursor-pointer items-center gap-3 border-b border-border px-4 py-3 text-left transition-colors hover:bg-foreground/5"
            >
              <span className="text-[var(--accent-ink)]">
                <Plus className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Ask for help</span>
                <span className="block text-xs text-muted">Send a question or report a problem</span>
              </span>
            </button>
            <RowLink
              href="/tutorial"
              icon={<BookOpen className="h-5 w-5" />}
              label="How IP~Cosy works"
              detail="Short guides, and the quick tour again"
              last
            />
            <RowLink
              href="/support"
              icon={<LifeBuoy className="h-5 w-5" />}
              label="My help requests"
              detail={openTickets > 0 ? `${openTickets} waiting for a reply` : "See your past requests and replies"}
              badge={openTickets > 0 ? openTickets : undefined}
            />
          </Group>

          {/* Privacy */}
          <Group label="Privacy and data">
            <button
              type="button"
              onClick={() => setShowPrivacy(!showPrivacy)}
              aria-expanded={showPrivacy}
              className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-foreground/5"
            >
              <span className="text-[var(--accent-ink)]">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">How IP~Cosy handles your data</span>
                <span className="block text-xs text-muted">Anonymous mode, sign-in, files and history</span>
              </span>
              <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${showPrivacy ? "rotate-180" : ""}`} />
            </button>
            {showPrivacy && (
              <div className="space-y-3 border-t border-border px-4 py-3 text-xs leading-relaxed text-muted">
                <Fact title="Anonymous mode">Your name is masked in the chat when anonymous mode is on. IP~Cosy processes account and message information to run the service. Messages are not end-to-end encrypted.</Fact>
                <Fact title="Google sign-in">Google handles sign-in. IP~Cosy stores profile and session information for your account.</Fact>
                <Fact title="Check attachments">Files can contain names, authorship details and other identifying information. Check their contents before sending anonymously.</Fact>
                <Fact title="Chat history">Messages are stored for delivery and conversation history. Shared messages may be retained when an account is deleted.</Fact>
                <Fact title="Stored files">Removing a message does not automatically remove its stored attachment. Free accounts can upload images up to 4 MB and other files up to 16 MB. Premium accounts can upload images up to 20 MB and other files up to 100 MB.</Fact>
                <Fact title="Account and device information">Cookies and device identifiers support sessions and anonymous messages. Some sender details may be shown through premium features.</Fact>
              </div>
            )}
          </Group>

          {/* Delete account */}
          <Group label="Delete account">
            {deletionDate ? (
              <div className="px-4 py-3">
                <p className="text-sm font-semibold text-orange-500">Your account is set to be deleted</p>
                <p className="mt-1 text-xs text-muted">
                  It will be deleted on {deletionDate.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}. You can cancel any time before then.
                </p>
                <button
                  type="button"
                  onClick={cancelDeletion}
                  disabled={deleteBusy}
                  className="mt-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-border py-2.5 text-sm font-semibold hover:bg-foreground/5 disabled:opacity-60"
                >
                  {deleteBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />} Keep my account
                </button>
              </div>
            ) : confirmDelete ? (
              <div className="px-4 py-3">
                <p className="text-sm font-semibold">Delete your account?</p>
                <p className="mt-1 text-xs text-muted">
                  Your account and its data will be deleted for good after 35 days. Messages you sent in chats stay, so conversations still make sense. You can cancel within the 35 days.
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={() => setConfirmDelete(false)} className="flex-1 cursor-pointer rounded-2xl py-2.5 text-sm font-semibold hover:bg-foreground/5">
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={requestDeletion}
                    disabled={deleteBusy}
                    className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-red-500 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    {deleteBusy && <Loader2 className="h-4 w-4 animate-spin" />} Delete in 35 days
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-red-500 transition-colors hover:bg-red-500/10"
              >
                <Trash2 className="h-5 w-5" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Delete my account</span>
                  <span className="block text-xs text-red-500/80">You get 35 days to change your mind</span>
                </span>
              </button>
            )}
          </Group>

          <p className="pt-2 text-center text-xs text-muted">IP~Cosy {APP_VERSION}</p>
        </div>
      </div>

      <SupportModal isOpen={supportOpen} onClose={() => setSupportOpen(false)} onSuccess={loadTickets} />
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-1.5 px-4 text-xs font-semibold uppercase tracking-wide text-muted">{label}</h2>
      <div className="overflow-hidden rounded-3xl bg-sidebar shadow-sm">{children}</div>
    </section>
  );
}

function RowLink({ href, icon, label, detail, badge, last }: { href: string; icon: React.ReactNode; label: string; detail: string; badge?: number; last?: boolean }) {
  return (
    <Link href={href} className={`flex items-center gap-3 px-4 py-3 transition-colors hover:bg-foreground/5 ${last ? "" : "border-t border-border"}`}>
      <span className="text-[var(--accent-ink)]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block truncate text-xs text-muted">{detail}</span>
      </span>
      {badge !== undefined && <span className="min-w-[20px] rounded-full bg-primary px-1.5 py-0.5 text-center text-[11px] font-bold text-white">{badge}</span>}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </Link>
  );
}

function Fact({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <p>
      <span className="font-semibold text-foreground">{title}:</span> {children}
    </p>
  );
}
