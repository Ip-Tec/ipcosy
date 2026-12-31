"use client";

import { signOut } from "next-auth/react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  Bot,
  ChevronRight,
  Copy,
  Crown,
  Eye,
  FileUp,
  HelpCircle,
  LogOut,
  MessageSquare,
  PenLine,
  Settings,
  Share2,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { BackLink } from "@/components/back-link";
import { colorFor, initials } from "@/components/chat/sidebar";
import nextDynamic from "next/dynamic";

const UpgradeButton = nextDynamic(() => import("@/components/upgrade-button"), {
  ssr: false,
  loading: () => <div className="h-12 w-full animate-pulse rounded-2xl bg-foreground/10" />,
});

// Premium amber, readable on both themes.
const GOLD = "#d4a017";

export type MeStats = { messagesSent: number; groups: number; invited: number; linkVisits: number; joinedAt: string | null };

export function MeView({ user, stats, premiumPrice, origin }: { user: any; stats: MeStats | null; premiumPrice: number; origin: string }) {
  const username = user?.username || user?.name?.toLowerCase().replace(/\s+/g, "") || "user";
  const displayName = user?.name || username;
  const publicLink = `${origin}/${username}`;
  const referralLink = user?.referralCode ? `${origin}/r/${user.referralCode}` : "";
  const isPremium = !!user?.isPremium;
  const joined = stats?.joinedAt ? new Date(stats.joinedAt).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : null;

  const copy = (text: string, done: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast.success(done),
      () => toast.error("Couldn't copy. Long-press the link to copy it."),
    );
  const share = async (url: string, text: string, done: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "IP~Cosy", text, url });
      } catch {
        /* closed */
      }
    } else copy(url, done);
  };

  return (
    <div className="flex h-[100dvh] flex-col bg-background text-foreground">
      {/* Header */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-2 py-2">
        <BackLink className="flex items-center rounded-full p-2 transition-colors hover:bg-foreground/5">
          <ArrowLeft className="h-6 w-6" />
          <span className="sr-only">Back to chats</span>
        </BackLink>
        <h1 className="flex-1 text-lg font-bold">Me</h1>
        <Link href="/settings" aria-label="Settings" className="rounded-full p-2 transition-colors hover:bg-foreground/5">
          <Settings className="h-5 w-5" />
        </Link>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto w-full max-w-xl space-y-3 p-3 pb-[calc(24px+env(safe-area-inset-bottom))] md:p-6">
          {/* Profile card */}
          <section className="rounded-3xl bg-sidebar p-5 text-center shadow-sm">
            <div
              className="mx-auto flex h-24 w-24 items-center justify-center overflow-hidden rounded-full text-3xl font-bold text-white"
              style={{ backgroundColor: colorFor(username), boxShadow: isPremium ? `0 0 0 3px ${GOLD}` : undefined }}
            >
              {user?.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.image} alt="" className="h-full w-full object-cover" />
              ) : (
                initials(displayName)
              )}
            </div>
            <h2 className="mt-3 truncate text-xl font-bold">{displayName}</h2>
            <p className="truncate text-sm text-muted">@{username}</p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs">
              {isPremium ? (
                <span className="flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold" style={{ color: GOLD, backgroundColor: `${GOLD}1f` }}>
                  <Crown className="h-3.5 w-3.5" /> Premium
                </span>
              ) : (
                <span className="rounded-full bg-foreground/[0.06] px-2.5 py-1 font-semibold text-muted-foreground">Free plan</span>
              )}
              {joined && <span className="text-muted">Joined {joined}</span>}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat icon={<MessageSquare className="h-4 w-4" />} label="Messages sent" value={stats?.messagesSent} />
              <Stat icon={<Users className="h-4 w-4" />} label="Groups" value={stats?.groups} />
              <Stat icon={<Eye className="h-4 w-4" />} label="Link visits" value={stats?.linkVisits ?? user?.profileViews} />
              <Stat icon={<UserPlus className="h-4 w-4" />} label="Friends invited" value={stats?.invited} />
            </div>
          </section>

          {/* Links */}
          <section className="rounded-3xl bg-sidebar p-4 shadow-sm">
            <h3 className="mb-3 px-1 text-xs font-semibold uppercase tracking-wide text-muted">Your links</h3>
            <LinkRow
              title="Message me link"
              detail="Anyone with it can send you a message, even without a name."
              url={publicLink}
              onCopy={() => copy(publicLink, "Link copied")}
              onShare={() => share(publicLink, "Send me an anonymous message on IP~Cosy", "Link copied")}
            />
            {referralLink && (
              <>
                <div className="my-3 h-px bg-border" />
                <LinkRow
                  title="Invite link"
                  detail="Friends who sign up with it count as invited by you."
                  url={referralLink}
                  onCopy={() => copy(referralLink, "Invite link copied")}
                  onShare={() => share(referralLink, "Join me on IP~Cosy", "Invite link copied")}
                />
              </>
            )}
          </section>

          {/* Premium */}
          {!isPremium && (
            <section className="rounded-3xl p-4 shadow-sm" style={{ backgroundColor: `${GOLD}14`, border: `1px solid ${GOLD}40` }}>
              <div className="mb-3 flex items-center gap-2">
                <Crown className="h-5 w-5" style={{ color: GOLD }} />
                <h3 className="font-bold">IP~Cosy Premium</h3>
                <span className="ml-auto text-sm font-bold">₦{premiumPrice.toLocaleString()}</span>
              </div>
              <ul className="mb-4 space-y-2 text-sm">
                <Perk icon={<PenLine className="h-4 w-4" />} text="Change your username any time" />
                <Perk icon={<Users className="h-4 w-4" />} text="Create more than 1 group, with more than 10 members" />
                <Perk icon={<ShieldCheck className="h-4 w-4" />} text="Make admins in your groups and see sender details" />
                <Perk icon={<FileUp className="h-4 w-4" />} text="Send images up to 20 MB and files up to 100 MB" />
              </ul>
              <UpgradeButton
                user={user}
                premiumPrice={premiumPrice}
                className="w-full cursor-pointer rounded-2xl bg-foreground py-3 text-sm font-bold text-background shadow-md transition-opacity hover:opacity-90 active:scale-[0.99]"
              >
                Upgrade for ₦{premiumPrice.toLocaleString()}
              </UpgradeButton>
              <p className="mt-2 text-center text-xs text-muted">
                One payment, not a subscription.{" "}
                <Link href="/premium" className="font-semibold text-[var(--accent-ink)]">See everything included</Link>
              </p>
            </section>
          )}

          {/* Rows */}
          <section className="overflow-hidden rounded-3xl bg-sidebar shadow-sm">
            <Row href="/settings" icon={<PenLine className="h-5 w-5" />} label="Change username" detail={isPremium ? "Pick a new name" : "Premium lets you change it after the first time"} />
            <Row href="/my-ai" icon={<Bot className="h-5 w-5" />} label="My AI" detail="Connect your AIs and chat with them" />
            <Row href="/settings" icon={<Settings className="h-5 w-5" />} label="Settings" detail="Theme, notifications, account" />
            <Row href="/support" icon={<HelpCircle className="h-5 w-5" />} label="Help and support" detail="Ask a question or report a problem" />
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/" })}
              className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-red-500 transition-colors hover:bg-red-500/10"
            >
              <LogOut className="h-5 w-5" />
              <span className="text-sm font-semibold">Log out</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | undefined }) {
  return (
    <div className="rounded-2xl bg-foreground/[0.04] px-2 py-3">
      <p className="text-xl font-bold tabular-nums">{value === undefined ? <span className="text-muted">–</span> : value.toLocaleString()}</p>
      <p className="mt-0.5 flex items-center justify-center gap-1 text-[11px] text-muted">
        <span className="text-[var(--accent-ink)]">{icon}</span>
        {label}
      </p>
    </div>
  );
}

