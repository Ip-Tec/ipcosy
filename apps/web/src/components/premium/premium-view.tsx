"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import { ArrowLeft, Check, Crown, FileUp, Image as ImageIcon, Loader2, MapPin, PenLine, ShieldCheck, Users, UsersRound } from "lucide-react";
import { BackLink } from "@/components/back-link";
import UpgradeButton from "@/components/upgrade-button";

// Premium amber, readable on both themes.
const GOLD = "#d4a017";

// Every line here matches a limit the server enforces (groups, uploads, username, roles, message details).
const FEATURES: { icon: React.ReactNode; label: string; free: string; premium: string }[] = [
  { icon: <Users className="h-4 w-4" />, label: "Groups you can create", free: "1", premium: "Unlimited" },
  { icon: <UsersRound className="h-4 w-4" />, label: "Members in your groups", free: "Up to 10", premium: "Up to 100,000" },
  { icon: <ShieldCheck className="h-4 w-4" />, label: "Make admins in your groups", free: "No", premium: "Yes" },
  { icon: <ImageIcon className="h-4 w-4" />, label: "Image size", free: "4 MB", premium: "20 MB" },
  { icon: <FileUp className="h-4 w-4" />, label: "Other file size", free: "16 MB", premium: "100 MB" },
  { icon: <PenLine className="h-4 w-4" />, label: "Change your username", free: "Set once", premium: "Any time" },
  { icon: <MapPin className="h-4 w-4" />, label: "See the device and rough city a group message came from", free: "No", premium: "Yes" },
];

type Payment = "idle" | "checking" | "paid" | "pending";

