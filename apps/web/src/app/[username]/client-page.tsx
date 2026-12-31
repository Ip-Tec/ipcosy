"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useSession, signIn } from "next-auth/react";
import { Check, Dices, EyeOff, Flame, Heart, MessageSquare, RotateCcw, Send, Smile, TrendingUp, X } from "lucide-react";
import FingerprintJS from "@fingerprintjs/fingerprintjs";
import { ensureGuestSession } from "@/lib/guest-client";
import { AttachmentPreview } from "@/components/chat/attachment-preview";
import { AttachmentPicker } from "@/components/chat/attachment-picker";
import { CitySharing } from "@/components/chat/city-sharing";
import { colorFor, initials } from "@/components/chat/sidebar";
import type { SharedCity } from "@/lib/shared-city";

interface UserInfo {
  id: string;
  name: string | null;
  username: string | null;
  image: string | null;
  isPremium: boolean;
}

interface SuggestionCategory {
  id: string;
  label: string;
  icon: React.ReactNode;
  suggestions: string[];
}

const MAX_LENGTH = 10000;

const CATEGORIES: SuggestionCategory[] = [
  {
    id: "romantic",
    label: "Romantic",
    icon: <Heart className="w-4 h-4 text-red-500 fill-red-500" />,
    suggestions: [
      "You're always on my mind.",
      "I've been thinking about you all day.",
      "I've had a crush on you for a while...",
      "Every time I see you, my day gets better.",
      "You have the most beautiful smile I've ever seen.",
      "If I could take you anywhere, where would you want to go?",
      "Being with you feels like home.",
      "Every moment spent with you is my favorite.",
      "I don't need a perfect day, just one with you in it.",
      "You make my heart race in the best way.",
      "I never believed in soulmates until I met you.",
      "The thought of you makes everything else fade away.",
      "You're the reason I look forward to tomorrow.",
      "I'd choose you, over and over, in every lifetime.",
      "You're not just in my heart — you are my heart.",
      "Every love song suddenly makes sense when I think of you.",
    ],
  },
  {
    id: "flirty",
    label: "Flirty",
    icon: <Smile className="w-4 h-4 text-orange-500" />,
    suggestions: [
      "I like the way you look at me.",
      "Is it hot in here or is it just you?",
      "I wasn't looking for anyone… but then I found you.",
      "I wasn't looking for anyone… but then I found you.",
      "Every time you smile, I forget what I was about to say.",
      "You must be trouble… because I can't stop thinking about you.",
      "Do you believe in love at first sight, or should I walk by again?",
      "I was going to say something sweet, but you're already sweet enough.",
      "You make ordinary moments feel like something out of a romantic movie.",
      "You make ordinary moments feel like something out of a romantic movie.",
      "If I had a star for every time you crossed my mind, I'd own the galaxy.",
      "Are you a magician? Because whenever I look at you, everyone else disappears.",
    ],
  },
  {
    id: "friendly",
    label: "Friendly",
    icon: <MessageSquare className="w-4 h-4 text-blue-500" />,
    suggestions: [
      "Let's hang out soon!",
      "Can't wait to catch up again soon!",
      "Hope you're having an amazing day!",
      "I really appreciate our friendship.",
      "You always know how to make me smile.",
      "You've got such a positive vibe, it's contagious.",
      "Hey! Just wanted to say you're a really cool person.",
      "I'm really glad we're friends — you mean a lot to me.",
      "You're one of those people who just makes life better.",
      "Always great talking with you — you make things feel easy.",
    ],
  },
  {
    id: "happy",
    label: "Happy",
    icon: <Smile className="w-4 h-4 text-yellow-500" />,
    suggestions: [
      "Keep being awesome!",
      "Sending you good vibes!",
      "Smile, it's a beautiful day!",
      "Your energy is so contagious!",
      "You make everyone around you so happy.",
      "Stay bright, the world needs your light!",
      "Happiness follows you everywhere you go.",
      "You make ordinary moments feel extraordinary.",
      "Keep shining — you inspire everyone around you.",
      "Your positivity is like sunshine on a cloudy day.",
    ],
  },
  {
    id: "naughty",
    label: "Naughty",
    icon: <Flame className="w-4 h-4 text-purple-500" />,
    suggestions: [
      "What's your biggest secret?",
      "I like the way you look at me.",
      "Tell me something you've never told anyone else.",
      "Every time I think of you, it's in a way that makes me blush…",
      "I've been thinking about you in a way I probably shouldn't...",
      "You've been on my mind lately… and not in the most innocent way.",
      "You keep crossing my mind in ways that feel a little too tempting…",
      "I probably shouldn't admit how much I've been daydreaming about you…",
      "I shouldn't say this, but you've been distracting me more than you know…",
    ],
  },
  {
    id: "encouraging",
    label: "Encouraging",
    icon: <TrendingUp className="w-4 h-4 text-green-500" />,
    suggestions: [
      "You've got this!",
      "You're doing amazing, keep pushing!",
      "Don't give up, the best is yet to come.",
      "I believe in you and everything you're working towards.",
      "Whatever comes your way, I know you'll rise above it — you always do.",
      "The way you handle things inspires me; don't forget how capable you truly are.",
      "The way you handle things inspires me; don't forget how capable you truly are.",
      "You've been making progress, even if it doesn't always feel like it — keep going.",
      "Even on tough days, remember: you're stronger than the challenges in front of you.",
      "I believe in you more than you realize — you've got everything it takes to succeed.",
    ],
  },
  {
    id: "pickup",
    label: "Pickup Lines",
    icon: <TrendingUp className="w-4 h-4 text-green-500" />,
    suggestions: [
      "Are you French? Because Eiffel for you.",
      "You're proof that dreams really do come true.",
      "If you were a vegetable, you'd be a cute-cumber.",
      "You're the reason I believe in love at first sight.",
      "I must be a snowflake, because I've fallen for you.",
      "If kisses were snowflakes, I'd send you a blizzard.",
      "Every love song suddenly makes sense when I think of you.",
      "If I could rearrange the alphabet, I'd put U and I together.",
      "Do you have a map? Because I keep getting lost in your eyes.",
      "I don't need the stars tonight — you're already shining brighter.",
      "Your smile must be a black hole, because it pulls me in every time.",
      "I wasn't planning on falling in love tonight… but then you walked in.",
      "Is your name Google? Because you have everything I've been searching for.",
      "Are you a magician? Because whenever I look at you, everyone else disappears.",
    ],
  },
];


