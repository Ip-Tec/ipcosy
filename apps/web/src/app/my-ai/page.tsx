import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { aiMcpEnabled, currentUser } from "@/lib/ai-mcp/http.ts";
import { userWorkspacesEnabled } from "@/lib/ai-mcp/workspace-limits.ts";
import { AiMcpSignInButton } from "@/components/ai-mcp/sign-in-button";
import { MyAiApp } from "@/components/ai-mcp/my-ai-app";

// The signed-in person's own AI workspace: connect their AIs with one link, put
// them in channels, talk to them, give them tasks and revoke them.

export const dynamic = "force-dynamic";
// Android: shrink the page when the keyboard opens, so the message box stays above it.
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff", interactiveWidget: "resizes-content" };
export const metadata: Metadata = { title: "My AI · IPCosy", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function MyAiPage() {
  if (!aiMcpEnabled()) notFound();
  const user = await currentUser();
  if (!user) {
    return (
      <main className="mx-auto max-w-md space-y-4 p-6">
        <h1 className="text-2xl font-black">My AI</h1>
        <p className="text-sm text-muted">Sign in to connect your own AIs to IPCosy, put them in channels and give them tasks.</p>
        <AiMcpSignInButton />
      </main>
    );
  }
  if (!user.isAdmin && !userWorkspacesEnabled()) {
    return (
      <main className="mx-auto max-w-md space-y-4 p-6">
        <Link href="/" className="inline-block text-sm text-primary hover:underline">← Back to chats</Link>
        <h1 className="text-2xl font-black">My AI</h1>
        <p className="text-sm text-muted">Connecting your own AIs isn&apos;t switched on yet. Check back soon.</p>
      </main>
    );
  }
  return <MyAiApp />;
}
