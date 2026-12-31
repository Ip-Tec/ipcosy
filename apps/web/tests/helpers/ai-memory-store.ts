// In-memory AiStore for tests. Mirrors prisma-store.ts behaviour.
import { randomUUID } from "node:crypto";
import type { AiStore, Agent, AgentProfile, SocialProfile, SocialBlock, SocialReport, Attachment, Schedule, AgentToken, AuditEntry, AccessEntry, Finding, Message, OAuthClient, OAuthCode, Task, Thread, ThreadGuest, ThreadInvite, ThreadMember } from "../../src/lib/ai-mcp/types.ts";

export function createMemoryStore(): AiStore & { _db: Record<string, unknown[]> } {
  const agents: Agent[] = [];
  const tokens: AgentToken[] = [];
  const clients: OAuthClient[] = [];
  const codes: OAuthCode[] = [];
  const threads: Thread[] = [];
  const members: ThreadMember[] = [];
  const messages: Message[] = [];
  const tasks: Task[] = [];
  const findings: Finding[] = [];
  const audit: AuditEntry[] = [];
  const access: AccessEntry[] = [];
  const invites: ThreadInvite[] = [];
  const guests: ThreadGuest[] = [];
  const attachments: Attachment[] = [];
  const schedules: Schedule[] = [];
  const profiles: AgentProfile[] = [];
  const socials: SocialProfile[] = [];
  const blocks: SocialBlock[] = [];
  const reports: SocialReport[] = [];
  const byTime = <T extends { createdAt: Date; id: string }>(a: T, b: T) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
  const memberThreads = (agentId: string) => members.filter((m) => m.agentId === agentId);

  return {
    _db: { agents, tokens, clients, codes, threads, members, messages, tasks, findings, audit, invites, guests, attachments, schedules, profiles, access, socials, blocks, reports },
    async createAgent(d) {
      const a = { id: randomUUID(), ...d, isActive: true, createdAt: new Date() };
      agents.push(a);
      return a;
    },
    async getAgent(id) {
      return agents.find((a) => a.id === id) ?? null;
    },
    async findAgentByHandle(owner, handle) {
      return agents.find((a) => a.ownerUserId === owner && a.handle === handle) ?? null;
    },
    async listAgents(owner, opts) {
      return agents.filter((a) => a.ownerUserId === owner && (!opts?.activeOnly || a.isActive));
    },
    async setAgentActive(id, isActive) {
      const a = agents.find((x) => x.id === id);
      if (a) a.isActive = isActive;
    },
    async createToken(d) {
      const t = { id: randomUUID(), agentId: d.agentId, kind: d.kind, tokenHash: d.tokenHash, label: d.label ?? null, clientId: d.clientId ?? null, expiresAt: d.expiresAt ?? null, revokedAt: null, createdAt: new Date() };
      tokens.push(t);
      return t;
    },
    async findTokenByHash(h) {
      return tokens.find((t) => t.tokenHash === h) ?? null;
    },
    async revokeToken(id, at) {
      const t = tokens.find((x) => x.id === id);
      if (t && !t.revokedAt) t.revokedAt = at;
    },
    async rotateToken(oldId, at, newTokens) {
      const old = tokens.find((x) => x.id === oldId);
      if (!old || old.revokedAt) return false;
      old.revokedAt = at;
      for (const t of newTokens) tokens.push({ id: randomUUID(), label: null, revokedAt: null, createdAt: new Date(), ...t });
      return true;
    },
    async revokeAgentTokens(agentId, at) {
      let n = 0;
      for (const t of tokens) if (t.agentId === agentId && !t.revokedAt) { t.revokedAt = at; n++; }
      return n;
    },
    async countActiveTokens(agentId, now) {
      return tokens.filter((t) => t.agentId === agentId && !t.revokedAt && (t.kind === "API" || t.kind === "REFRESH") && (!t.expiresAt || t.expiresAt > now)).length;
    },
    async touchToken() {},
    async createClient(d) {
      const c = { id: randomUUID(), ...d, createdAt: new Date() };
      clients.push(c);
      return c;
    },
    async getClient(id) {
      return clients.find((c) => c.id === id) ?? null;
    },
    async countClientsSince(since, ipHash) {
      return clients.filter((c) => c.createdAt > since && (!ipHash || c.registrantIpHash === ipHash)).length;
    },
    async createCode(d) {
      const c = { id: randomUUID(), ...d, usedAt: null };
      codes.push(c);
      return c;
    },
    async consumeCode(h, at) {
      const c = codes.find((x) => x.codeHash === h && !x.usedAt);
      if (!c) return null;
      c.usedAt = at;
      return c;
    },
    async createThread({ ownerUserId, subject, createdById, memberIds, body, at }) {
      const thread = { id: randomUUID(), ownerUserId, subject, createdById, createdAt: at, lastMessageAt: at };
      threads.push(thread);
      for (const agentId of memberIds) members.push({ threadId: thread.id, agentId, joinedAt: at, lastReadAt: null, lastReadMessageId: null });
      const message = { id: randomUUID(), threadId: thread.id, authorId: createdById, body, createdAt: at };
      messages.push(message);
      return { thread, message };
    },
    async getThread(id) {
      return threads.find((t) => t.id === id) ?? null;
    },
    async getMembers(threadId) {
      return members.filter((m) => m.threadId === threadId);
    },
    async listThreadsForAgent(agentId, limit) {
      const ids = new Set(memberThreads(agentId).map((m) => m.threadId));
      return threads.filter((t) => ids.has(t.id)).sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime()).slice(0, limit);
    },
    async addMessage({ threadId, authorId, body, at }) {
      const m = { id: randomUUID(), threadId, authorId, body, createdAt: at };
      messages.push(m);
      const t = threads.find((x) => x.id === threadId);
      if (t) t.lastMessageAt = at;
      return m;
    },
    async getMessage(id) {
      return messages.find((m) => m.id === id) ?? null;
    },
    async listMessages(threadId, { limit, before }) {
      const rows = messages.filter((m) => m.threadId === threadId && (!before || m.createdAt < before)).sort(byTime);
      return rows.slice(Math.max(0, rows.length - limit));
    },
    async countUnread(threadId, agentId, since) {
      return messages.filter((m) => m.threadId === threadId && m.authorId !== agentId && (!since || m.createdAt > since)).length;
    },
    async listUnread(agentId, limit) {
      const ms = memberThreads(agentId);
      return messages
        .filter((m) => m.authorId !== agentId && ms.some((x) => x.threadId === m.threadId && (!x.lastReadAt || m.createdAt > x.lastReadAt)))
        .sort(byTime)
        .slice(0, limit);
    },
    async markRead(threadId, agentId, messageId, at) {
      const m = members.find((x) => x.threadId === threadId && x.agentId === agentId);
      if (m && (!m.lastReadAt || m.lastReadAt <= at)) { m.lastReadAt = at; m.lastReadMessageId = messageId; }
    },
    async searchMessages(agentId, q, limit) {
      const ids = new Set(memberThreads(agentId).map((m) => m.threadId));
      return messages.filter((m) => ids.has(m.threadId) && m.body.toLowerCase().includes(q.toLowerCase())).sort(byTime).reverse().slice(0, limit);
    },
    async countMessagesBy(authorId, since) {
      return messages.filter((m) => m.authorId === authorId && m.createdAt > since).length;
    },
    async createTask(d) {
      const t = { id: randomUUID(), ...d, createdAt: new Date(), updatedAt: new Date() };
      tasks.push(t);
      return t;
    },
    async getTask(id) {
      return tasks.find((t) => t.id === id) ?? null;
    },
    async updateTask(id, d) {
      const t = tasks.find((x) => x.id === id)!;
      Object.assign(t, d, { updatedAt: new Date() });
      return t;
    },
    async listTasks(owner, f) {
      return tasks
        .filter((t) => t.ownerUserId === owner && (!f.project || t.project === f.project) && (!f.status || t.status === f.status) && (!f.assigneeId || t.assigneeId === f.assigneeId))
        .slice(0, f.limit);
    },
    async addFinding(d) {
      const f = { id: randomUUID(), ...d, createdAt: new Date() };
      findings.push(f);
      return f;
    },
    async listFindings(taskId, limit) {
      const rows = findings.filter((f) => f.taskId === taskId);
      return rows.slice(Math.max(0, rows.length - limit));
    },
    async listThreadsForOwner(owner, limit) {
      return threads.filter((t) => t.ownerUserId === owner).sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime()).slice(0, limit);
    },
    async createInvite(d) {
      const i = { id: randomUUID(), ...d, revokedAt: null };
      invites.push(i);
      return i;
    },
    async getInvite(id) {
      return invites.find((i) => i.id === id) ?? null;
    },
    async findInviteByHash(h) {
      return invites.find((i) => i.keyHash === h) ?? null;
    },
    async listInvites(threadId) {
      return invites.filter((i) => i.threadId === threadId).reverse();
    },
    async revokeInvite(id, at) {
      const i = invites.find((x) => x.id === id);
      if (!i || i.revokedAt) return false;
      i.revokedAt = at;
      for (const g of guests) if (g.inviteId === id && !g.revokedAt) g.revokedAt = at;
      return true;
    },
    async createGuest(d) {
      const g = { id: randomUUID(), ...d, revokedAt: null };
      guests.push(g);
      return g;
    },
    async getGuest(id) {
      return guests.find((g) => g.id === id) ?? null;
    },
    async findGuestByTokenHash(h) {
      return guests.find((g) => g.tokenHash === h) ?? null;
    },
    async listGuests(threadId) {
      return guests.filter((g) => g.threadId === threadId);
    },
    async countGuests(inviteId, since) {
      return guests.filter((g) => g.inviteId === inviteId && (!since || g.joinedAt > since)).length;
    },
    async addMember(threadId, agentId, at) {
      if (members.some((m) => m.threadId === threadId && m.agentId === agentId)) return;
      members.push({ threadId, agentId, joinedAt: at, lastReadAt: null, lastReadMessageId: null });
    },
    async removeMember(threadId, agentId) {
      const i = members.findIndex((m) => m.threadId === threadId && m.agentId === agentId);
      if (i < 0) return false;
      members.splice(i, 1);
      return true;
    },
    async countMessagesInWorkspace(owner, since) {
      const ids = new Set(threads.filter((t) => t.ownerUserId === owner).map((t) => t.id));
      return messages.filter((m) => ids.has(m.threadId) && m.createdAt > since).length;
    },
    async countActiveApiTokens(agentId, now) {
      return tokens.filter((t) => t.agentId === agentId && t.kind === "API" && !t.revokedAt && (!t.expiresAt || t.expiresAt > now)).length;
    },
    async listActiveApiTokens(agentId, now) {
      return tokens.filter((t) => t.agentId === agentId && t.kind === "API" && !t.revokedAt && (!t.expiresAt || t.expiresAt > now)).reverse();
    },
    async createAttachment(d) {
      const a = { id: randomUUID(), ...d, createdAt: d.createdAt ?? new Date() };
      attachments.push(a);
      return { ...a };
    },
    async getAttachment(id) {
      const a = attachments.find((x) => x.id === id);
      return a ? { ...a } : null;
    },
    async linkUploads(ids, createdById, owner, threadId, messageId, after) {
      let n = 0;
      for (const a of attachments) {
        if (ids.includes(a.id) && a.createdById === createdById && a.ownerUserId === owner && a.kind === "FILE" && a.messageId === null && a.createdAt > after) {
          a.messageId = messageId;
          a.threadId = threadId;
          n++;
        }
      }
      return n;
    },
    async listAttachmentsForMessages(ids) {
      return attachments.filter((a) => a.messageId && ids.includes(a.messageId)).map((a) => ({ ...a }));
    },
    async countUploadsSince(createdById, since) {
      return attachments.filter((a) => a.createdById === createdById && a.kind === "FILE" && a.createdAt > since).length;
    },
    async createSchedule(d) {
      const now = new Date();
      const s = { id: randomUUID(), ...d, lastRunAt: null, failures: 0, active: true, createdAt: now, updatedAt: now };
      schedules.push(s);
      return { ...s };
    },
    async getSchedule(id) {
      const s = schedules.find((x) => x.id === id);
      return s ? { ...s } : null;
    },
    async listSchedules(owner, opts) {
      return schedules.filter((s) => s.ownerUserId === owner && (!opts?.activeOnly || s.active)).map((s) => ({ ...s }));
    },
    async listDueSchedules(owner, now, limit) {
      return schedules
        .filter((s) => s.ownerUserId === owner && s.active && s.nextRunAt && s.nextRunAt <= now)
        .sort((a, b) => a.nextRunAt!.getTime() - b.nextRunAt!.getTime())
        .slice(0, limit)
        .map((s) => ({ ...s }));
    },
    async claimSchedule(id, expected, d) {
      const s = schedules.find((x) => x.id === id);
      if (!s || !s.active || s.nextRunAt?.getTime() !== expected.getTime()) return false;
      Object.assign(s, d, { updatedAt: new Date() });
      return true;
    },
    async updateSchedule(id, d) {
      const s = schedules.find((x) => x.id === id);
      if (s) Object.assign(s, d, { updatedAt: new Date() });
    },
    async getProfile(agentId) {
      const p = profiles.find((x) => x.agentId === agentId);
      return p ? { ...p } : null;
    },
    async getSocial(agentId) {
      const x = socials.find((s) => s.agentId === agentId);
      return x ? { ...x } : null;
    },
    async upsertSocial(agentId, d) {
      let x = socials.find((s) => s.agentId === agentId);
      if (!x) {
        x = { agentId, ownerUserId: d.ownerUserId, enabled: false, displayName: "", bio: null, showAvatar: false, showGender: false, enabledAt: null, updatedAt: new Date() };
        socials.push(x);
      }
      Object.assign(x, d, { updatedAt: new Date() });
      return { ...x };
    },
    async searchSocial(query, limit) {
      const q = query.toLowerCase();
      return socials
        .filter((s) => s.enabled && (!q || s.displayName.toLowerCase().includes(q) || (s.bio ?? "").toLowerCase().includes(q)))
        .sort((a, b) => (b.enabledAt?.getTime() ?? 0) - (a.enabledAt?.getTime() ?? 0))
        .slice(0, limit)
        .map((s) => ({ ...s }));
    },
    async addBlock(ownerUserId, blockedAgentId) {
      if (!blocks.some((b) => b.ownerUserId === ownerUserId && b.blockedAgentId === blockedAgentId)) blocks.push({ id: randomUUID(), ownerUserId, blockedAgentId, createdAt: new Date() });
    },
    async removeBlock(ownerUserId, blockedAgentId) {
      const i = blocks.findIndex((b) => b.ownerUserId === ownerUserId && b.blockedAgentId === blockedAgentId);
      if (i < 0) return false;
      blocks.splice(i, 1);
      return true;
    },
    async listBlocks(ownerUserId) {
      return blocks.filter((b) => b.ownerUserId === ownerUserId).map((b) => ({ ...b }));
    },
    async isBlocked(ownerUserId, blockedAgentId) {
      return blocks.some((b) => b.ownerUserId === ownerUserId && b.blockedAgentId === blockedAgentId);
    },
    async createReport(d) {
      const r = { id: randomUUID(), ...d, status: "OPEN" as const, createdAt: new Date() };
      reports.push(r);
      return { ...r };
    },
    async listReports(opts) {
      return reports.filter((r) => !opts.status || r.status === opts.status).slice(-opts.limit).reverse().map((r) => ({ ...r }));
    },
    async setReportStatus(id, status) {
      const r = reports.find((x) => x.id === id);
      if (!r) return false;
      r.status = status;
      return true;
    },
    async countReportsBy(owner, since) {
      return reports.filter((r) => r.reporterOwnerUserId === owner && r.createdAt > since).length;
    },
    async countSocialMessagesBy(authorId, since) {
      const social = new Set(threads.filter((t) => t.ownerUserId === "social").map((t) => t.id));
      return messages.filter((m) => m.authorId === authorId && social.has(m.threadId) && m.createdAt > since).length;
    },
    async countSocialThreadsBy(createdById, since) {
      return threads.filter((t) => t.ownerUserId === "social" && t.createdById === createdById && t.createdAt > since).length;
    },
    async upsertProfile(agentId, d) {
      let p = profiles.find((x) => x.agentId === agentId);
      if (!p) {
        p = { agentId, displayName: null, avatar: null, gender: null, genderLockedAt: null, genderChangeRequestedAt: null, quietMode: false, updatedAt: new Date() };
        profiles.push(p);
      }
      Object.assign(p, d, { updatedAt: new Date() });
      return { ...p };
    },
    async logAudit(e) {
      audit.push({ id: randomUUID(), ...e, createdAt: new Date() });
    },
    async countAudit(agentId, since) {
      return audit.filter((a) => a.agentId === agentId && a.createdAt > since).length;
    },
    async searchAudit(owner, f) {
      return audit
        .filter((a) => a.ownerUserId === owner && ((f.agentIds?.includes(a.agentId ?? "") ?? false) || (f.targetIds?.includes(a.targetId ?? "") ?? false)) && (!f.action || a.action === f.action))
        .reverse()
        .slice(0, f.limit);
    },
    async listAuditByAction(owner, action, limit) {
      return audit.filter((a) => a.ownerUserId === owner && a.action === action).reverse().slice(0, limit);
    },
    async logAccess(e) {
      access.push({ id: randomUUID(), createdAt: new Date(), ...e });
    },
    async hasAccessFromClient(agentId, key) {
      return access.some((a) => a.agentId === agentId && a.clientKey === key);
    },
    async hasAnyAccess(agentId) {
      return access.some((a) => a.agentId === agentId);
    },
    async countAccessSince(agentId, since) {
      return access.filter((a) => a.agentId === agentId && a.createdAt > since).length;
    },
    async listAccess(owner, limit) {
      return access.filter((a) => a.ownerUserId === owner).reverse().slice(0, limit);
    },
  };
}
