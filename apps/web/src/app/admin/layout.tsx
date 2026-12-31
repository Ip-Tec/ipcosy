"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Bot, Flag, KeyRound, LayoutDashboard, LifeBuoy, LogOut, Settings, ShieldAlert, Users } from "lucide-react";
import { SUPER_ADMIN_EMAILS } from "@/lib/constants";
import { Skeleton } from "@/components/ui/skeleton";

const NAV = [
  { name: "Overview", href: "/admin", icon: LayoutDashboard },
  { name: "Users", href: "/admin/users", icon: Users },
  { name: "Support", href: "/admin/support-tickets", icon: LifeBuoy },
  { name: "Reports", href: "/admin/reports", icon: Flag },
  { name: "AI reports", href: "/admin/ai-reports", icon: Bot },
  { name: "Invites", href: "/admin/invites", icon: KeyRound },
  { name: "Settings", href: "/admin/settings", icon: Settings },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const email = (session?.user as { email?: string } | undefined)?.email;
  const isAdmin = !!email && SUPER_ADMIN_EMAILS.includes(email);

  if (status === "loading") {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background">
        <Skeleton className="h-10 w-40 rounded-xl" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15 text-red-500">
          <ShieldAlert className="h-7 w-7" />
        </span>
        <h1 className="text-xl font-bold">This page is for the IP~Cosy owner</h1>
        <p className="max-w-xs text-sm text-muted-foreground">Your account doesn't have access to the admin panel.</p>
        <Link href="/" className="mt-2 rounded-2xl bg-primary px-5 py-3 text-sm font-bold text-white">
          Back to chats
        </Link>
      </div>
    );
  }

  const active = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(href + "/"));

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      {/* Big screens: sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-border bg-sidebar lg:flex">
        <div className="px-5 py-5">
          <p className="text-lg font-bold">IP~Cosy admin</p>
          <p className="text-xs text-muted-foreground">Only you can see this</p>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3">
          {NAV.map(({ name, href, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${
                active(href) ? "bg-[var(--accent-soft)] text-[var(--accent-ink)]" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
              }`}
            >
              <Icon className="h-5 w-5" />
              {name}
            </Link>
          ))}
        </nav>
        <Link href="/" className="m-3 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground">
          <LogOut className="h-5 w-5" /> Back to chats
        </Link>
      </aside>

      {/* Phones and tablets: top bar with sections that scroll sideways */}
      <header className="sticky top-0 z-40 border-b border-border bg-sidebar lg:hidden">
        <div className="flex items-center gap-2 px-4 pb-1 pt-3">
          <p className="flex-1 text-lg font-bold">IP~Cosy admin</p>
          <Link href="/" className="flex items-center gap-1 rounded-full px-2 py-1 text-sm font-semibold text-muted-foreground">
            <LogOut className="h-4 w-4" /> Exit
          </Link>
        </div>
        <nav className="overflow-x-auto px-2 pb-2 [scrollbar-width:none]" aria-label="Admin sections">
          <div className="flex w-max gap-1">
            {NAV.map(({ name, href, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={active(href) ? "page" : undefined}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold transition-colors ${
                  active(href) ? "bg-[var(--accent-soft)] text-[var(--accent-ink)]" : "text-muted-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
                {name}
              </Link>
            ))}
          </div>
        </nav>
      </header>

      <main className="min-w-0 lg:pl-64">
        <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-5 pb-[calc(24px+env(safe-area-inset-bottom))] md:px-6 lg:py-8">{children}</div>
      </main>
    </div>
  );
}
