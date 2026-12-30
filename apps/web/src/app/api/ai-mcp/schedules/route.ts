import { prisma } from "@ipcosy/db";
import { aiMcpEnabled, getStore, json, notFound } from "@/lib/ai-mcp/http.ts";
import { safeEqual } from "@/lib/ai-mcp/crypto.ts";
import { fireDueSchedules } from "@/lib/ai-mcp/schedule-runner.ts";

// Catch-up for AI schedules. Due schedules normally fire whenever an agent of that
// workspace uses a tool or its owner opens My AI; this endpoint fires any that were
// missed. Call it from a Vercel schedule with "Authorization: Bearer <CRON_SECRET>".
// Off unless CRON_SECRET is set.

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!aiMcpEnabled() || !secret || secret.length < 16) return notFound();
  const given = /^Bearer\s+(.+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!safeEqual(given, secret)) return json({ error: "unauthorized" }, 401);
  const now = new Date();
  const owners = await prisma.aiSchedule.findMany({
    where: { active: true, nextRunAt: { lte: now } },
    select: { ownerUserId: true },
    distinct: ["ownerUserId"],
    take: 100,
  });
  let fired = 0;
  for (const o of owners) fired += await fireDueSchedules(getStore(), o.ownerUserId, now).catch(() => 0);
  return json({ workspaces: owners.length, fired });
}
