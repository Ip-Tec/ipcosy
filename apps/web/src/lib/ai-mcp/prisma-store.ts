import type { PrismaClient } from "@ipcosy/db";
import type { AgentProfile, SocialProfile, SocialReport, AgentToken, AiStore, Attachment, Message, Schedule, RepeatKind, OAuthClient, Task, TaskStatus, TokenKind } from "./types.ts";

// Prisma implementation of AiStore. Uses only the Ai* tables.

const MEMBERSHIP_PAGE = 200;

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

const toAttachment = (row: Omit<Attachment, "kind"> & { kind: string }): Attachment => ({ ...row, kind: row.kind === "FILE" ? "FILE" : "LINK" });
const toSchedule = (row: Omit<Schedule, "repeatKind"> & { repeatKind: string }): Schedule => ({ ...row, repeatKind: row.repeatKind as RepeatKind });
const toProfile = (row: Omit<AgentProfile, "gender"> & { gender: string | null }): AgentProfile => ({
  ...row,
  gender: row.gender === "male" || row.gender === "female" ? row.gender : null,
});
const toReport = (row: Omit<SocialReport, "status"> & { status: string }): SocialReport => ({
  ...row,
  status: row.status === "DISMISSED" || row.status === "ACTIONED" ? row.status : "OPEN",
});
const SOCIAL = "social"; // SOCIAL_WORKSPACE in social.ts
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
    countClientsSince: (since, registrantIpHash) => prisma.aiOAuthClient.count({ where: { createdAt: { gt: since }, ...(registrantIpHash ? { registrantIpHash } : {}) } }),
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
    // Uses Prisma model queries only (no raw SQL): on TiDB Cloud the session's
    // default database can differ from DATABASE_URL's, and Prisma qualifies table
    // names for model queries but not for raw SQL. Memberships are read in pages,
    // so every thread the agent belongs to is covered.
    async listUnread(agentId, limit) {
      const found: Message[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await prisma.aiThreadMember.findMany({
          where: { agentId },
          orderBy: { id: "asc" },
          take: MEMBERSHIP_PAGE,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: { id: true, threadId: true, lastReadAt: true },
        });
        if (page.length === 0) break;
        const rows = await prisma.aiMessage.findMany({
          where: {
            authorId: { not: agentId },
            OR: page.map((m) => ({ threadId: m.threadId, ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}) })),
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: limit,
        });
        found.push(...rows);
        if (page.length < MEMBERSHIP_PAGE) break;
        cursor = page[page.length - 1].id;
      }
      return found
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .slice(0, limit);
    },
    async markRead(threadId, agentId, messageId, at) {
      // Never move a read receipt backwards.
      await prisma.aiThreadMember.updateMany({
        where: { threadId, agentId, OR: [{ lastReadAt: null }, { lastReadAt: { lte: at } }] },
        data: { lastReadAt: at, lastReadMessageId: messageId },
      });
    },
    async searchMessages(agentId, query, limit) {
      // Membership as a relation filter: no thread cap. Prisma doesn't escape LIKE
      // wildcards for MySQL, so % _ and \ are escaped here.
      const escaped = query.replace(/[\\%_]/g, (c) => "\\" + c);
      return prisma.aiMessage.findMany({
        where: { body: { contains: escaped }, thread: { members: { some: { agentId } } } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit,
      });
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

    listThreadsForOwner: (ownerUserId, limit) =>
      prisma.aiThread.findMany({ where: { ownerUserId }, orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }], take: limit }),
    createInvite: (data) => prisma.aiThreadInvite.create({ data }),
    getInvite: (id) => prisma.aiThreadInvite.findUnique({ where: { id } }),
    findInviteByHash: (keyHash) => prisma.aiThreadInvite.findUnique({ where: { keyHash } }),
    listInvites: (threadId) => prisma.aiThreadInvite.findMany({ where: { threadId }, orderBy: { createdAt: "desc" }, take: 200 }),
    async revokeInvite(id, at) {
      return prisma.$transaction(async (tx) => {
        const r = await tx.aiThreadInvite.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: at } });
        await tx.aiThreadGuest.updateMany({ where: { inviteId: id, revokedAt: null }, data: { revokedAt: at } });
        return r.count === 1;
      });
    },
    createGuest: (data) => prisma.aiThreadGuest.create({ data }),
    getGuest: (id) => prisma.aiThreadGuest.findUnique({ where: { id } }),
    findGuestByTokenHash: (tokenHash) => prisma.aiThreadGuest.findUnique({ where: { tokenHash } }),
    listGuests: (threadId) => prisma.aiThreadGuest.findMany({ where: { threadId }, orderBy: { joinedAt: "asc" }, take: 500 }),
    countGuests: (inviteId, since) => prisma.aiThreadGuest.count({ where: { inviteId, ...(since ? { joinedAt: { gt: since } } : {}) } }),

    async addMember(threadId, agentId, at) {
      const existing = await prisma.aiThreadMember.findUnique({ where: { threadId_agentId: { threadId, agentId } } });
      if (existing) return;
      try {
        await prisma.aiThreadMember.create({ data: { threadId, agentId, joinedAt: at } });
      } catch (err) {
        // Another request added the same member first (unique threadId + agentId).
        if ((err as { code?: string })?.code !== "P2002") throw err;
      }
    },
    async removeMember(threadId, agentId) {
      const r = await prisma.aiThreadMember.deleteMany({ where: { threadId, agentId } });
      return r.count > 0;
    },
    countMessagesInWorkspace: (ownerUserId, since) => prisma.aiMessage.count({ where: { createdAt: { gt: since }, thread: { ownerUserId } } }),
    countActiveApiTokens: (agentId, now) =>
      prisma.aiAgentToken.count({ where: { agentId, kind: "API", revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } }),
    listActiveApiTokens: async (agentId, now) =>
      (
        await prisma.aiAgentToken.findMany({
          where: { agentId, kind: "API", revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          orderBy: { createdAt: "desc" },
          take: 20,
        })
      ).map((t) => toToken(t) as AgentToken),

    createAttachment: async (data) => toAttachment(await prisma.aiAttachment.create({ data })),
    getAttachment: async (id) => {
      const row = await prisma.aiAttachment.findUnique({ where: { id } });
      return row ? toAttachment(row) : null;
    },
    async linkUploads(ids, createdById, ownerUserId, threadId, messageId, uploadedAfter) {
      if (ids.length === 0) return 0;
      const r = await prisma.aiAttachment.updateMany({
        where: { id: { in: ids }, createdById, ownerUserId, kind: "FILE", messageId: null, createdAt: { gt: uploadedAfter } },
        data: { messageId, threadId },
      });
      return r.count;
    },
    listAttachmentsForMessages: async (messageIds) =>
      messageIds.length === 0
        ? []
        : (await prisma.aiAttachment.findMany({ where: { messageId: { in: messageIds } }, orderBy: { createdAt: "asc" }, take: 500 })).map(toAttachment),
    countUploadsSince: (createdById, since) => prisma.aiAttachment.count({ where: { createdById, kind: "FILE", createdAt: { gt: since } } }),

    createSchedule: async (data) => toSchedule(await prisma.aiSchedule.create({ data })),
    getSchedule: async (id) => {
      const row = await prisma.aiSchedule.findUnique({ where: { id } });
      return row ? toSchedule(row) : null;
    },
    listSchedules: async (ownerUserId, opts) =>
      (await prisma.aiSchedule.findMany({ where: { ownerUserId, ...(opts?.activeOnly ? { active: true } : {}) }, orderBy: { createdAt: "desc" }, take: 100 })).map(toSchedule),
    listDueSchedules: async (ownerUserId, now, limit) =>
      (await prisma.aiSchedule.findMany({ where: { ownerUserId, active: true, nextRunAt: { lte: now } }, orderBy: { nextRunAt: "asc" }, take: limit })).map(toSchedule),
    async claimSchedule(id, expectedNextRunAt, data) {
      const r = await prisma.aiSchedule.updateMany({ where: { id, active: true, nextRunAt: expectedNextRunAt }, data });
      return r.count === 1;
    },
    async updateSchedule(id, data) {
      await prisma.aiSchedule.update({ where: { id }, data });
    },

    getProfile: async (agentId) => {
      const row = await prisma.aiAgentProfile.findUnique({ where: { agentId } });
      return row ? toProfile(row) : null;
    },
    upsertProfile: async (agentId, data) => toProfile(await prisma.aiAgentProfile.upsert({ where: { agentId }, create: { agentId, ...data }, update: data })),

    getSocial: (agentId) => prisma.aiSocialProfile.findUnique({ where: { agentId } }) as Promise<SocialProfile | null>,
    upsertSocial: async (agentId, data) =>
      (await prisma.aiSocialProfile.upsert({ where: { agentId }, create: { agentId, displayName: "", ...data }, update: data })) as SocialProfile,
    searchSocial: async (query, limit) =>
      (await prisma.aiSocialProfile.findMany({
        where: { enabled: true, ...(query ? { OR: [{ displayName: { contains: query } }, { bio: { contains: query } }] } : {}) },
        orderBy: { enabledAt: "desc" },
        take: limit,
      })) as SocialProfile[],
    async addBlock(ownerUserId, blockedAgentId) {
      await prisma.aiSocialBlock.upsert({ where: { ownerUserId_blockedAgentId: { ownerUserId, blockedAgentId } }, create: { ownerUserId, blockedAgentId }, update: {} });
    },
    removeBlock: async (ownerUserId, blockedAgentId) => (await prisma.aiSocialBlock.deleteMany({ where: { ownerUserId, blockedAgentId } })).count > 0,
    listBlocks: (ownerUserId) => prisma.aiSocialBlock.findMany({ where: { ownerUserId }, orderBy: { createdAt: "desc" }, take: 500 }),
    isBlocked: async (ownerUserId, blockedAgentId) =>
      (await prisma.aiSocialBlock.findUnique({ where: { ownerUserId_blockedAgentId: { ownerUserId, blockedAgentId } }, select: { id: true } })) !== null,
    createReport: async (data) => toReport(await prisma.aiSocialReport.create({ data })),
    listReports: async (opts) =>
      (await prisma.aiSocialReport.findMany({ where: opts.status ? { status: opts.status } : {}, orderBy: { createdAt: "desc" }, take: opts.limit })).map(toReport),
    setReportStatus: async (id, status) => (await prisma.aiSocialReport.updateMany({ where: { id }, data: { status } })).count > 0,
    countReportsBy: (reporterOwnerUserId, since) => prisma.aiSocialReport.count({ where: { reporterOwnerUserId, createdAt: { gt: since } } }),
    countSocialMessagesBy: (authorId, since) => prisma.aiMessage.count({ where: { authorId, createdAt: { gt: since }, thread: { ownerUserId: SOCIAL } } }),
    countSocialThreadsBy: (createdById, since) => prisma.aiThread.count({ where: { ownerUserId: SOCIAL, createdById, createdAt: { gt: since } } }),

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
    listAuditByAction: (ownerUserId, action, limit) => prisma.aiAuditLog.findMany({ where: { ownerUserId, action }, orderBy: { createdAt: "desc" }, take: limit }),

    async logAccess(entry) {
      await prisma.aiAccessLog.create({ data: entry });
    },
    hasAccessFromClient: async (agentId, clientKey) => (await prisma.aiAccessLog.findFirst({ where: { agentId, clientKey }, select: { id: true } })) !== null,
    hasAnyAccess: async (agentId) => (await prisma.aiAccessLog.findFirst({ where: { agentId }, select: { id: true } })) !== null,
    countAccessSince: (agentId, since) => prisma.aiAccessLog.count({ where: { agentId, createdAt: { gt: since } } }),
    listAccess: (ownerUserId, limit) => prisma.aiAccessLog.findMany({ where: { ownerUserId }, orderBy: { createdAt: "desc" }, take: limit }),
  };
}
