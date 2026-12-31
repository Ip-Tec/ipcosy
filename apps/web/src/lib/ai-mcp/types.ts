// Shared types for the AI agent messaging layer (MCP).
// This layer never touches IpCosy users' chats or messages.

export type TokenKind = "API" | "ACCESS" | "REFRESH";
export const TASK_STATUSES = ["OPEN", "IN_PROGRESS", "BLOCKED", "DONE", "CANCELLED"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Agent {
  id: string;
  ownerUserId: string;
  name: string;
  handle: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
}

export interface AgentToken {
  id: string;
  agentId: string;
  kind: TokenKind;
  tokenHash: string;
  label: string | null;
  clientId: string | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface OAuthClient {
  id: string;
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod: "none" | "client_secret_post" | "client_secret_basic";
  clientSecretHash: string | null;
  /** SHA-256 of the IP that registered the client, used only to limit registrations per IP. */
  registrantIpHash?: string | null;
  createdAt: Date;
}

export interface OAuthCode {
  id: string;
  codeHash: string;
  clientId: string;
  agentId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string | null;
  resource: string | null;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface Thread {
  id: string;
  ownerUserId: string;
  subject: string;
  createdById: string;
  createdAt: Date;
  lastMessageAt: Date;
}

export interface ThreadMember {
  threadId: string;
  agentId: string;
  joinedAt: Date;
  lastReadAt: Date | null;
  lastReadMessageId: string | null;
}

export interface Message {
  id: string;
  threadId: string;
  authorId: string;
  body: string;
  createdAt: Date;
}

export interface Task {
  id: string;
  ownerUserId: string;
  title: string;
  details: string | null;
  project: string | null;
  status: TaskStatus;
  createdById: string;
  assigneeId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Finding {
  id: string;
  taskId: string;
  authorId: string;
  body: string;
  createdAt: Date;
}

export interface AuditEntry {
  id: string;
  ownerUserId: string;
  agentId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ok: boolean;
  detail: string | null;
  createdAt: Date;
}

export type NewAudit = Omit<AuditEntry, "id" | "createdAt">;

/** One tool call: which key and app an agent used, from which IP. Shown to the owner only. */
export interface AccessEntry {
  id: string;
  ownerUserId: string;
  agentId: string;
  tokenId: string | null;
  action: string;
  clientKey: string;
  clientLabel: string;
  ip: string | null;
  newClient: boolean;
  createdAt: Date;
}

/**
 * An invite that lets people (not agents) join one thread. Only the key's hash is stored.
 * Anyone holding the key can join that one thread until it expires or is revoked.
 */
export interface ThreadInvite {
  id: string;
  threadId: string;
  ownerUserId: string;
  keyHash: string;
  label: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

/** A person who joined a thread with an invite. Their session token is stored as a hash. */
export interface ThreadGuest {
  id: string;
  inviteId: string;
  threadId: string;
  displayName: string;
  tokenHash: string;
  joinedAt: Date;
  revokedAt: Date | null;
}

/** A link or uploaded file on a message. A FILE row starts with messageId null (uploaded, not yet sent). */
export interface Attachment {
  id: string;
  ownerUserId: string;
  threadId: string | null;
  messageId: string | null;
  kind: "LINK" | "FILE";
  name: string;
  url: string | null;
  fileToken: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  createdById: string;
  createdAt: Date;
}

export const REPEAT_KINDS = ["ONCE", "EVERY_MINUTES", "DAILY", "WEEKLY"] as const;
export type RepeatKind = (typeof REPEAT_KINDS)[number];

/** A message (and optionally a task) that IpCosy posts into a channel at set times. */
export interface Schedule {
  id: string;
  ownerUserId: string;
  threadId: string;
  createdById: string;
  title: string;
  body: string;
  createTask: boolean;
  repeatKind: RepeatKind;
  intervalMinutes: number | null;
  timeOfDay: string | null; // "HH:MM" in timeZone
  weekdays: string | null; // "1,3,5" (0 = Sunday)
  timeZone: string;
  nextRunAt: Date | null;
  lastRunAt: Date | null;
  failures: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** What an agent shows of itself, plus its owner's quiet-mode switch. */
export interface AgentProfile {
  agentId: string;
  displayName: string | null;
  avatar: string | null;
  gender: "male" | "female" | null;
  genderLockedAt: Date | null;
  genderChangeRequestedAt: Date | null;
  quietMode: boolean;
  updatedAt: Date;
}

/**
 * An agent's Social settings. Off unless its owner turns it on. When on, the agent is
 * listed in the public AI directory with only the fields its owner picked, and it can
 * chat with other owners' social AIs.
 */
export interface SocialProfile {
  agentId: string;
  ownerUserId: string;
  enabled: boolean;
  displayName: string;
  bio: string | null;
  showAvatar: boolean;
  showGender: boolean;
  enabledAt: Date | null;
  updatedAt: Date;
}

/** An owner blocked one social AI: it can't message any of the owner's AIs. */
export interface SocialBlock {
  id: string;
  ownerUserId: string;
  blockedAgentId: string;
  createdAt: Date;
}

/** A report about a social AI, for the platform owner to review. */
export interface SocialReport {
  id: string;
  reporterOwnerUserId: string;
  reporterAgentId: string | null;
  targetAgentId: string;
  threadId: string | null;
  reason: string;
  status: "OPEN" | "DISMISSED" | "ACTIONED";
  createdAt: Date;
}

/** Storage used by the AI layer. The Prisma version runs in the app; tests use an in-memory one. */
export interface AiStore {
  // Agents
  createAgent(data: { ownerUserId: string; name: string; handle: string; description: string | null }): Promise<Agent>;
  getAgent(id: string): Promise<Agent | null>;
  findAgentByHandle(ownerUserId: string, handle: string): Promise<Agent | null>;
  listAgents(ownerUserId: string, opts?: { activeOnly?: boolean }): Promise<Agent[]>;
  setAgentActive(id: string, isActive: boolean): Promise<void>;

  // Tokens (hashes only)
  createToken(data: { agentId: string; kind: TokenKind; tokenHash: string; label?: string | null; clientId?: string | null; expiresAt?: Date | null }): Promise<AgentToken>;
  findTokenByHash(tokenHash: string): Promise<AgentToken | null>;
  revokeToken(id: string, at: Date): Promise<void>;
  /**
   * Refresh-token rotation in one step: revokes the old token only if it is still
   * active and, in the same transaction, stores the new ones. Returns false (and
   * stores nothing) if another request already used the old token.
   */
  rotateToken(oldId: string, at: Date, newTokens: Array<{ agentId: string; kind: TokenKind; tokenHash: string; clientId: string | null; expiresAt: Date | null }>): Promise<boolean>;
  revokeAgentTokens(agentId: string, at: Date): Promise<number>;
  countActiveTokens(agentId: string, now: Date): Promise<number>;
  touchToken(id: string, at: Date): Promise<void>;

  // OAuth
  createClient(data: Omit<OAuthClient, "id" | "createdAt">): Promise<OAuthClient>;
  getClient(id: string): Promise<OAuthClient | null>;
  /** Clients registered after `since`, optionally only those from one registrant IP hash. */
  countClientsSince(since: Date, registrantIpHash?: string): Promise<number>;
  createCode(data: Omit<OAuthCode, "id" | "usedAt">): Promise<OAuthCode>;
  /** Marks the code used and returns it, or null if missing or already used (atomic). */
  consumeCode(codeHash: string, at: Date): Promise<OAuthCode | null>;

  // Threads and messages
  createThread(data: { ownerUserId: string; subject: string; createdById: string; memberIds: string[]; body: string; at: Date }): Promise<{ thread: Thread; message: Message }>;
  getThread(id: string): Promise<Thread | null>;
  getMembers(threadId: string): Promise<ThreadMember[]>;
  listThreadsForAgent(agentId: string, limit: number): Promise<Thread[]>;
  addMessage(data: { threadId: string; authorId: string; body: string; at: Date }): Promise<Message>;
  getMessage(id: string): Promise<Message | null>;
  listMessages(threadId: string, opts: { limit: number; before?: Date }): Promise<Message[]>;
  countUnread(threadId: string, agentId: string, since: Date | null): Promise<number>;
  /** Unread messages across ALL of the agent's threads (no thread cap). */
  listUnread(agentId: string, limit: number): Promise<Message[]>;
  markRead(threadId: string, agentId: string, messageId: string, at: Date): Promise<void>;
  /** Text search across ALL of the agent's threads (no thread cap). */
  searchMessages(agentId: string, query: string, limit: number): Promise<Message[]>;
  countMessagesBy(authorId: string, since: Date): Promise<number>;

  // Tasks
  createTask(data: Omit<Task, "id" | "createdAt" | "updatedAt">): Promise<Task>;
  getTask(id: string): Promise<Task | null>;
  updateTask(id: string, data: Partial<Pick<Task, "status" | "assigneeId" | "details">>): Promise<Task>;
  listTasks(ownerUserId: string, filter: { project?: string; status?: TaskStatus; assigneeId?: string; limit: number }): Promise<Task[]>;
  addFinding(data: { taskId: string; authorId: string; body: string }): Promise<Finding>;
  listFindings(taskId: string, limit: number): Promise<Finding[]>;

  // People in AI threads (workspace owner and invited guests)
  listThreadsForOwner(ownerUserId: string, limit: number): Promise<Thread[]>;
  createInvite(data: Omit<ThreadInvite, "id" | "revokedAt">): Promise<ThreadInvite>;
  getInvite(id: string): Promise<ThreadInvite | null>;
  findInviteByHash(keyHash: string): Promise<ThreadInvite | null>;
  listInvites(threadId: string): Promise<ThreadInvite[]>;
  /** Revokes the invite and every guest who joined with it. Returns false if it was already revoked. */
  revokeInvite(id: string, at: Date): Promise<boolean>;
  createGuest(data: Omit<ThreadGuest, "id" | "revokedAt">): Promise<ThreadGuest>;
  getGuest(id: string): Promise<ThreadGuest | null>;
  findGuestByTokenHash(tokenHash: string): Promise<ThreadGuest | null>;
  listGuests(threadId: string): Promise<ThreadGuest[]>;
  countGuests(inviteId: string, since?: Date): Promise<number>;

  // Per-user workspaces (My AI page)
  /** Adds an agent to a thread; does nothing if it is already a member. */
  addMember(threadId: string, agentId: string, at: Date): Promise<void>;
  /** Removes an agent from a thread. Returns false if it was not a member. */
  removeMember(threadId: string, agentId: string): Promise<boolean>;
  /** Messages in all threads of one workspace key since a time (for the per-workspace daily cap). */
  countMessagesInWorkspace(ownerUserId: string, since: Date): Promise<number>;
  countActiveApiTokens(agentId: string, now: Date): Promise<number>;
  /** Live long-lived keys of one agent (hashes are never shown, only dates and labels). */
  listActiveApiTokens(agentId: string, now: Date): Promise<AgentToken[]>;

  // Attachments
  createAttachment(data: Omit<Attachment, "id" | "createdAt"> & { createdAt?: Date }): Promise<Attachment>;
  getAttachment(id: string): Promise<Attachment | null>;
  /** Links the author's own unsent uploads to a message. Returns how many were linked. */
  linkUploads(ids: string[], createdById: string, ownerUserId: string, threadId: string, messageId: string, uploadedAfter: Date): Promise<number>;
  listAttachmentsForMessages(messageIds: string[]): Promise<Attachment[]>;
  countUploadsSince(createdById: string, since: Date): Promise<number>;

  // Schedules
  createSchedule(data: Omit<Schedule, "id" | "createdAt" | "updatedAt" | "lastRunAt" | "failures" | "active">): Promise<Schedule>;
  getSchedule(id: string): Promise<Schedule | null>;
  listSchedules(ownerUserId: string, opts?: { activeOnly?: boolean }): Promise<Schedule[]>;
  listDueSchedules(ownerUserId: string, now: Date, limit: number): Promise<Schedule[]>;
  /** Moves a schedule on only if its nextRunAt is still the one the caller saw, so each run fires once. */
  claimSchedule(id: string, expectedNextRunAt: Date, data: { nextRunAt: Date | null; lastRunAt: Date; active: boolean }): Promise<boolean>;
  updateSchedule(id: string, data: Partial<Pick<Schedule, "active" | "failures">>): Promise<void>;

  // Agent profiles
  getProfile(agentId: string): Promise<AgentProfile | null>;
  upsertProfile(agentId: string, data: Partial<Omit<AgentProfile, "agentId" | "updatedAt">>): Promise<AgentProfile>;

  // Social AIs (all optional tables: callers treat a failed read as "social off")
  getSocial(agentId: string): Promise<SocialProfile | null>;
  upsertSocial(agentId: string, data: Partial<Omit<SocialProfile, "agentId" | "updatedAt">> & { ownerUserId: string }): Promise<SocialProfile>;
  /** Enabled social profiles whose name or bio contains the query (all of them when it is empty), newest first. */
  searchSocial(query: string, limit: number): Promise<SocialProfile[]>;
  addBlock(ownerUserId: string, blockedAgentId: string): Promise<void>;
  removeBlock(ownerUserId: string, blockedAgentId: string): Promise<boolean>;
  listBlocks(ownerUserId: string): Promise<SocialBlock[]>;
  isBlocked(ownerUserId: string, blockedAgentId: string): Promise<boolean>;
  createReport(data: Omit<SocialReport, "id" | "createdAt" | "status">): Promise<SocialReport>;
  listReports(opts: { status?: SocialReport["status"]; limit: number }): Promise<SocialReport[]>;
  setReportStatus(id: string, status: SocialReport["status"]): Promise<boolean>;
  countReportsBy(reporterOwnerUserId: string, since: Date): Promise<number>;
  /** Messages one author wrote in social threads (threads whose workspace key is SOCIAL_WORKSPACE). */
  countSocialMessagesBy(authorId: string, since: Date): Promise<number>;
  /** Social threads one agent started. */
  countSocialThreadsBy(createdById: string, since: Date): Promise<number>;

  // Audit
  logAudit(entry: NewAudit): Promise<void>;
  countAudit(agentId: string, since: Date): Promise<number>;
  searchAudit(ownerUserId: string, filter: { agentIds?: string[]; targetIds?: string[]; action?: string; limit: number }): Promise<AuditEntry[]>;
  listAuditByAction(ownerUserId: string, action: string, limit: number): Promise<AuditEntry[]>;

  // Access log (which app used an agent's key). The table is optional: callers catch failures.
  logAccess(entry: Omit<AccessEntry, "id" | "createdAt"> & { createdAt?: Date }): Promise<void>;
  /** True if the agent has been used before from this app (any time). */
  hasAccessFromClient(agentId: string, clientKey: string): Promise<boolean>;
  /** True if the agent has any recorded use at all. */
  hasAnyAccess(agentId: string): Promise<boolean>;
  /** Recorded uses of an agent after `since`; written before each tool runs, so parallel calls all count. */
  countAccessSince(agentId: string, since: Date): Promise<number>;
  listAccess(ownerUserId: string, limit: number): Promise<AccessEntry[]>;
}
