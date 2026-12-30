import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";
import { signSocketToken } from "@ipcosy/ip-socket/src/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Gives the browser a short-lived signed ticket for the live chat socket.
// The socket server trusts only this ticket, never ids sent by the browser.
export async function GET(req: NextRequest) {
  const secret = process.env.SOCKET_TOKEN_SECRET;
  if (!secret || secret.length < 32) return NextResponse.json({ error: "Live updates are not configured" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const session = await getServerSession(authOptions);
  let userId: string | null = null;
  if (session?.user?.id) {
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, isBanned: true } });
    if (user && !user.isBanned) userId = user.id;
  } else {
    const fingerprint = req.cookies.get("ipcosy-fingerprint")?.value;
    if (fingerprint && /^[a-zA-Z0-9_-]{8,128}$/.test(fingerprint)) {
      const guest = await prisma.user.findUnique({ where: { fingerprint }, select: { id: true, email: true, isBanned: true } });
      if (guest && !guest.email && !guest.isBanned) userId = guest.id;
    }
  }
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ token: signSocketToken(userId, secret) }, { headers: { "Cache-Control": "no-store" } });
}
