import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";

// Mute or unmute one chat for the signed-in person. Muting stops phone alerts
// and in-app notifications for that chat; messages still arrive as usual.
// Uses columns that already exist on ChatParticipant, so it needs no SQL.

const LENGTHS: Record<string, number | null> = { "8h": 8 * 3600_000, "1w": 7 * 86400_000, always: null };

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { chatId?: unknown; mute?: unknown } | null;
  const chatId = typeof body?.chatId === "string" && body.chatId.length <= 64 ? body.chatId : "";
  const mute = typeof body?.mute === "string" ? body.mute : "";
  if (!chatId || !(mute === "off" || mute in LENGTHS)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const data =
    mute === "off"
      ? { isMuted: false, mutedUntil: null }
      : { isMuted: true, mutedUntil: LENGTHS[mute] === null ? null : new Date(Date.now() + (LENGTHS[mute] as number)) };
  const updated = await prisma.chatParticipant.updateMany({ where: { chatId, userId }, data });
  if (!updated.count) return NextResponse.json({ error: "You're not in this chat." }, { status: 404 });
  return NextResponse.json({ muted: data.isMuted, mutedUntil: data.mutedUntil?.toISOString() ?? null }, { headers: { "Cache-Control": "no-store" } });
}
