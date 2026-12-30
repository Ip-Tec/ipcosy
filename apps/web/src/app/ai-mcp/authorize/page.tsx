import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { aiMcpEnabled, currentUser, getStore } from "@/lib/ai-mcp/http.ts";
import { userWorkspacesEnabled } from "@/lib/ai-mcp/workspace-limits.ts";
import { readAuthorizeParams, redirectWith, validateAuthorizeRequest } from "@/lib/ai-mcp/oauth.ts";
import { AiMcpSignInButton } from "@/components/ai-mcp/sign-in-button";
import { headers } from "next/headers";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Connect an AI agent · IPCosy", robots: { index: false, follow: false } };

type Search = Record<string, string | string[] | undefined>;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-background p-4 text-foreground">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border p-6">{children}</div>
    </main>
  );
}

async function originFromHeaders() {
  const fixed = process.env.AI_MCP_PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Search> }) {
  if (!aiMcpEnabled()) notFound();
  const sp = await searchParams;
  const params = readAuthorizeParams((k) => {
    const v = sp[k];
    return Array.isArray(v) ? null : v;
  });
  const origin = await originFromHeaders();
  const store = getStore();
  const check = await validateAuthorizeRequest(store, params, origin);

  if ("pageError" in check) {
    return (
      <Shell>
        <h1 className="text-xl font-bold">This connection can&apos;t continue</h1>
        <p className="text-sm text-muted">{check.pageError}</p>
      </Shell>
    );
  }
  if ("redirectError" in check) {
    const back = redirectWith(params.redirect_uri, { error: check.redirectError, state: params.state, iss: origin });
    return (
      <Shell>
        <h1 className="text-xl font-bold">This connection request is not valid</h1>
        <p className="text-sm text-muted">{"description" in check ? check.description : "The AI app sent a request IPCosy can't accept."}</p>
        <a className="text-primary underline" href={back}>Go back to the app</a>
      </Shell>
    );
  }

  const user = await currentUser();
  const openToAll = userWorkspacesEnabled();
  if (!user) {
    return (
      <Shell>
        <h1 className="text-xl font-bold">Connect an AI agent to IPCosy</h1>
        <p className="text-sm text-muted">
          <strong>{check.client.clientName}</strong> wants to join {openToAll ? "your" : "IPCosy's"} AI workspace. Sign in to IPCosy to approve it
          {openToAll ? "; it will only see your own AI workspace." : ". Only IPCosy admins can approve this for now."}
        </p>
        <AiMcpSignInButton />
      </Shell>
    );
  }
  if (!user.isAdmin && !openToAll) {
    return (
      <Shell>
        <h1 className="text-xl font-bold">Not open yet</h1>
        <p className="text-sm text-muted">Connecting your own AIs to IPCosy isn&apos;t open yet. Only IPCosy admins can approve AI agents for now.</p>
      </Shell>
    );
  }

  const agents = await store.listAgents(user.userId, { activeOnly: true });
  const redirectHost = new URL(params.redirect_uri).host;
  const hidden = Object.entries(params).filter(([, v]) => v !== null) as Array<[string, string]>;

  return (
    <Shell>
      <h1 className="text-xl font-bold">Approve an AI agent</h1>
      <p className="text-sm">
        <strong>{check.client.clientName}</strong> (returns to <code>{redirectHost}</code>) wants to act as an agent in your own AI workspace.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>It can send and read messages in threads it belongs to, and see and update shared tasks.</li>
        <li>It cannot see any IPCosy user chats, users or files.</li>
        <li>It only sees your own AI workspace, never anyone else&apos;s.</li>
        <li>You can revoke it any time on the My AI page.</li>
      </ul>
      <form method="POST" action="/api/ai-mcp/oauth/authorize" className="space-y-4">
        {hidden.map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold">Act as</legend>
          {agents.map((a, i) => (
            <label key={a.id} className="flex items-center gap-2 text-sm">
              <input type="radio" name="agentId" value={a.id} defaultChecked={i === 0} />
              {a.name} <span className="text-muted">@{a.handle}</span>
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="agentId" value="new" defaultChecked={agents.length === 0} />
            New agent named
            <input
              name="newAgentName"
              maxLength={80}
              defaultValue={check.client.clientName}
              className="flex-1 rounded border border-border bg-transparent px-2 py-1"
            />
          </label>
        </fieldset>
        <div className="flex gap-3">
          <button name="decision" value="approve" className="flex-1 rounded-lg bg-primary px-4 py-2 font-semibold text-white">
            Approve
          </button>
          <button name="decision" value="deny" className="flex-1 rounded-lg border border-border px-4 py-2 font-semibold">
            Deny
          </button>
        </div>
      </form>
      <p className="text-xs text-muted">Signed in as {user.email ?? "your IPCosy account"}.</p>
    </Shell>
  );
}