function LinkRow({ title, detail, url, onCopy, onShare }: { title: string; detail: string; url: string; onCopy: () => void; onShare: () => void }) {
  return (
    <div>
      <p className="px-1 text-sm font-semibold">{title}</p>
      <p className="mb-2 px-1 text-xs text-muted">{detail}</p>
      <div className="flex items-center gap-1 rounded-2xl border border-border bg-background p-1.5 pl-3">
        <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{url}</p>
        <button type="button" onClick={onCopy} aria-label={`Copy ${title.toLowerCase()}`} className="cursor-pointer rounded-xl p-2 text-[var(--accent-ink)] hover:bg-foreground/5">
          <Copy className="h-4 w-4" />
        </button>
        <button type="button" onClick={onShare} aria-label={`Share ${title.toLowerCase()}`} className="cursor-pointer rounded-xl bg-primary p-2 text-white hover:opacity-90">
          <Share2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function Perk({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 shrink-0" style={{ color: GOLD }}>
        {icon}
      </span>
      <span>{text}</span>
    </li>
  );
}

function Row({ href, icon, label, detail }: { href: string; icon: React.ReactNode; label: string; detail: string }) {
  return (
    <Link href={href} className="flex items-center gap-3 border-b border-border px-4 py-3 transition-colors hover:bg-foreground/5">
      <span className="text-[var(--accent-ink)]">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block truncate text-xs text-muted">{detail}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
    </Link>
  );
}
