import Link from "next/link";

// This route is next-auth's error page (see pages.error in lib/auth.ts), so it shows
// whenever a sign-in fails, not only for invite links. Explain the sign-in problem plainly.
const MESSAGES: Record<string, { title: string; body: string }> = {
  AccessDenied: {
    title: "This account can't sign in",
    body: "IP~Cosy didn't let this Google account in. If you think that's a mistake, contact support from another account or ask the person who invited you.",
  },
  Configuration: {
    title: "Sign-in isn't working right now",
    body: "Something went wrong on our side. Wait a minute and try again.",
  },
  Verification: {
    title: "That sign-in link has expired",
    body: "Start signing in again to get a fresh one.",
  },
};

const DEFAULT_MESSAGE = {
  title: "Sign-in didn't finish",
  body: "Google sign-in was cancelled or interrupted. Try again, and keep the window open until it's done.",
};

export default async function InviteExpiredPage(props: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await props.searchParams;
  const message = (error && MESSAGES[error]) || DEFAULT_MESSAGE;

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
        <div className="rounded-3xl border border-border bg-background p-6 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-ink)]">
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="10" />
              <path d="M12 8v4M12 16h.01" />
            </svg>
          </div>
          <h1 className="mt-4 text-xl font-bold">{message.title}</h1>
          <p className="mx-auto mt-2 max-w-xs text-sm text-muted-foreground">{message.body}</p>
          {error && (
            <p className="mt-4 text-[11px] text-muted [overflow-wrap:anywhere]">Error code: {error}</p>
          )}
        </div>

        <Link
          href="/"
          className="flex w-full items-center justify-center rounded-2xl bg-primary py-4 text-sm font-bold text-white transition-opacity hover:opacity-90"
        >
          Try again
        </Link>
        <Link
          href="/support"
          className="flex w-full items-center justify-center rounded-2xl bg-foreground/[0.06] py-3 text-sm font-semibold text-[var(--accent-ink)]"
        >
          Get help
        </Link>
      </main>

      <p className="pb-4 text-center text-[11px] text-muted">Powered by IP~Tec</p>
    </div>
  );
}
