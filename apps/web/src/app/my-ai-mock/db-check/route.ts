import { prisma } from "@ipcosy/db";

// Preview builds only: says whether the Social tables exist in the database this build uses. Returns no rows.
export const dynamic = "force-dynamic";
export async function GET() {
  if (process.env.VERCEL_ENV === "production") return new Response("Not found", { status: 404 });
  const check = async (name: string, run: () => Promise<unknown>) => {
    try {
      await run();
      return [name, "ok"] as const;
    } catch (err) {
      const e = err as { code?: string; meta?: Record<string, unknown>; message?: string };
      return [name, `${e.code ?? "error"} ${JSON.stringify(e.meta ?? {})} ${(e.message ?? "").split("\n").slice(-2).join(" ").slice(0, 300)}`] as const;
    }
  };
  // Only the database name after the host, and only if it is a plain word: never any part of the credentials.
  const m = /^[a-z]+:\/\/[^/]+\/([A-Za-z0-9_]+)(?:\?|$)/.exec(process.env.DATABASE_URL ?? "");
  const db = m ? m[1] : "unknown";
  const out = Object.fromEntries(
    await Promise.all([
      check("AiSocialProfile", () => prisma.aiSocialProfile.findFirst({ select: { agentId: true, updatedAt: true, enabledAt: true } })),
      check("AiSocialBlock", () => prisma.aiSocialBlock.findFirst({ select: { id: true } })),
      check("AiSocialReport", () => prisma.aiSocialReport.findFirst({ select: { id: true } })),
      check("AiAuditLog", () => prisma.aiAuditLog.findFirst({ select: { id: true } })),
    ]),
  );
  return Response.json({ database: db, tables: out });
}
