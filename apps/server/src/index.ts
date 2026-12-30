import { WebSocket } from "ws";
import { prisma, ChatType } from "@ipcosy/db";
import { IpServer, MessagePayload } from "@ipcosy/ip-socket";
import { verifySocketToken } from "@ipcosy/ip-socket/src/token";


class ChatServer extends IpServer {
  constructor(port: number) {
    super(port);
  }

  // Simple in-memory rate limiter
  private messageCounts = new Map<
    string,
    { count: number; lastReset: number }
  >();
  private readonly RATE_LIMIT = 5;
  private readonly RATE_WINDOW = 10000;

  async onMessage(ws: WebSocket, payload: MessagePayload) {
    if (!payload || typeof payload !== "object") return;
    const socket = ws as any;

    // 1. Identity comes only from a signed ticket made by the web app, never from
    // visitorId/user ids sent by the browser (anyone can type someone else's id).
    const token = (payload as any).token;
    if (typeof token === "string") {
      const userId = verifySocketToken(token, process.env.SOCKET_TOKEN_SECRET);
      if (!userId) {
        ws.send(JSON.stringify({ type: "error", message: "Please refresh to reconnect" }));
        return;
      }
      socket.userId = userId;
    }
    if ((payload as any).type === "identify") return;

    const userId: string | undefined = socket.userId;
    if (!userId) {
      // Unverified sockets may only listen to the public lobby.
      ws.send(JSON.stringify({ type: "error", message: "Please sign in or refresh to send" }));
      return;
    }

    // 2. Rate limiting per verified user
    const now = Date.now();
    const userRate = this.messageCounts.get(userId) || { count: 0, lastReset: now };
    if (now - userRate.lastReset > this.RATE_WINDOW) {
      userRate.count = 0;
      userRate.lastReset = now;
    }
    if (userRate.count >= this.RATE_LIMIT) {
      ws.send(JSON.stringify({ type: "error", message: "Rate limit exceeded. Slow down!" }));
      return;
    }
    userRate.count++;
    this.messageCounts.set(userId, userRate);
    if (this.messageCounts.size > 10000) this.messageCounts.clear();

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.isBanned) {
      socket.userId = undefined;
      ws.send(JSON.stringify({ type: "error", message: "Forbidden" }));
      return;
    }

    const text = typeof payload.text === "string" ? payload.text.slice(0, 10000) : "";
    let fileUrl: string | undefined;
    if (typeof payload.fileUrl === "string" && payload.fileUrl.length <= 191) {
      try {
        if (new URL(payload.fileUrl).protocol === "https:") fileUrl = payload.fileUrl;
      } catch { /* ignore invalid links */ }
    }

    let chatId = typeof payload.chatId === "string" && payload.chatId ? payload.chatId : "mvp-lobby";