export function PremiumView() {
  const { data: session, status } = useSession();
  const params = useSearchParams();
  const [price, setPrice] = useState<number | null>(null);
  const [user, setUser] = useState<any>(null);
  const [payment, setPayment] = useState<Payment>("idle");

  useEffect(() => {
    fetch("/api/admin/config")
      .then((r) => r.json())
      .then((d) => typeof d?.premiumPrice === "number" && setPrice(d.premiumPrice))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (status !== "authenticated") return;
    fetch("/api/user/status")
      .then((r) => r.json())
      .then((d) => d && !d.error && setUser(d))
      .catch(() => {});
  }, [status]);

  // Back from the payment page: confirm the payment, then wait briefly for Premium to show.
  useEffect(() => {
    const reference = params.get("reference") || params.get("transRef");
    if (!reference || status !== "authenticated") return;
    let stopped = false;
    setPayment("checking");
    (async () => {
      try {
        const r = await fetch(`/api/payment/verify?reference=${encodeURIComponent(reference)}`);
        const d = await r.json().catch(() => ({}));
        if (d?.paid) {
          if (!stopped) {
            setPayment("paid");
            setUser((u: any) => ({ ...(u || {}), isPremium: true }));
          }
          return;
        }
      } catch {
        /* fall through to polling */
      }
      for (let i = 0; i < 5 && !stopped; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        const d = await fetch("/api/user/status").then((r) => r.json()).catch(() => null);
        if (d?.isPremium) {
          if (!stopped) {
            setUser(d);
            setPayment("paid");
          }
          return;
        }
      }
      if (!stopped) setPayment("pending");
    })();
    return () => {
      stopped = true;
    };
  }, [params, status]);

  const isPremium = !!(user?.isPremium ?? (session?.user as any)?.isPremium);
  const priceText = price === null ? "" : `₦${price.toLocaleString()}`;

  return (
    <div className="flex h-[100dvh] flex-col bg-background text-foreground">
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-2 py-2">
        <BackLink className="flex items-center rounded-full p-2 transition-colors hover:bg-foreground/5">
          <ArrowLeft className="h-6 w-6" />
          <span className="sr-only">Back</span>
        </BackLink>
        <h1 className="flex-1 text-lg font-bold">Premium</h1>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto w-full max-w-xl space-y-4 p-4 pb-[calc(24px+env(safe-area-inset-bottom))]">
          {/* Hero */}
          <section className="rounded-3xl p-5 text-center" style={{ backgroundColor: `${GOLD}14`, border: `1px solid ${GOLD}40` }}>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: `${GOLD}26`, color: GOLD }}>
              <Crown className="h-7 w-7" />
            </div>
            <h2 className="mt-3 text-2xl font-bold">IP~Cosy Premium</h2>
            {isPremium ? (
              <p className="mt-1 text-sm text-muted-foreground">You have Premium. Thanks for supporting IP~Cosy.</p>
            ) : (
              <>
                <p className="mt-2 text-4xl font-bold tracking-tight">{priceText || <span className="inline-block h-9 w-24 animate-pulse rounded-lg bg-foreground/10 align-middle" />}</p>
                <p className="mt-1 text-sm text-muted-foreground">One payment, not a subscription.</p>
              </>
            )}
          </section>

          {/* Payment result */}
          {payment === "checking" && (
            <div role="status" className="flex items-center gap-3 rounded-2xl border border-border bg-sidebar p-4 text-sm">
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[var(--accent-ink)]" />
              Checking your payment…
            </div>
          )}
          {payment === "paid" && (
            <div role="status" className="flex items-center gap-3 rounded-2xl border border-green-500/30 bg-green-500/10 p-4 text-sm">
              <Check className="h-5 w-5 shrink-0 text-green-500" />
              Payment received. Premium is on for your account.
            </div>
          )}
          {payment === "pending" && !isPremium && (
            <div role="status" className="rounded-2xl border border-border bg-sidebar p-4 text-sm">
              <p className="font-semibold">We couldn't confirm your payment yet</p>
              <p className="mt-1 text-muted-foreground">
                If money left your account, Premium usually turns on within a few minutes. Refresh this page later, or{" "}
                <Link href="/support" className="font-semibold text-[var(--accent-ink)]">contact support</Link> with the time you paid.
              </p>
            </div>
          )}

          {/* Free vs Premium */}
          <section className="overflow-hidden rounded-3xl border border-border bg-sidebar">
            <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 border-b border-border px-4 py-2 text-xs font-semibold text-muted-foreground">
              <span>What you get</span>
              <span className="w-16 text-center">Free</span>
              <span className="w-20 text-center" style={{ color: GOLD }}>Premium</span>
            </div>
            <ul>
              {FEATURES.map((f) => (
                <li key={f.label} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 border-b border-border px-4 py-3 text-sm last:border-b-0">
                  <span className="flex min-w-0 items-start gap-2">
                    <span className="mt-0.5 shrink-0 text-muted-foreground">{f.icon}</span>
                    <span className="min-w-0">{f.label}</span>
                  </span>
                  <span className="w-16 text-center text-xs text-muted-foreground">{f.free}</span>
                  <span className="w-20 text-center text-xs font-semibold">{f.premium}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Action */}
          {!isPremium && (
            <div className="space-y-2">
              {status === "unauthenticated" ? (
                <button
                  type="button"
                  onClick={() => signIn("google", { callbackUrl: "/premium" })}
                  className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-2xl bg-foreground py-4 text-sm font-bold text-background"
                >
                  <span className="rounded-full bg-white p-0.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="https://www.google.com/favicon.ico" alt="" className="h-4 w-4" />
                  </span>
                  Sign in with Google to upgrade
                </button>
              ) : (
                <UpgradeButton
                  user={user || session?.user}
                  premiumPrice={price ?? 0}
                  callbackPath="/premium"
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl py-4 text-sm font-bold text-black shadow-md transition-opacity hover:opacity-90 active:scale-[0.99] disabled:opacity-60"
                  style={{ backgroundColor: GOLD }}
                  disabled={status !== "authenticated" || price === null || payment === "checking"}
                >
                  <Crown className="h-4 w-4" /> Get Premium{priceText ? ` for ${priceText}` : ""}
                </UpgradeButton>
              )}
              <p className="text-center text-xs text-muted">You'll finish paying on Credo, IP~Cosy's payment partner, then come back here.</p>
            </div>
          )}

          {isPremium && (
            <Link href="/" className="flex w-full items-center justify-center rounded-2xl bg-primary py-4 text-sm font-bold text-white">
              Back to chats
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