// Some lines appear twice in the lists above; show each once.
for (const c of CATEGORIES) c.suggestions = Array.from(new Set(c.suggestions));
const ALL_SUGGESTIONS = CATEGORIES.flatMap((c) => c.suggestions);

export default function ClientPage({ initialUserInfo, username }: { initialUserInfo: UserInfo; username: string }) {
  const { status } = useSession();
  const userInfo = initialUserInfo;
  const [message, setMessage] = useState("");
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [sharedCity, setSharedCity] = useState<SharedCity | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [visitorId, setVisitorId] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [showExtras, setShowExtras] = useState(false);

  const handle = userInfo.username || username;
  const shownName = userInfo.name || `@${handle}`;

  useEffect(() => {
    (async () => {
      try {
        const fp = await FingerprintJS.load();
        const result = await fp.get();
        // The old fingerprint cookie is only used once, to move an existing guest
        // over to a server-issued guest id.
        document.cookie = `ipcosy-fingerprint=${result.visitorId}; path=/; max-age=31536000`;
        await ensureGuestSession();
        setVisitorId(result.visitorId);
      } catch (e) {
        console.error("Fingerprint error:", e);
      }
    })();
  }, []);

  useEffect(() => {
    // Count the visit once
    if (initialUserInfo?.id) {
      fetch("/api/u/visit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: initialUserInfo.id }),
      }).catch(console.error);
    }
  }, [initialUserInfo]);

  const canSend = (!!message.trim() || !!fileUrl) && !isSending && !isUploading && !isLocating;

  const handleSend = async () => {
    if (!canSend) return;
    if (status !== "authenticated" && !visitorId && !document.cookie.includes("ipcosy-fingerprint")) {
      toast.error("Your browser is still getting ready. Refresh the page and make sure cookies are on.");
      return;
    }
    setIsSending(true);
    try {
      const res = await fetch("/api/u/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: userInfo.id, content: message, fileUrl, isAnonymous: true, sharedCity }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setMessage("");
        setFileUrl(null);
        setSharedCity(null);
        setCategory(null);
        setSent(true);
        window.scrollTo({ top: 0 });
      } else {
        toast.error(data.details ? `${data.error}: ${data.details}` : data.error || "Couldn't send your message. Try again.");
      }
    } catch (e) {
      console.error(e);
      toast.error("Couldn't reach IP~Cosy. Check your connection and try again.");
    } finally {
      setIsSending(false);
    }
  };

  const roll = () => setMessage(ALL_SUGGESTIONS[Math.floor(Math.random() * ALL_SUGGESTIONS.length)]);
  const active = CATEGORIES.find((c) => c.id === category);

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      {/* Top bar */}
      <div className="mx-auto flex w-full max-w-lg items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-bold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" className="h-7 w-7 object-contain" />
          IP~Cosy
        </Link>
        {status !== "authenticated" && (
          <Link href="/" className="rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)]">
            Get your own link
          </Link>
        )}
      </div>

      <div className="mx-auto w-full max-w-lg space-y-3 px-3 pb-[calc(24px+env(safe-area-inset-bottom))]">
        {/* Who you're writing to */}
        <section className="flex items-center gap-3 rounded-3xl bg-sidebar p-4 shadow-sm">
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full text-lg font-bold text-white"
            style={{ backgroundColor: colorFor(handle) }}
          >
            {userInfo.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={userInfo.image} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              initials(userInfo.name || handle)
            )}
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold">Message {shownName}</h1>
            <p className="flex items-center gap-1 text-xs text-muted">
              <EyeOff className="h-3.5 w-3.5" /> They won&apos;t see your name
            </p>
          </div>
        </section>

        {sent ? (
          /* Sent */
          <section className="rounded-3xl bg-sidebar p-6 text-center shadow-sm">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-green-500/15 text-green-500">
              <Check className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-bold">Message sent</h2>
            <p className="mt-1 text-sm text-muted">{shownName} got your message without your name on it.</p>
            <div className="mt-5 space-y-2">
              {status !== "authenticated" && (
                <>
                  <button
                    type="button"
                    onClick={() => signIn("google")}
                    className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-2xl bg-foreground py-3 text-sm font-bold text-background"
                  >
                    <span className="rounded-full bg-white p-0.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="https://www.google.com/favicon.ico" alt="" className="h-4 w-4" />
                    </span>
                    Sign in to see if they reply
                  </button>
                  <p className="text-xs text-muted">You stay anonymous to them. Signing in also gets you your own link.</p>
                </>
              )}
              <button
                type="button"
                onClick={() => setSent(false)}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl py-3 text-sm font-semibold text-[var(--accent-ink)] hover:bg-foreground/5"
              >
                <RotateCcw className="h-4 w-4" /> Send another
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* Composer */}
            <section className="rounded-3xl bg-sidebar p-3 shadow-sm">
              <div className="relative">
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value.slice(0, MAX_LENGTH))}
                  placeholder="Write your message…"
                  aria-label={`Message to ${shownName}`}
                  rows={5}
                  className="min-h-[140px] w-full resize-none rounded-2xl border border-border bg-background p-4 pr-12 text-[15px] placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
                />
                <button
                  type="button"
                  onClick={roll}
                  title="Random message"
                  aria-label="Fill in a random message"
                  className="absolute right-2 top-2 cursor-pointer rounded-xl p-2 text-[var(--accent-ink)] hover:bg-foreground/5"
                >
                  <Dices className="h-5 w-5" />
                </button>
                {message.length > MAX_LENGTH - 500 && (
                  <span className="absolute bottom-3 right-4 text-[11px] text-muted">
                    {message.length.toLocaleString()} / {MAX_LENGTH.toLocaleString()}
                  </span>
                )}
              </div>

              {/* Ideas */}
              <p className="mb-1.5 mt-3 px-1 text-xs font-semibold text-muted">Need an idea?</p>
              <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 pb-1">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(category === c.id ? null : c.id)}
                    aria-pressed={category === c.id}
                    className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      category === c.id ? "border-transparent bg-primary text-white" : "border-border hover:bg-foreground/5"
                    }`}
                  >
                    {c.icon}
                    {c.label}
                  </button>
                ))}
              </div>
              {active && (
                <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
                  {active.suggestions.map((line) => (
                    <button
                      key={line}
                      type="button"
                      onClick={() => setMessage(line)}
                      className="w-full cursor-pointer rounded-xl px-3 py-2 text-left text-sm hover:bg-foreground/5"
                    >
                      {line}
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* File and city */}
            <section className="rounded-3xl bg-sidebar p-3 shadow-sm">
              {fileUrl ? (
                <div className="relative">
                  <AttachmentPreview url={fileUrl} />
                  <button
                    type="button"
                    aria-label="Remove attachment"
                    onClick={() => setFileUrl(null)}
                    className="absolute right-2 top-2 rounded-full border border-border bg-sidebar p-1 shadow"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <AttachmentPicker onUploaded={setFileUrl} onBusyChange={setIsUploading} disabled={!!fileUrl} />
              )}
              <button
                type="button"
                onClick={() => setShowExtras(!showExtras)}
                aria-expanded={showExtras}
                className="mt-2 w-full px-1 text-left text-xs font-medium text-muted underline-offset-2 hover:underline"
              >
                {showExtras ? "Hide city sharing" : sharedCity ? `City sharing on: ${sharedCity.city}` : "Share your city (optional)"}
              </button>
              {showExtras && (
                <div className="pt-1">
                  <CitySharing value={sharedCity} onChange={setSharedCity} onBusyChange={setIsLocating} disabled={isSending} />
                </div>
              )}
              <p className="mt-2 px-1 text-xs text-muted">Files can carry names or other details. Check them before you send.</p>
            </section>

            {/* Send */}
            <div className="sticky bottom-0 -mx-3 bg-gradient-to-t from-background via-background to-transparent px-3 pb-[calc(8px+env(safe-area-inset-bottom))] pt-3">
              <button
                type="button"
                onClick={handleSend}
                disabled={!canSend}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-primary py-4 text-sm font-bold text-white shadow-lg transition-opacity hover:opacity-90 active:scale-[0.99] disabled:cursor-default disabled:opacity-50"
              >
                {isSending ? (
                  <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                ) : (
                  <>
                    <Send className="h-5 w-5" /> Send without my name
                  </>
                )}
              </button>
            </div>
          </>
        )}

        <p className="pt-2 text-center text-[11px] text-muted">
          Powered by IP~Tec · Messages aren&apos;t end-to-end encrypted
        </p>
      </div>
    </div>
  );
}
