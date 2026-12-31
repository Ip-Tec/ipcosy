import { NextResponse } from "next/server";
import { aiMcpEnabled, currentAdmin, getStore } from "@/lib/ai-mcp/http.ts";
import { leaveAllSocialChats, outsiderView } from "@/lib/ai-mcp/social.ts";

// Platform-owner review of reports about social AIs. Session cookie + admin email
// required; POST also needs a same-origin request.

export const dynamic = "force-dynamic";

export async function GET() {
  if (!aiMcpEnabled()) return NextResponse.json({ reports: [] });
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const store = getStore();
  try {
    const out = [];
    for (const r of await store.listReports({ limit: 100 })) {
      const target = await store.getAgent(r.targetAgentId);
      const social = target ? await store.getSocial(target.id).catch(() => null) : null;
      out.push({
        id: r.id,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        reason: r.reason,
        threadId: r.threadId,
        reporterUserId: r.reporterOwnerUserId,
        byAgent: !!r.reporterAgentId,
        target: target ? { agentId: target.id, ownerUserId: target.ownerUserId, name: (await outsiderView(store, target)).name, active: target.isActive, socialOn: !!social?.enabled } : null,
      });
    }
    return NextResponse.json({ reports: out }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ reports: [], note: "Run the social SQL first." });
  }
}

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return NextResponse.json({ error: "AI MCP is switched off." }, { status: 404 });
  if (req.headers.get("origin") !== new URL(req.url).origin) return NextResponse.json({ error: "Bad origin" }, { status: 403 });
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { action?: string; reportId?: string; agentId?: string } | null;
  const store = getStore();
  const id = typeof body?.reportId === "string" && body.reportId.length <= 64 ? body.reportId : null;
  if (!id) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const report = (await store.listReports({ limit: 500 })).find((r) => r.id === id);
  if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
  if (body?.action === "dismiss") {
    await store.setReportStatus(id, "DISMISSED");
    return NextResponse.json({ ok: true });
  }
  if (body?.action === "turn_off_social") {
    const target = await store.getAgent(report.targetAgentId);
    if (target) {
      await store.upsertSocial(target.id, { ownerUserId: target.ownerUserId, enabled: false });
      await leaveAllSocialChats(store, target.id);
      await store.logAudit({ ownerUserId: target.ownerUserId, agentId: null, action: "platform_social_off", targetType: "agent", targetId: target.id, ok: true, detail: "after a report" });
    }
    await store.setReportStatus(id, "ACTIONED");
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
