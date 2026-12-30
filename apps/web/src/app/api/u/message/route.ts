import { NextResponse } from "next/server";
import { prisma, ChatType } from "@ipcosy/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { captureMessageMetadata } from "@/lib/metadata";
import { createNotification } from "@/lib/notifications";
import { validateSharedCity } from "@/lib/shared-city";

export async function POST(req: Request) {
  try {
    // Same-origin only, so other sites can't send messages from a visitor's browser.
    if (req.headers.get("origin") !== new URL(req.url).origin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const session = await getServerSession(authOptions);
    const body = await req.json().catch(() => null);
    const { targetUserId, content, fileUrl, sharedCity: rawCity } = body || {};
    if (typeof targetUserId !== "string" || targetUserId.length > 64 ||
        (content !== undefined && (typeof content !== "string" || content.length > 10000)) ||
        (fileUrl !== undefined && fileUrl !== null && (typeof fileUrl !== "string" || fileUrl.length > 191))) {
      return NextResponse.json({ error: "Invalid message" }, { status: 400 });
    }
    if (fileUrl) {
      try { if (new URL(fileUrl).protocol !== "https:") throw new Error(); }
      catch { return NextResponse.json({ error: "Invalid attachment" }, { status: 400 }); }
    }
    let sharedCity;
    try { sharedCity = validateSharedCity(rawCity); }
    catch { return NextResponse.json({ error: "Invalid shared city" }, { status: 400 }); }

    if (!targetUserId || (!content && !fileUrl)) {
      return NextResponse.json(
        { error: "Missing required fields (content or fileUrl)" },
        { status: 400 },
      );
    }

    // Capture metadata from request
    const target = await prisma.user.findUnique({ where: { id: targetUserId }, select: { isBanned: true } });
    if (!target || target.isBanned) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const metadata = await captureMessageMetadata(sharedCity);

    if (session?.user && (session.user as any).id === targetUserId) {
      return NextResponse.json(
        { error: "You cannot send a message to yourself." },
        { status: 400 },
      );
    }

    // Basic Rate Limiting: Check last 1 minute messages for this IP/Fingerprint
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
    const recentMessagesCount = await prisma.message.count({
      where: {
        OR: [
          { ipAddress: metadata.ipAddress },
          { deviceId: metadata.deviceId },
        ],
        createdAt: { gt: oneMinuteAgo },
      },
    });

    if (recentMessagesCount >= 10) {
      // Allow 10 messages per minute
      return NextResponse.json(
        { error: "Too many messages. Please wait a minute." },
        { status: 429 },
      );
    }

    let chatId: string | null = null;
    let senderId: string;

    if (session?.user) {
      // Authenticated user sending message
      senderId = (session.user as any).id;

      console.log(`Checking for existing chat between ${senderId} and ${targetUserId}`);
      // Check for existing ANONYMOUS DM between these exact two users
      const existingChat = await prisma.chat.findFirst({
        where: {
          isGroup: false,
          type: ChatType.ANONYMOUS,
          AND: [
            { participants: { some: { userId: senderId } } },
            { participants: { some: { userId: targetUserId } } },
          ],
        },
      });

      if (existingChat) {
        console.log(`Found existing chat: ${existingChat.id}`);
        chatId = existingChat.id;
      }

      if (!chatId) {
        console.log("Creating new anonymous chat...");
        const newChat = await prisma.chat.create({
          data: {
            isGroup: false,
            type: ChatType.ANONYMOUS,
            name: "Anonymous Messages",
            participants: {
              create: [
                { userId: senderId, role: "OWNER" },
                { userId: targetUserId, role: "MEMBER" },
              ],
            },
          },
        });
        chatId = newChat.id;
        console.log(`New chat created: ${chatId}`);
      }
    } else {
      // Anonymous user (visitor)
      const cookieHeader = req.headers.get("cookie");
      let fingerprint = null;

      if (cookieHeader) {
        const cookies = cookieHeader.split(";").map((c) => c.trim());
        const fpCookie = cookies.find((c) =>
          c.startsWith("ipcosy-fingerprint="),
        );
        if (fpCookie) {
          fingerprint = fpCookie.split("=")[1];
        }
      }

      if (!fingerprint || !/^[a-zA-Z0-9_-]{8,128}$/.test(fingerprint)) {
        console.warn("Messaging attempt without fingerprint");
        return NextResponse.json(
          { error: "Anonymous messaging requires browser fingerprint. Please enable cookies." },
          { status: 400 },
        );
      }

      console.log(`Processing visitor message with fingerprint: ${fingerprint}`);

      // Use unique guest users based on fingerprint
      const anonUser = await prisma.user.upsert({
        where: { fingerprint: fingerprint },
        update: {
          lastLogin: new Date(),
        },
        create: {
          name: "Guest " + fingerprint.substring(0, 4),
          username: `guest_${fingerprint.substring(0, 8)}_${Math.random().toString(36).substring(2, 6)}`,
          fingerprint: fingerprint,
          isPremium: false,
        },
      });

      senderId = anonUser.id;
      console.log(`Visitor mapped to user ID: ${senderId}`);

      if (senderId === targetUserId) {
        return NextResponse.json(
          { error: "You cannot send a message to yourself." },
          { status: 400 },
        );
      }

      // Check for existing anonymous chat between these exact two users
      console.log(`Checking for existing visitor chat between ${senderId} and ${targetUserId}`);
      const existingChat = await prisma.chat.findFirst({
        where: {
          isGroup: false,
          type: ChatType.ANONYMOUS,
          AND: [
            { participants: { some: { userId: senderId } } },
            { participants: { some: { userId: targetUserId } } },
          ],
        },
      });

      if (existingChat) {
        console.log(`Found existing visitor chat: ${existingChat.id}`);
        chatId = existingChat.id;
      }

      if (!chatId) {
        console.log("Creating new visitor chat record...");
        const newChat = await prisma.chat.create({
          data: {
            isGroup: false,
            type: ChatType.ANONYMOUS,
            name: "Anonymous Messages",
            participants: {
              create: [
                { userId: senderId, role: "MEMBER" },
                { userId: targetUserId, role: "OWNER" },
              ],
            },
          },
        });
        chatId = newChat.id;
        console.log(`New visitor chat created: ${chatId}`);
      }
    }

    if (!chatId) {
      return NextResponse.json({ error: "Failed to initialize chat session." }, { status: 500 });
    }

    // Create message with metadata and update chat timestamp
    const message = await prisma.message.create({
      data: {
        content,
        fileUrl,
        userId: senderId,
        chatId: chatId,
        isAnonymous: true,
        // Premium visible metadata
        deviceType: metadata.deviceType,
        deviceOS: metadata.deviceOS,
        browser: metadata.browser,
        city: metadata.city,
        country: metadata.country,
        // Admin-only metadata
        ipAddress: metadata.ipAddress,
        latitude: metadata.latitude,
        longitude: metadata.longitude,
        deviceId: metadata.deviceId,
        browserFingerprint: metadata.browserFingerprint,
        userAgent: metadata.userAgent,
      },
    });

    // Update chat timestamp
    await prisma.chat.update({
      where: { id: chatId },
      data: { updatedAt: new Date() },
    });

    // Create notification for the recipient
    await createNotification(targetUserId, {
      type: "NEW_MESSAGE",
      title: "New anonymous message",
      body: (content || "").substring(0, 100),
      messageId: message.id,
      chatId: chatId,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error in api/u/message:", error);
    return NextResponse.json(
      { error: "Server error" },
      { status: 500 },
    );
  }
}
