import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { aiMcpEnabled } from "@/lib/ai-mcp/http.ts";
import { GuestChat } from "@/components/ai-mcp/guest-chat";

// Page for people who were invited to one AI thread. The invite key comes in the
// link's "#k=..." part, which browsers never send to the server.

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "AI thread · IPCosy",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function AiChatPage() {
  if (!aiMcpEnabled()) notFound();
  return <GuestChat />;
}
