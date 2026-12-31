import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";
import { NextRequest, NextResponse } from "next/server";
import { SUPPORT_MESSAGE_MAX } from "@/lib/support-limits";

const TICKET_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"];

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user || !user.isAdmin) {
      return new NextResponse("Unauthorized", { status: 403 });
    }

    const ticket = await prisma.supportTicket.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            username: true,
          },
        },
        responses: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                username: true,
              },
            },
          },
          orderBy: {
            createdAt: "asc",
          },
        },
      },
    });

    if (!ticket) {
      return new NextResponse("Ticket not found", { status: 404 });
    }

    return NextResponse.json(ticket);
  } catch (error) {
    console.error("Error fetching support ticket:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user || !user.isAdmin) {
      return new NextResponse("Unauthorized", { status: 403 });
    }

    const ticket = await prisma.supportTicket.findUnique({
      where: { id },
    });

    if (!ticket) {
      return new NextResponse("Ticket not found", { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const newStatus = typeof body?.status === "string" ? body.status : "";

    if (newStatus && !TICKET_STATUSES.includes(newStatus)) {
      return NextResponse.json({ error: "Unknown status" }, { status: 400 });
    }
    if (!message && !newStatus) {
      return NextResponse.json({ error: "Write a reply or pick a status" }, { status: 400 });
    }
    if (message.length > SUPPORT_MESSAGE_MAX) {
      return NextResponse.json({ error: `Replies must be ${SUPPORT_MESSAGE_MAX.toLocaleString()} characters or fewer` }, { status: 400 });
    }

    // A reply is optional, so the owner can change the status on its own.
    const response = message
      ? await prisma.supportResponse.create({
          data: {
            message,
            userId: user.id,
            ticketId: id,
            isAdmin: true,
          },
        })
      : null;

    if (newStatus && newStatus !== ticket.status) {
      await prisma.supportTicket.update({
        where: { id },
        data: { status: newStatus },
      });
    }

    return NextResponse.json(response ?? { ok: true });
  } catch (error) {
    console.error("Error adding admin response:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
