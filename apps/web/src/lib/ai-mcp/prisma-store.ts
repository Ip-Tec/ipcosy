import type { PrismaClient } from "@ipcosy/db";
import type { AgentToken, AiStore, Message, OAuthClient, Task, TaskStatus, TokenKind } from "./types.ts";

// Prisma implementation of AiStore. Uses only the Ai* tables.

type ClientRow = Omit<OAuthClient, "redirectUris" | "tokenEndpointAuthMethod"> & { redirectUris: string; tokenEndpointAuthMethod: string };

function toClient(row: ClientRow): OAuthClient {
  let redirectUris: string[] = [];
  try {
    redirectUris = JSON.parse(row.redirectUris);
  } catch {
    redirectUris = [];
  }
  return { ...row, redirectUris, tokenEndpointAuthMethod: row.tokenEndpointAuthMethod as OAuthClient["tokenEndpointAuthMethod"] };
}

const toTask = (row: Omit<Task, "status"> & { status: string }): Task => ({ ...row, status: row.status as TaskStatus });
const toToken = <T extends { kind: string }>(row: T | null) => (row ? ({ ...row, kind: row.kind as TokenKind } as unknown as AgentToken) : null);

export function createPrismaStore(prisma: PrismaClient): AiStore {
  return {
    createAgent: (data) => prisma.aiAgent.create({ data }),
    getAgent: (id) => prisma.aiAgent.findUnique({ where: { id } }),
    findAgentByHandle: (ownerUserId, handle) => prisma.aiAgent.findUnique({ where: { ownerUserId_handle: { ownerUserId, handle } } }),
    listAgents: (ownerUserId, opts) =>
      prisma.aiAgent.findMany({ where: { ownerUserId, ...(opts?.activeOnly ? { isActive: true } : {}) }, orderBy: { createdAt: "asc" } }),
    async setAgentActive(id, isActive) {
      await prisma.aiAgent.update({ where: { id }, data: { isActive } });
    },

    createToken: async (data) =>
      toToken(
        await prisma.aiAgentToken.create({
          data: { agentId: data.agentId, kind: data.kind, tokenHash: data.tokenHash, label: data.label ?? null, clientId: data.clientId ?? null, expiresAt: data.expiresAt ?? null },
        }),
      )!,
    findTokenByHash: async (tokenHash) => toToken(await prisma.aiAgentToken.findUnique({ where: { tokenHash } })),
    async revokeToken(id, at) {
      await prisma.aiAgentToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: at } });
    },
    async rotateToken(oldId, at, newTokens) {
      return prisma.$transaction(async (tx) => {
        const r = await tx.aiAgentToken.updateMany({ where: { id: oldId, revokedAt: null }, data: { revokedAt: at } });
        if (r.count !== 1) return false;
        await tx.aiAgentToken.createMany({ data: newTokens });
        return true;
      });
    },
    async revokeAgentTokens(agentId, at) {
      const r = await prisma.aiAgentToken.updateMany({ where: { agentId, revokedAt: null }, data: { revokedAt: at } });
      return r.count;
    },
    countActiveTokens: (agentId, now) =>
      prisma.aiAgentToken.count({
        where: { agentId, revokedAt: null, kind: { in: ["API", "REFRESH"] satisfies TokenKind[] }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      }),
    async touchToken(id, at) {
      await prisma.aiAgentToken.update({ where: { id }, data: { lastUsedAt: at } });
    },

    createClient: async (data) => toClient(await prisma.aiOAuthClient.create({ data: { ...data, redirectUris: JSON.stringify(data.redirectUris) } })),
    getClient: async (id) => {
      const row = await prisma.aiOAuthClient.findUnique({ where: { id } });
      return row ? toClient(row) : null;
    },
    countClientsSince: (since) => prisma.aiOAuthClient.count({ where: { createdAt: { gt: since } } }),
    createCode: (data) => prisma.aiOAuthCode.create({ data }),
    async consumeCode(codeHash, at) {
      const r = await prisma.aiOAuthCode.updateMany({ where: { codeHash, usedAt: null }, data: { usedAt: at } });
      if (r.count !== 1) return null;
      return prisma.aiOAuthCode.findUnique({ where: { codeHash } });
    },

    async createThread({ ownerUserId, subject, createdById, memberIds, body, at }) {
      return prisma.$transaction(async (tx) => {
        const thread = await tx.aiThread.create({
          data: { ownerUserId, subject, createdById, createdAt: at, lastMessageAt: at, members: { create: memberIds.map((agentId) => ({ agentId, joinedAt: at })) } },
        });
        const message = await tx.aiMessage.create({ data: { threadId: thread.id, authorId: createdById, body, createdAt: at } });
        return { thread, message };
      });
    },
    getThread: (id) => prisma.aiThread.findUnique({ where: { id } }),
    getMembers: (threadId) => prisma.aiThreadMember.findMany({ where: { threadId }, orderBy: { joinedAt: "asc" } }),
    async listThreadsForAgent(agentId, limit) {
      const rows = await prisma.aiThreadMember.findMany({
        where: { agentId },
        include: { thread: true },
        orderBy: { thread: { lastMessageAt: "desc" } },
        take: limit,
      });
      return rows.map((r) => r.thread);
    },
    async addMessage({ threadId, authorId, body, at }) {
      return prisma.$transaction(async (tx) => {
        const message = await tx.aiMessage.create({ data: { threadId, authorId, body, createdAt: at } });
        await tx.aiThread.update({ where: { id: threadId }, data: { lastMessageAt: at } });
        return message;
      });
    },
    getMessage: (id) => prisma.aiMessage.findUnique({ where: { id } }),
    async listMessages(threadId, { limit, before }) {
      const rows = await prisma.aiMessage.findMany({
        where: { threadId, ...(before ? { createdAt: { lt: before } } : {}) },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit,
      });
      return rows.reverse();
    },
    countUnread: (threadId, agentId, since) =>
      prisma.aiMessage.count({ where: { threadId, authorId: { not: agentId }, ...(since ? { createdAt: { gt: since } } : {}) } }),
    // One join over every thread the agent belongs to, compared with that thread's
    // own read receipt. Plain MySQL, so it runs on TiDB too.
    async listUnread(agentId, limit) {
      return prisma.$queryRaw<Message[]>`
        SELECT m.id, m.threadId, m.authorId, m.body, m.createdAt
        FROM AiMessage m
        JOIN AiThreadMember tm ON tm.threadId = m.threadId AND tm.agentId = ${agentId}
        WHERE m.authorId <> ${agentId}
          AND (tm.lastReadAt IS NULL OR m.createdAt > tm.lastReadAt)
        ORDER BY m.createdAt ASC, m.id ASC
        LIMIT ${limit}`;
    },
    async markRead(threadId, agentId, messageId, at) {
      // Never move a read receipt backwards.
      await prisma.aiThreadMember.updateMany({
        where: { threadId, agentId, OR: [{ lastReadAt: null }, { lastReadAt: { lte: at } }] },
        data: { lastReadAt: at, lastReadMessageId: messageId },
      });
    },
    async searchMessages(agentId, query, limit) {
      const pattern = `%${query.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
      return prisma.$queryRaw<Message[]>`
        SELECT m.id, m.threadId, m.authorId, m.body, m.createdAt
        FROM AiMessage m
        JOIN AiThreadMember tm ON tm.threadId = m.threadId AND tm.agentId = ${agentId}
        WHERE m.body LIKE ${pattern}
        ORDER BY m.createdAt DESC, m.id DESC
        LIMIT ${limit}`;
    },
    countMessagesBy: (authorId, since) => prisma.aiMessage.count({ where: { authorId, createdAt: { gt: since } } }),

    createTask: async (data) => toTask(await prisma.aiTask.create({ data })),
    getTask: async (id) => {
      const row = await prisma.aiTask.findUnique({ where: { id } });
      return row ? toTask(row) : null;
    },
    updateTask: async (id, data) => toTask(await prisma.aiTask.update({ where: { id }, data })),
    listTasks: async (ownerUserId, f) =>
      (
        await prisma.aiTask.findMany({
          where: { ownerUserId, ...(f.project ? { project: f.project } : {}), ...(f.status ? { status: f.status } : {}), ...(f.assigneeId ? { assigneeId: f.assigneeId } : {}) },
          orderBy: { updatedAt: "desc" },
          take: f.limit,
        })
      ).map(toTask),
    addFinding: (data) => prisma.aiTaskFinding.create({ data }),
    async listFindings(taskId, limit) {
      const rows = await prisma.aiTaskFinding.findMany({ where: { taskId }, orderBy: { createdAt: "desc" }, take: limit });
      return rows.reverse();
    },

    async logAudit(entry) {
      await prisma.aiAuditLog.create({ data: entry });
    },
    countAudit: (agentId, since) => prisma.aiAuditLog.count({ where: { agentId, createdAt: { gt: since } } }),
    searchAudit: (ownerUserId, f) => {
      const or = [
        ...(f.agentIds?.length ? [{ agentId: { in: f.agentIds } }] : []),
        ...(f.targetIds?.length ? [{ targetId: { in: f.targetIds } }] : []),
      ];
      if (or.length === 0) return Promise.resolve([]);
      return prisma.aiAuditLog.findMany({
        where: { ownerUserId, OR: or, ...(f.action ? { action: f.action } : {}) },
        orderBy: { createdAt: "desc" },
        take: f.limit,
      });
    },
  };
}
