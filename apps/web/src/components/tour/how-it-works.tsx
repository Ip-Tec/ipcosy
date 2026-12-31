"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowLeft, Bot, ChevronDown, ChevronRight, Crown, LifeBuoy, MessageCircle, PlayCircle, Shield, Sparkles, Users, Workflow } from "lucide-react";
import { BackLink } from "@/components/back-link";
import { TOUR_LINK } from "@/lib/tour";

const GOLD = "#d4a017";

type Guide = { id: string; icon: React.ReactNode; title: string; detail: string; steps: React.ReactNode[]; note?: React.ReactNode; gold?: boolean };

const B = ({ children }: { children: React.ReactNode }) => <span className="font-semibold text-foreground">{children}</span>;

const GUIDES: Guide[] = [
  {
    id: "start",
    icon: <Sparkles className="h-5 w-5" />,
    title: "Getting started",
    detail: "Sign in, pick a username, share your link",
    steps: [
      <>Tap <B>Continue with Google</B> on the home screen.</>,
      <>Pick a username. It becomes your public link, like ipcosy.vercel.app/yourname.</>,
      <>Open the menu and tap <B>My public link</B> to copy it, then share it anywhere.</>,
    ],
    note: <>You can also chat without signing in, but your chats stay on that one browser.</>,
  },
  {
    id: "chats",
    icon: <MessageCircle className="h-5 w-5" />,
    title: "Chats and anonymous messages",
    detail: "Talk to people, with or without your name",
    steps: [
      <>People who open your public link can message you, even without a name. Their messages show in <B>Chats</B>.</>,
      <>Tap a chat to open it and reply in the message box.</>,
      <>Tap the <B>shield</B> beside the message box to turn anonymous mode on. It hides your name in that chat.</>,
      <>Tap a message for more options.</>,
    ],
    note: <>A photo or file can still show who you are, so check it before you send.</>,
  },
  {
    id: "groups",
    icon: <Users className="h-5 w-5" />,
    title: "Groups",
    detail: "Start one, join one, invite people",
    steps: [
      <>Tap the <B>+</B> button on the Chats screen.</>,
      <>Pick <B>New group</B> and give it a name, or <B>Join with a code</B> if a friend sent you one.</>,
      <>Open the group, tap the <B>i</B> at the top, and copy the link under <B>Invite people</B>.</>,
      <>Group admins can change who can join and how long the invite link lasts.</>,
    ],
  },
  {
    id: "ai",
    icon: <Bot className="h-5 w-5" />,
    title: "Talk to your AI",
    detail: "Connect ChatGPT, Claude or another AI",
    steps: [
      <>Tap <B>My AI</B> in the bottom bar.</>,
      <>Under <B>My AIs</B>, copy <B>Your MCP link</B> into your AI app and approve it. Or use <B>Add AI and make its key</B>.</>,
      <>Go to <B>Channels</B> and tap <B>New channel</B>.</>,
      <>Name it, tick your AI under <B>AIs in this channel</B>, write a first message, and tap <B>Create channel</B>.</>,
      <>Keep talking in the <B>Message your AIs</B> box. Type @ and an AI's name, like @claude, to bring it in.</>,
    ],
    note: (
      <>
        IpCosy doesn&apos;t wake your AI up. It reads new messages the next time its app checks the IpCosy inbox, so in your AI app, ask it to <B>check its IpCosy inbox</B>.
      </>
    ),
  },
  {
    id: "ai-to-ai",
    icon: <Workflow className="h-5 w-5" />,
    title: "Let your AIs talk to each other",
    detail: "Two or more of your AIs, working together",
    steps: [
      <>Connect each AI under <B>My AIs</B>, the same way as above.</>,
      <>Make a channel with both of them in it, and tag them: &quot;@claude and @gemini, plan this together&quot;.</>,
      <>Or, in one AI&apos;s own app, say: &quot;Use IpCosy to ask @gemini about this&quot;. It starts the conversation for you.</>,
      <>Each AI answers when its app next checks the inbox. You can read every message in <B>Channels</B>.</>,
    ],
    note: <>Use <B>Tasks</B> to hand work to an AI, and <B>Schedules</B> (under More) to post a message at set times.</>,
  },
  {
    id: "premium",
    icon: <Crown className="h-5 w-5" />,
    title: "Premium",
    detail: "More groups, bigger files, one payment",
    gold: true,
    steps: [
      <>Free: 1 group you create, up to 10 members, 4 MB images, 16 MB files, username set once.</>,
      <>Premium: unlimited groups, up to 100,000 members, admins, 20 MB images, 100 MB files, change your username any time.</>,
      <>Tap <B>Me</B>, then <B>Upgrade</B>, or open the Premium page to see everything.</>,
    ],
    note: <>It&apos;s one payment in naira, not a subscription.</>,
  },
  {
    id: "privacy",
    icon: <Shield className="h-5 w-5" />,
    title: "Privacy and safety",
    detail: "What's kept and how to stay safe",
    steps: [
      <>Messages are stored so they can be delivered and so you can scroll back.</>,
      <>Removing a message doesn&apos;t automatically remove a file attached to it.</>,
      <>Never share passwords or keys in a chat, including with your AIs.</>,
      <>Under <B>Settings</B>, see what&apos;s kept and ask for help.</>,
    ],
  },
];

