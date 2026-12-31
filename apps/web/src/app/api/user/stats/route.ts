import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";
import { NextResponse } from "next/server";

// Counts for the signed-in user's own Me page. Read-only, own data only.
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id as string | undefined;
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const [messagesSent, groups, invited, user] = await Promise.all([
      prisma.message.count({ where: { userId } }),
      prisma.chatParticipant.count({ where: { userId, chat: { isGroup: true } } }),
      prisma.user.count({ where: { referredById: userId } }),
      prisma.user.findUnique({ where: { id: userId }, select: { profileViews: true, createdAt: true } }),
    ]);

    return NextResponse.json({
      messagesSent,
      groups,
      invited,
      linkVisits: user?.profileViews ?? 0,
      joinedAt: user?.createdAt ?? null,
    });
  } catch (error) {
    console.error("Error fetching user stats:", error);
    return NextResponse.json({ error: "Couldn't load your numbers" }, { status: 500 });
  }
}
