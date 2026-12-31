import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";
import { NextRequest, NextResponse } from "next/server";
import { SUPPORT_MESSAGE_MAX, SUPPORT_SUBJECT_MAX, cleanSupportText } from "@/lib/support-limits";

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return new NextResponse("User not found", { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const subjectCheck = cleanSupportText(body?.subject, SUPPORT_SUBJECT_MAX, "Subject");
    if ("error" in subjectCheck) return NextResponse.json({ error: subjectCheck.error }, { status: 400 });
    const messageCheck = cleanSupportText(body?.message, SUPPORT_MESSAGE_MAX, "Message");
    if ("error" in messageCheck) return NextResponse.json({ error: messageCheck.error }, { status: 400 });
    const subject = subjectCheck.text;
    const message = messageCheck.text;

    const ticket = await prisma.supportTicket.create({
      data: {
        subject,
        message,
        userId: user.id,
      },
      include: {
        responses: true,
      },
    });

    return NextResponse.json(ticket);
  } catch (error) {
    console.error("Error creating support ticket:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) {
      return new NextResponse("Unauthorized", { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user) {
      return new NextResponse("User not found", { status: 404 });
    }

    const tickets = await prisma.supportTicket.findMany({
      where: {
        userId: user.id,
      },
      include: {
        responses: {
          orderBy: {
            createdAt: "asc",
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json(tickets);
  } catch (error) {
    console.error("Error fetching support tickets:", error);
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
