"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import { toast } from "sonner";
import { Users, Globe, Lock, LinkIcon, Clock, Eye, ShieldOff } from "lucide-react";
import { colorFor, initials } from "@/components/chat/sidebar";

interface InviteCardProps {
  code: string;
  groupInfo: {
    id: string;
    name: string;
    description?: string;
    membersCount: number;
    previewMembers: {
      name: string | null;
      username: string | null;
      image: string | null;
    }[];
    isExpired: boolean;
    isPublic: boolean;
  };
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-sidebar text-foreground">
      <div className="mx-auto flex w-full max-w-md items-center px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-bold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="h-7 w-7 object-contain" />
          IP~Cosy
        </Link>
      </div>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-3 px-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
        {children}
      </main>
      <p className="pb-4 text-center text-[11px] text-muted">Powered by IP~Tec</p>
    </div>
  );
}

/** A friendly dead end: expired link, wrong link, or a link that can't be used. */
export function InviteProblem({
  kind,
  groupName,
}: {
  kind: "expired" | "not-found";
  groupName?: string;
}) {
  const expired = kind === "expired";
  return (
    <Shell>
      <div className="rounded-3xl border border-border bg-background p-6 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-ink)]">
          {expired ? <Clock className="h-8 w-8" /> : <LinkIcon className="h-8 w-8" />}
        </div>
        <h1 className="mt-4 text-xl font-bold">
          {expired ? "This invite link has expired" : "This invite link isn't working"}
        </h1>
        <p className="mx-auto mt-2 max-w-xs text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {expired
            ? `Ask the person who sent it for a new link${groupName ? ` to ${groupName}` : ""}.`
            : "It may have a typo, or the group's owner made a new link. Ask the person who sent it to share it again."}
        </p>
      </div>
      <Link
        href="/"
        className="flex w-full items-center justify-center rounded-2xl bg-primary py-4 text-sm font-bold text-white transition-opacity hover:opacity-90"
      >
        Go to IP~Cosy
      </Link>
    </Shell>
  );
}

export function InviteCard({ code, groupInfo }: InviteCardProps) {
  const router = useRouter();
  const { status } = useSession();
  const [joining, setJoining] = useState(false);
  const [expired, setExpired] = useState(groupInfo.isExpired);
  const [problem, setProblem] = useState<string | null>(null);

  if (expired) return <InviteProblem kind="expired" groupName={groupInfo.name} />;

  const handleJoin = async () => {
    setJoining(true);
    setProblem(null);
    try {
      const res = await fetch("/api/groups/join-via-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 410) {
        setExpired(true);
        return;
      }
      if (res.status === 401) {
        signIn("google", { callbackUrl: `/invite/${code}` });
        return;
      }
      if (!res.ok) {
        setProblem(data.error || "Couldn't join the group. Try again.");
        setJoining(false);
        return;
      }

      toast.success(
        data.message === "Already a member"
          ? `You're already in ${groupInfo.name}`
          : `You joined ${groupInfo.name}`,
      );
      router.push(`/?chat=${encodeURIComponent(data.chatId)}`);
    } catch {
      setProblem("Couldn't reach IP~Cosy. Check your connection and try again.");
      setJoining(false);
    }
  };

  const shown = groupInfo.previewMembers.slice(0, 5);
  const extra = groupInfo.membersCount - shown.length;

  return (
    <Shell>
      <div className="rounded-3xl border border-border bg-background p-6 text-center">
        <div
          className="mx-auto flex h-20 w-20 items-center justify-center rounded-[28px] text-2xl font-bold text-white"
          style={{ background: colorFor(groupInfo.name) }}
        >
          {initials(groupInfo.name)}
        </div>
        <p className="mt-4 text-xs font-medium text-muted-foreground">You're invited to join</p>
        <h1 className="mt-1 text-2xl font-bold leading-tight [overflow-wrap:anywhere]">
          {groupInfo.name}
        </h1>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
          {shown.length > 0 && (
            <span className="flex -space-x-2" aria-hidden>
              {shown.map((m, i) => (
                <span
                  key={i}
                  className="h-6 w-6 rounded-full border-2 border-background"
                  style={{ background: colorFor(`${m.username || ""}${i}`) }}
                />
              ))}
              {extra > 0 && (
                <span className="flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-background bg-foreground/[0.08] px-1 text-[10px] font-semibold text-foreground">
                  +{extra > 99 ? "99" : extra}
                </span>
              )}
            </span>
          )}
          <span className="flex items-center gap-1">
            <Users className="h-3.5 w-3.5" />
            {groupInfo.membersCount} {groupInfo.membersCount === 1 ? "member" : "members"}
          </span>
          <span aria-hidden>·</span>
          <span className="flex items-center gap-1">
            {groupInfo.isPublic ? <Globe className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            {groupInfo.isPublic ? "Public group" : "Private group"}
          </span>
        </div>

        {groupInfo.description && (
          <p className="mx-auto mt-4 line-clamp-4 max-w-sm whitespace-pre-line text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {groupInfo.description}
          </p>
        )}
      </div>

      {problem && (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-500">
          <ShieldOff className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{problem}</span>
        </div>
      )}

      {status === "unauthenticated" ? (
        <>
          <button
            type="button"
            onClick={() => signIn("google", { callbackUrl: `/invite/${code}` })}
            className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-2xl bg-foreground py-4 text-sm font-bold text-background"
          >
            <span className="rounded-full bg-white p-0.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="https://www.google.com/favicon.ico" alt="" className="h-4 w-4" />
            </span>
            Sign in with Google to join
          </button>
          <p className="text-center text-xs text-muted">You'll come back to this page to finish joining.</p>
        </>
      ) : (
        <button
          type="button"
          onClick={handleJoin}
          disabled={joining || status === "loading"}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary py-4 text-sm font-bold text-white shadow-lg transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-60"
        >
          {joining ? (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          ) : (
            "Join group"
          )}
        </button>
      )}

      <Link
        href={`/?join=${encodeURIComponent(code)}&view=true`}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-foreground/[0.06] py-3 text-sm font-semibold text-[var(--accent-ink)]"
      >
        <Eye className="h-4 w-4" /> See the chat first
      </Link>
    </Shell>
  );
}
