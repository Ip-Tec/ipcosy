import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";
import { SUPER_ADMIN_EMAILS } from "@/lib/constants";

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const user = session?.user as any;

    if (
      !session ||
      !user ||
      !user.email ||
      !SUPER_ADMIN_EMAILS.includes(user.email)
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Base Stats (Fast)
    const [
      totalUsers,
      guestUsers,
      premiumUsers,
      totalChats,
      groupChats,
      totalMessages,
      last24hMessages,
    ] = await Promise.all([
      prisma.user.count({ where: { email: { not: null } } }),
      prisma.user.count({ where: { email: null, fingerprint: { not: null } } }),
      prisma.user.count({ where: { isPremium: true } }),
      prisma.chat.count(),
      prisma.chat.count({ where: { isGroup: true } }),
      prisma.message.count(),
      prisma.message.count({
        where: {
          createdAt: {
            gt: new Date(Date.now() - 24 * 60 * 60 * 1000),
          },
        },
      }),
    ]);

    // Extended Analytics (Optional via ?analytics=true)
    const { searchParams } = new URL(req.url);
    let extendedStats = {};

    if (searchParams.get("analytics") === "true") {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      // Seven whole days in UTC, ending today.
      const todayUtc = new Date();
      todayUtc.setUTCHours(0, 0, 0, 0);
      const weekStart = new Date(todayUtc.getTime() - 6 * 24 * 60 * 60 * 1000);

      const [
        activeUsers24h,
        newGuests24h,
        newUsers24h,
        newUsers7d,
        activeGroups,
        messagesByType,
      ] = await Promise.all([
        prisma.user.count({
          where: { lastLogin: { gt: oneDayAgo } },
        }),
        prisma.user.count({
          where: {
            email: null,
            fingerprint: { not: null },
            createdAt: { gt: oneDayAgo },
          },
        }),
        prisma.user.count({
          where: {
            email: { not: null },
            createdAt: { gt: oneDayAgo },
          },
        }),
        prisma.user.findMany({
          where: { email: { not: null }, createdAt: { gte: weekStart } },
          select: { createdAt: true },
          take: 100000,
        }),
        prisma.chat.count({
          where: {
            isGroup: true,
            updatedAt: { gt: oneDayAgo }, // Groups active in last 24h
          },
        }),
        prisma.message.groupBy({
          by: ["isAnonymous"],
          _count: { id: true },
        }),
      ]);

      extendedStats = {
        activeUsers24h,
        newUsers24h,
        newGuests24h,
        activeGroups24h: activeGroups,
        anonymousMessages:
          ((messagesByType as any[]) || []).find((g) => g.isAnonymous)?._count
            .id || 0,
        publicMessages:
          ((messagesByType as any[]) || []).find((g) => !g.isAnonymous)?._count
            .id || 0,

        // Real sign-ups per day (accounts with an email), last 7 days in UTC.
        growthChart: Array.from({ length: 7 }, (_, i) => {
          const start = new Date(weekStart.getTime() + i * 24 * 60 * 60 * 1000);
          const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
          return {
            day: start.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
            users: (newUsers7d as { createdAt: Date }[]).filter((u) => u.createdAt >= start && u.createdAt < end).length,
          };
        }),
      };
    }

    return NextResponse.json({
      totalUsers,
      guestUsers,
      premiumUsers,
      totalChats,
      groupChats,
      totalMessages,
      last24hMessages,
      ...extendedStats,
    });
  } catch (error) {
    console.error("Admin stats error:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