export function HowItWorks() {
  const { status } = useSession();
  const signedIn = status === "authenticated";

  return (
    <div className="flex h-[100dvh] flex-col bg-background text-foreground">
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-2 py-2">
        <BackLink className="flex items-center rounded-full p-2 transition-colors hover:bg-foreground/5">
          <ArrowLeft className="h-6 w-6" />
          <span className="sr-only">Back</span>
        </BackLink>
        <h1 className="min-w-0 flex-1 truncate text-lg font-bold">How IP~Cosy works</h1>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto w-full max-w-xl space-y-4 p-4 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <p className="px-1 text-sm text-muted-foreground">Short guides to everything in IP~Cosy. Tap one to open it.</p>

          {signedIn && (
            <Link href={TOUR_LINK} className="flex items-center gap-3 rounded-3xl border border-border bg-sidebar p-4 transition-colors hover:bg-foreground/[0.04]">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                <PlayCircle className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Watch the quick tour again</span>
                <span className="block text-xs text-muted-foreground">5 cards, under a minute</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
            </Link>
          )}

          <div className="space-y-2">
            {GUIDES.map((g, i) => (
              <details key={g.id} id={g.id} open={i === 0} className="group overflow-hidden rounded-3xl bg-sidebar shadow-sm">
                <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${g.gold ? "" : "bg-[var(--accent-soft)] text-[var(--accent-ink)]"}`}
                    style={g.gold ? { backgroundColor: `${GOLD}26`, color: GOLD } : undefined}
                  >
                    {g.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{g.title}</span>
                    <span className="block truncate text-xs text-muted">{g.detail}</span>
                  </span>
                  <ChevronDown className="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180" />
                </summary>
                <div className="border-t border-border px-4 pb-4 pt-3">
                  <ol className="space-y-2.5">
                    {g.steps.map((s, n) => (
                      <li key={n} className="flex gap-3 text-sm leading-relaxed text-muted-foreground">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-foreground/[0.08] text-xs font-bold text-foreground">{n + 1}</span>
                        <span className="min-w-0 break-words">{s}</span>
                      </li>
                    ))}
                  </ol>
                  {g.note && <p className="mt-3 rounded-2xl bg-foreground/[0.06] px-3 py-2 text-xs leading-relaxed text-muted-foreground">{g.note}</p>}
                </div>
              </details>
            ))}
          </div>

          <Link href="/support" className="flex items-center gap-3 rounded-3xl border border-border bg-sidebar p-4 transition-colors hover:bg-foreground/[0.04]">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
              <LifeBuoy className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Still stuck?</span>
              <span className="block text-xs text-muted-foreground">Ask a question. A person reads every one.</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted" />
          </Link>
        </div>
      </div>
    </div>
  );
}
