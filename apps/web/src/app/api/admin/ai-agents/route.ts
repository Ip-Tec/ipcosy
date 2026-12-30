import { NextResponse } from "next/server";
import { z } from "zod";
import { aiMcpEnabled, currentAdmin, getStore } from "@/lib/ai-mcp/http.ts";
import { apiKeyExpiry, createAgentForOwner, mintAgentToken, OAuthError } from "@/lib/ai-mcp/oauth.ts";

// Admin-only management of the owner's AI agents. Session cookie + admin email required.

export const dynamic = "force-dynamic";

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), name: z.string().min(2).max(80), description: z.string().max(500).optional() }),
  z.object({ action: z.literal("mint_token"), agentId: z.string().min(1).max(64), label: z.string().max(80).optional(), expiresInDays: z.number().int().optional() }),
  z.object({ action: z.literal("disable"), agentId: z.string().min(1).max(64) }),
  z.object({ action: z.literal("enable"), agentId: z.string().min(1).max(64) }),
  z.object({ action: z.literal("revoke_tokens"), agentId: z.string().min(1).max(64) }),
]);

export async function GET() {
  if (!aiMcpEnabled()) return NextResponse.json({ enabled: false, agents: [] });
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const store = getStore();
  const now = new Date();
  const agents = await store.listAgents(admin.userId);
  const out = [];
  for (const a of agents) out.push({ ...a, activeConnections: await store.countActiveTokens(a.id, now) });
  return NextResponse.json({ enabled: true, agents: out }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return NextResponse.json({ error: "AI MCP is switched off (AI_MCP_ENABLED)." }, { status: 404 });
  if (req.headers.get("origin") !== new URL(req.url).origin) return NextResponse.json({ error: "Bad origin" }, { status: 403 });
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = action.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const store = getStore();
  const body = parsed.data;
  const audit = (act: string, agentId: string) =>
    store.logAudit({ ownerUserId: admin.userId, agentId: null, action: act, targetType: "agent", targetId: agentId, ok: true, detail: null });

  try {
    if (body.action === "create") {
      const agent = await createAgentForOwner(store, admin.userId, body.name, body.description ?? null);
      await audit("admin_create_agent", agent.id);
      return NextResponse.json({ agent });
    }
    const agent = await store.getAgent(body.agentId);
    if (!agent || agent.ownerUserId !== admin.userId) return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    const now = new Date();
    switch (body.action) {
      case "mint_token": {
        if (!agent.isActive) return NextResponse.json({ error: "Enable the agent first" }, { status: 400 });
        const token = await mintAgentToken(store, agent.id, body.label ?? null, apiKeyExpiry(body.expiresInDays, now));
        await audit("admin_mint_token", agent.id);
        // Shown once. Only its hash is stored.
        return NextResponse.json({ token }, { headers: { "Cache-Control": "no-store" } });
      }
      case "disable":
        await store.setAgentActive(agent.id, false);
        await store.revokeAgentTokens(agent.id, now);
        await audit("admin_disable_agent", agent.id);
        return NextResponse.json({ ok: true });
      case "enable":
        await store.setAgentActive(agent.id, true);
        await audit("admin_enable_agent", agent.id);
        return NextResponse.json({ ok: true });
      case "revoke_tokens": {
        const count = await store.revokeAgentTokens(agent.id, now);
        await audit("admin_revoke_tokens", agent.id);
        return NextResponse.json({ ok: true, revoked: count });
      }
    }
  } catch (err) {
    if (err instanceof OAuthError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("[ai-mcp] admin action failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