    // 3. Fetch chat and verify membership
    let chatExists = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: true },
    });

    if (!chatExists && chatId === "mvp-lobby") {
      chatExists = await prisma.chat.upsert({
        where: { id: "mvp-lobby" },
        update: {},
        create: { id: "mvp-lobby", isGroup: true, name: "Public Lobby" },
        include: { participants: true },
      });
    }

    if (!chatExists) {
      ws.send(JSON.stringify({ type: "error", message: "Chat does not exist" }));
      return;
    }

    // Every chat except the public lobby (groups, DMs and anonymous chats) needs membership.
    if (chatId !== "mvp-lobby" && !chatExists.participants.some((p) => p.userId === user.id)) {
      ws.send(JSON.stringify({ type: "error", message: "You must be a member to interact here" }));
      return;
    }
    if (chatId !== "mvp-lobby") {
      const blocked = await prisma.chatBlock.findUnique({ where: { chatId_userId: { chatId, userId: user.id } } });
      if (blocked) {
        ws.send(JSON.stringify({ type: "error", message: "You are blocked from this chat" }));
        return;
      }
    }

    // 4. Typing events
    if (payload.type === "typing") {
      this.broadcastToChat(chatId, { type: "typing", visitorId: user.email ? user.id : "anonymous", isTyping: !!text, chatId }, ws);
      return;
    }

    // 5. Messages
    if (!text.trim() && !fileUrl) return;
    const isAnonymous = payload.isAnonymous === true || !user.email;
    const targetUserId = typeof payload.targetUserId === "string" ? payload.targetUserId : undefined;

    if (!payload.chatId && targetUserId && targetUserId !== user.id) {
      const target = await prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true, isBanned: true } });
      if (!target || target.isBanned) {
        ws.send(JSON.stringify({ type: "error", message: "User not found" }));
        return;
      }
      const type = isAnonymous ? ChatType.ANONYMOUS : ChatType.DM;
      const existing = await prisma.chat.findFirst({
        where: {
          type,
          isGroup: false,
          AND: [
            { participants: { some: { userId: user.id } } },
            { participants: { some: { userId: targetUserId } } },
          ],
        },
        include: { participants: true },
      });
      chatExists = existing || await prisma.chat.create({
        data: {
          type,
          name: isAnonymous ? "Anonymous Message" : undefined,
          isGroup: false,
          participants: {
            create: [
              { userId: user.id, role: isAnonymous ? "MEMBER" : "OWNER" },
              { userId: targetUserId, role: "OWNER" },
            ],
          },
        },
        include: { participants: true },
      });
      chatId = chatExists.id;
    }

    const message = await prisma.message.create({
      data: {
        content: text,
        fileUrl,
        userId: user.id,
        chatId,
        isAnonymous,
        // Device and location details sent by the browser can be forged, so they are not stored here.
      },
    });

    if (chatId !== "mvp-lobby") {
      const senderName = isAnonymous ? "Anonymous" : user.username || user.name || "A member";
      for (const p of chatExists.participants.filter((p) => p.userId !== user.id)) {
        await prisma.notification.create({
          data: {
            userId: p.userId,
            type: "NEW_MESSAGE",
            title: `New message from ${senderName}`,
            body: (text || "Shared a file").substring(0, 100),
            messageId: message.id,
            chatId,
          },
        });
      }
    }

    // 6. Broadcast a payload built on the server, so the browser can't fake names or ids.
    const echoPayload = {
      id: message.id,
      chatId,
      text,
      fileUrl,
      isAnonymous,
      visitorId: isAnonymous ? undefined : user.id,
      username: isAnonymous ? "Anonymous" : user.username || user.name || "A member",
      alias: isAnonymous ? "Anonymous" : user.username || user.name || "A member",
      image: isAnonymous ? null : user.image,
    };
    this.broadcastToChat(chatId, { type: "echo", data: echoPayload }, ws);
  }

  private async broadcastToChat(
    chatId: string,
    event: any,
    senderWs?: WebSocket,
  ) {
    // For the public lobby, we still broadcast to everyone
    const data = JSON.stringify(event);

    // Ensure sender always gets the echo immediately (UX responsiveness)
    if (senderWs && senderWs.readyState === 1) {
      senderWs.send(data);
    }

    if (chatId === "mvp-lobby") {
      // Broadcast to everyone else
      (this.wss as any).clients.forEach((client: any) => {
        if (client !== senderWs && client.readyState === 1) {
          client.send(data);
        }
      });
      return;
    }

    // Find all participants for this chat
    const participants = await prisma.chatParticipant.findMany({
      where: { chatId },
      select: { userId: true },
    });
    const participantIds = new Set(participants.map((p) => p.userId));

    // Send only to connected clients who are participants
    (this.wss as any).clients.forEach((client: any) => {
      // Skip sender (already sent)
      if (client === senderWs) return;

      if (
        client.readyState === 1 && // WebSocket.OPEN
        client.userId &&
        participantIds.has(client.userId)
      ) {
        client.send(data);
      }
    });
  }
}

const port = Number(process.env.PORT) || 8080;

// Pre-flight check for Render/Deployment
if (!process.env.DATABASE_URL) {
  console.error(
    "CRITICAL ERROR: DATABASE_URL environment variable is missing.",
  );
  console.error(
    "Please add DATABASE_URL to your environment variables on Render.",
  );
  process.exit(1);
}

if (!process.env.SOCKET_TOKEN_SECRET || process.env.SOCKET_TOKEN_SECRET.length < 32) {
  console.warn(
    "SOCKET_TOKEN_SECRET is missing or short: sockets can listen to the lobby but nobody can send until it is set.",
  );
}

const server = new ChatServer(port);

console.log(`WebSocket server started on port ${port} using IpServer engine`);
console.log(`Database connected successfully (Pre-flight)`);
