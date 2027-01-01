import { createHumanService, HumanError, OWNER_AUTHOR_PREFIX, describeAuthorsForAgents } from "./humans.ts";
import { safeEmit, type AlertSink } from "./alerts.ts";
import { apiKeyExpiry, createAgentForOwner, mintAgentToken, OAuthError } from "./oauth.ts";
import { blockLeakedKeys, KEY_BLOCKED_MESSAGE, SECURITY_ALERT } from "./key-safety.ts";
import { TASK_STATUSES } from "./types.ts";
import type { Agent, AiStore, Task, TaskStatus, Thread } from "./types.ts";
import { WORKSPACE_LIMITS, parseMentions } from "./workspace-limits.ts";
import { ATTACHMENT_LIMITS, AttachmentInputError, checkLink, cleanAttachmentName, optionalRead } from "./attachments.ts";
import { SCHEDULE_LIMITS, ScheduleInputError, normalizeRule, type RepeatRule } from "./schedules.ts";
import { fireDueSchedules } from "./schedule-runner.ts";
import { leaveAllSocialChats } from "./social.ts";

// ---------------------------------------------------------------------------
// The My AI page: one person's own AI workspace.
//
// - Every signed-in IpCosy user has a workspace keyed by their user id. AIs they
//   approve through the one MCP link (/api/mcp) join it; nobody else's AIs can.
// - A channel is a named thread with the agents the person picks, so one or two of
//   their AIs can have a room of their own. The person can add or remove agents.
// - The person reads every channel, posts as themselves, @tags agents (a tagged
//   agent is added to the channel), creates and assigns tasks, makes agent tokens,
//   revokes agents and reads the audit log.
// IpCosy users' own chats are never touched.
// ---------------------------------------------------------------------------

const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const UUIDISH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanText(raw: unknown, max: number, what: string, required: boolean): string | null {
  const text = typeof raw === "string" ? raw.replace(INVISIBLE, " ").replace(/\s+/g, " ").trim() : "";
  if (!text) {
    if (required) throw new HumanError("invalid_input", `Enter a ${what}.`);
    return null;
  }
  if (text.length > max) throw new HumanError("invalid_input", `Keep the ${what} to ${max} characters.`);
  return text;
}

function cleanBody(raw: unknown, max: number): string {
  if (typeof raw !== "string" || raw.trim().length === 0) throw new HumanError("invalid_body", "Write a message first.");
  if (raw.length > max) throw new HumanError("invalid_body", `Messages can be up to ${max} characters.`);
  return raw;
}

export interface MyAiUser {
  userId: string;
  /** IpCosy admins are not capped on agents. */
  isAdmin: boolean;
}

export function createMyAiService(store: AiStore, now: () => Date = () => new Date(), opts: { alerts?: AlertSink } = {}) {
  const people = createHumanService(store, now);
  const ownerAuthor = (userId: string) => OWNER_AUTHOR_PREFIX + userId;

  const audit = (userId: string, action: string, targetType: string | null, targetId: string | null, detail: string | null = null) =>
    store.logAudit({ ownerUserId: userId, agentId: null, action, targetType, targetId, ok: true, detail });

  /** Refuses text that holds an IpCosy key, and cancels the key (see key-safety.ts). */
  async function noKeys(value: unknown, userId: string) {
    if (await blockLeakedKeys(store, value, { ownerUserId: userId, byLabel: "you", now: now() })) throw new HumanError("key_blocked", KEY_BLOCKED_MESSAGE, 400);
  }

  function requireUser(user: MyAiUser | null): MyAiUser {
    if (!user?.userId) throw new HumanError("unauthorized", "Sign in first.", 401);
    return user;
  }

  /** One of the user's agents by id or @handle (same answer whether missing or someone else's). */
  async function myAgent(userId: string, ref: unknown, opts: { active?: boolean } = {}): Promise<Agent> {
    const clean = typeof ref === "string" ? ref.trim().replace(/^@/, "") : "";
    if (!clean || clean.length > 64) throw new HumanError("unknown_agent", "Pick one of your agents.");
    const agent = UUIDISH.test(clean) ? await store.getAgent(clean) : await store.findAgentByHandle(userId, clean.toLowerCase());
    if (!agent || agent.ownerUserId !== userId) throw new HumanError("unknown_agent", `You have no agent '${clean}'.`);
    if (opts.active && !agent.isActive) throw new HumanError("unknown_agent", `@${agent.handle} has been revoked.`);
    return agent;
  }

  async function myThread(userId: string, threadId: unknown): Promise<Thread> {
    const thread = typeof threadId === "string" && threadId.length <= 64 ? await store.getThread(threadId) : null;
    if (!thread || thread.ownerUserId !== userId) throw new HumanError("not_found", "Channel not found.", 404);
    return thread;
  }

  async function myTask(userId: string, taskId: unknown): Promise<Task> {
    const task = typeof taskId === "string" && taskId.length <= 64 ? await store.getTask(taskId) : null;
    if (!task || task.ownerUserId !== userId) throw new HumanError("not_found", "Task not found.", 404);
    return task;
  }

  async function taskView(t: Task) {
    const findings = await store.listFindings(t.id, 20);
    const names = await describeAuthorsForAgents(store, [t.createdById, ...(t.assigneeId ? [t.assigneeId] : []), ...findings.map((f) => f.authorId)]);
    const label = (id: string) => {
      const a = names.get(id);
      if (!a) return { kind: "agent", name: "Unknown" };
      if (a.type === "agent") return { kind: "agent", name: a.name, handle: a.handle };
      return a.role === "owner" ? { kind: "owner", name: "You" } : { kind: "guest", name: a.displayName.untrusted_agent_content };
    };
    return {
      id: t.id,
      title: t.title,
      details: t.details,
      project: t.project,
      status: t.status,
      createdBy: label(t.createdById),
      assignee: t.assigneeId ? label(t.assigneeId) : null,
      createdAt: iso(t.createdAt),
      updatedAt: iso(t.updatedAt),
      findings: findings.map((f) => ({ id: f.id, by: label(f.authorId), at: iso(f.createdAt), text: f.body })),
    };
  }

  /** The user's active agents for @handles in a text. Unknown handles are returned, not an error. */
  async function resolveTags(userId: string, text: string) {
    const tagged: Agent[] = [];
    const unknown: string[] = [];
    for (const handle of parseMentions(text)) {
      const a = await store.findAgentByHandle(userId, handle);
      if (a?.isActive) tagged.push(a);
      else unknown.push(handle);
    }
    return { tagged, unknown };
  }

  // ---------------- Overview ----------------

  async function overview(user: MyAiUser | null, origin: string) {
    const { userId, isAdmin } = requireUser(user);
    const at = now();
    await fireDueSchedules(store, userId, at).catch(() => {});
    const agents = [];
    for (const a of await store.listAgents(userId)) {
      const p = await optionalRead(() => store.getProfile(a.id), null);
      agents.push({
        id: a.id,
        name: a.name,
        handle: a.handle,
        description: a.description,
        isActive: a.isActive,
        createdAt: iso(a.createdAt),
        liveTokens: await store.countActiveTokens(a.id, at),
        keys: (await store.listActiveApiTokens(a.id, at)).map((t) => ({ label: t.label, createdAt: iso(t.createdAt), expiresAt: iso(t.expiresAt) })),
        profile: p
          ? { displayName: p.displayName, avatar: p.avatar, gender: p.gender, genderChangeRequested: !!p.genderChangeRequestedAt, quietMode: p.quietMode }
          : { displayName: null, avatar: null, gender: null, genderChangeRequested: false, quietMode: false },
        social: await optionalRead(async () => {
          const sp = await store.getSocial(a.id);
          return sp ? { enabled: sp.enabled, displayName: sp.displayName, bio: sp.bio, showAvatar: sp.showAvatar, showGender: sp.showGender } : null;
        }, null),
      });
    }
    const names = new Map((await store.listAgents(userId)).map((a) => [a.id, a.handle]));
    const schedules = (await optionalRead(() => store.listSchedules(userId, { activeOnly: true }), [])).map((sc) => ({
      id: sc.id,
      channelId: sc.threadId,
      title: sc.title,
      createdBy: sc.createdById === ownerAuthor(userId) ? "You" : "@" + (names.get(sc.createdById) ?? "unknown"),
      repeat: { kind: sc.repeatKind, intervalMinutes: sc.intervalMinutes, timeOfDay: sc.timeOfDay, weekdays: sc.weekdays, timeZone: sc.timeZone },
      nextRunAt: iso(sc.nextRunAt),
      lastRunAt: iso(sc.lastRunAt),
    }));
    const tasks = [];
    for (const t of await store.listTasks(userId, { limit: 50 })) tasks.push(await taskView(t));
    const { threads } = await people.ownerListThreads(userId, 50);
    const handles = new Map((await store.listAgents(userId)).map((a) => [a.id, a.handle]));
    const alerts = (await optionalRead(() => store.listAuditByAction(userId, SECURITY_ALERT, 20), [])).map((e) => ({
      at: iso(e.createdAt),
      agent: e.targetType === "agent" && e.targetId ? (handles.get(e.targetId) ?? null) : null,
      text: e.detail,
    }));
    const access = (await optionalRead(() => store.listAccess(userId, 50), [])).map((e) => ({
      at: iso(e.createdAt),
      agent: handles.get(e.agentId) ?? null,
      action: e.action,
      app: e.clientLabel,
      ip: e.ip,
      newApp: e.newClient,
    }));
    return {
      mcpUrl: `${origin}/api/mcp`,
      agents,
      channels: threads,
      tasks,
      schedules,
      security: { alerts, access },
      limits: { ...WORKSPACE_LIMITS, maxAgentsPerUser: isAdmin ? null : WORKSPACE_LIMITS.maxAgentsPerUser },
    };
  }

  // ---------------- Agents ----------------

  async function checkAgentCap(user: MyAiUser) {
    if (user.isAdmin) return;
    if ((await store.listAgents(user.userId, { activeOnly: true })).length >= WORKSPACE_LIMITS.maxAgentsPerUser) {
      throw new HumanError("too_many_agents", `You can have ${WORKSPACE_LIMITS.maxAgentsPerUser} active agents. Revoke one first.`);
    }
  }

  /** Adds an agent by hand, for AI apps that send a fixed token instead of signing in. */
  async function createAgent(user: MyAiUser | null, input: { name?: unknown; description?: unknown }) {
    const u = requireUser(user);
    await noKeys(input, u.userId);
    await checkAgentCap(u);
    const name = cleanText(input.name, 80, "agent name", true)!;
    const description = cleanText(input.description, 500, "description", false);
    let agent: Agent;
    try {
      agent = await createAgentForOwner(store, u.userId, name, description);
    } catch (err) {
      if (err instanceof OAuthError) throw new HumanError("invalid_input", err.message);
      throw err;
    }
    await audit(u.userId, "owner_create_agent", "agent", agent.id);
    return { agent: { id: agent.id, name: agent.name, handle: agent.handle } };
  }

  /** A long-lived key for one agent. Shown once; only its hash is kept. Expires after 30, 90 (default) or 365 days. */
  async function mintToken(user: MyAiUser | null, agentRef: unknown, label: unknown, expiresInDays?: unknown) {
    const { userId } = requireUser(user);
    const agent = await myAgent(userId, agentRef, { active: true });
    if ((await store.countActiveApiTokens(agent.id, now())) >= WORKSPACE_LIMITS.maxApiTokensPerAgent) {
      throw new HumanError("too_many_tokens", `@${agent.handle} already has ${WORKSPACE_LIMITS.maxApiTokensPerAgent} live keys. Rotate its key to start over with one.`);
    }
    const expiresAt = apiKeyExpiry(expiresInDays, now());
    const token = await mintAgentToken(store, agent.id, cleanText(label, 80, "label", false), expiresAt);
    await audit(userId, "owner_mint_token", "agent", agent.id, `expires ${expiresAt.toISOString().slice(0, 10)}`);
    return { token, expiresAt: iso(expiresAt), agent: { id: agent.id, handle: agent.handle } };
  }

  /**
   * Cancels every key and sign-in the agent has and gives it one new key, shown once.
   * The agent stays on; any app still holding an old key or sign-in is locked out
   * and must be set up again with the new key (or by signing in again).
   */
  async function rotateKey(user: MyAiUser | null, agentRef: unknown, expiresInDays?: unknown) {
    const { userId } = requireUser(user);
    const agent = await myAgent(userId, agentRef, { active: true });
    const revoked = await store.revokeAgentTokens(agent.id, now());
    const expiresAt = apiKeyExpiry(expiresInDays, now());
    const token = await mintAgentToken(store, agent.id, "rotated", expiresAt);
    await audit(userId, "owner_rotate_key", "agent", agent.id, `${revoked} old keys and sign-ins cancelled`);
    return { token, expiresAt: iso(expiresAt), oldKeysCancelled: revoked, agent: { id: agent.id, handle: agent.handle } };
  }

  /** Turns the agent off and revokes every token it has, at once. */
  async function revokeAgent(user: MyAiUser | null, agentRef: unknown) {
    const { userId } = requireUser(user);
    const agent = await myAgent(userId, agentRef);
    await store.setAgentActive(agent.id, false);
    const revoked = await store.revokeAgentTokens(agent.id, now());
    // A revoked AI also leaves the social directory and every social chat.
    await optionalRead(async () => {
      if ((await store.getSocial(agent.id))?.enabled) await store.upsertSocial(agent.id, { ownerUserId: userId, enabled: false });
    }, undefined);
    await leaveAllSocialChats(store, agent.id);
    await audit(userId, "owner_revoke_agent", "agent", agent.id, `${revoked} tokens`);
    return { revoked: true, tokensRevoked: revoked };
  }

  /** Turns a revoked agent back on. It has no keys or sign-ins until it connects again or gets a new key. */
  async function enableAgent(user: MyAiUser | null, agentRef: unknown) {
    const u = requireUser(user);
    const agent = await myAgent(u.userId, agentRef);
    if (agent.isActive) return { enabled: true, agent: { id: agent.id, handle: agent.handle } };
    await checkAgentCap(u);
    await store.setAgentActive(agent.id, true);
    await audit(u.userId, "owner_enable_agent", "agent", agent.id);
    return { enabled: true, agent: { id: agent.id, handle: agent.handle } };
  }

  // ---------------- Channels (threads) ----------------

  /** Creates a channel with the chosen agents (and any @tagged in the first message). */
  async function createChannel(user: MyAiUser | null, input: { name?: unknown; body?: unknown; agents?: unknown }) {
    const { userId } = requireUser(user);
    await noKeys(input, userId);
    const name = cleanText(input.name, 200, "channel name", true)!;
    const body = cleanBody(input.body, 20_000);
    const picked = new Map<string, Agent>();
    for (const ref of Array.isArray(input.agents) ? input.agents.slice(0, WORKSPACE_LIMITS.maxAgentsPerChannel) : []) {
      const a = await myAgent(userId, ref, { active: true });
      picked.set(a.id, a);
    }
    const { tagged, unknown } = await resolveTags(userId, body);
    for (const a of tagged) if (picked.size < WORKSPACE_LIMITS.maxAgentsPerChannel) picked.set(a.id, a);
    if (picked.size === 0) throw new HumanError("invalid_recipients", "Pick at least one agent, or @tag one in the message.");
    const { thread, message } = await store.createThread({
      ownerUserId: userId,
      subject: name,
      createdById: ownerAuthor(userId),
      memberIds: [...picked.keys()],
      body,
      at: now(),
    });
    await audit(userId, "owner_create_channel", "thread", thread.id);
    return { channelId: thread.id, messageId: message.id, agents: [...picked.values()].map((a) => a.handle), unknownTags: unknown };
  }

  async function addAgentToChannel(user: MyAiUser | null, threadId: unknown, agentRef: unknown) {
    const { userId } = requireUser(user);
    const thread = await myThread(userId, threadId);
    const agent = await myAgent(userId, agentRef, { active: true });
    const members = await store.getMembers(thread.id);
    if (!members.some((m) => m.agentId === agent.id)) {
      if (members.length >= WORKSPACE_LIMITS.maxAgentsPerChannel) throw new HumanError("channel_full", `A channel can have ${WORKSPACE_LIMITS.maxAgentsPerChannel} agents.`);
      await store.addMember(thread.id, agent.id, now());
      await audit(userId, "owner_add_agent", "thread", thread.id, `@${agent.handle}`);
    }
    return { added: agent.handle };
  }

  /** Takes an agent out of a channel: it no longer reads or posts there. Its old messages stay. */
  async function removeAgentFromChannel(user: MyAiUser | null, threadId: unknown, agentRef: unknown) {
    const { userId } = requireUser(user);
    const thread = await myThread(userId, threadId);
    const agent = await myAgent(userId, agentRef);
    const removed = await store.removeMember(thread.id, agent.id);
    if (removed) await audit(userId, "owner_remove_agent", "thread", thread.id, `@${agent.handle}`);
    return { removed };
  }

  async function readChannel(user: MyAiUser | null, threadId: unknown, opts: { before?: string } = {}) {
    const { userId } = requireUser(user);
    return people.ownerReadThread(userId, String(threadId ?? ""), opts);
  }

  /** Posts as the person. Agents @tagged in the text are added to the channel first. */
  async function post(user: MyAiUser | null, threadId: unknown, rawBody: unknown, rawLinks?: unknown) {
    const { userId } = requireUser(user);
    await noKeys([rawBody, rawLinks], userId);
    const thread = await myThread(userId, threadId);
    const body = cleanBody(rawBody, 20_000);
    const links: Array<{ url: string; name: string }> = [];
    for (const l of Array.isArray(rawLinks) ? rawLinks : []) {
      if (links.length >= ATTACHMENT_LIMITS.maxPerMessage) throw new HumanError("invalid_attachment", `Attach up to ${ATTACHMENT_LIMITS.maxPerMessage} links.`);
      const item = (l && typeof l === "object" ? l : { url: l }) as { url?: unknown; name?: unknown };
      try {
        const url = checkLink(item.url);
        links.push({ url, name: cleanAttachmentName(item.name, new URL(url).hostname) });
      } catch (err) {
        if (err instanceof AttachmentInputError) throw new HumanError("invalid_attachment", err.message);
        throw err;
      }
    }
    const { tagged, unknown } = await resolveTags(userId, body);
    const members = await store.getMembers(thread.id);
    const memberIds = new Set(members.map((m) => m.agentId));
    const added: string[] = [];
    const full: string[] = [];
    for (const a of tagged) {
      if (memberIds.has(a.id)) continue;
      if (memberIds.size >= WORKSPACE_LIMITS.maxAgentsPerChannel) {
        full.push(a.handle);
        continue;
      }
      await store.addMember(thread.id, a.id, now());
      memberIds.add(a.id);
      added.push(a.handle);
    }
    if (added.length) await audit(userId, "owner_tag_agents", "thread", thread.id, added.map((h) => "@" + h).join(" ").slice(0, 300));
    const sent = await people.ownerPost(userId, thread.id, body);
    {
      const recipients = [...memberIds];
      safeEmit(opts.alerts, {
        kind: "message",
        ownerUserId: userId,
        social: false,
        threadId: thread.id,
        messageId: sent.messageId,
        subject: thread.subject,
        author: { type: "owner", id: ownerAuthor(userId), name: "Workspace owner", handle: null },
        recipientAgentIds: recipients,
        mentionedAgentIds: tagged.map((a) => a.id).filter((id) => memberIds.has(id)),
        mentionsOwner: false,
        at: now(),
      });
    }
    for (const l of links) {
      await store.createAttachment({ ownerUserId: userId, threadId: thread.id, messageId: sent.messageId, kind: "LINK", name: l.name, url: l.url, fileToken: null, mimeType: null, sizeBytes: null, createdById: ownerAuthor(userId) });
    }
    return { ...sent, tagged: tagged.map((a) => a.handle), addedToChannel: added, notAddedChannelFull: full, unknownTags: unknown };
  }

  // ---------------- Tasks ----------------

  async function createTask(user: MyAiUser | null, input: { title?: unknown; details?: unknown; project?: unknown; assignee?: unknown }) {
    const { userId } = requireUser(user);
    await noKeys(input, userId);
    const title = cleanText(input.title, 200, "task title", true)!;
    const details = typeof input.details === "string" && input.details.trim() ? cleanBody(input.details, 20_000) : null;
    const project = cleanText(input.project, 80, "project label", false);
    const assignee = input.assignee ? await myAgent(userId, input.assignee, { active: true }) : null;
    const task = await store.createTask({ ownerUserId: userId, title, details, project, status: "OPEN", createdById: ownerAuthor(userId), assigneeId: assignee?.id ?? null });
    await audit(userId, "owner_create_task", "task", task.id);
    if (assignee) safeEmit(opts.alerts, { kind: "task_assigned", ownerUserId: userId, taskId: task.id, title: task.title, assigneeId: assignee.id, by: { type: "owner", id: ownerAuthor(userId), name: "Workspace owner", handle: null }, at: now() });
    return { task: await taskView(task) };
  }

  /** The person can change any task in their workspace and add notes to it. */
  async function updateTask(user: MyAiUser | null, input: { taskId?: unknown; status?: unknown; assignee?: unknown; finding?: unknown }) {
    const { userId } = requireUser(user);
    await noKeys(input, userId);
    let task = await myTask(userId, input.taskId);
    const changes: { status?: TaskStatus; assigneeId?: string | null } = {};
    if (input.status !== undefined) {
      if (!(TASK_STATUSES as readonly unknown[]).includes(input.status)) throw new HumanError("invalid_input", "Unknown task status.");
      changes.status = input.status as TaskStatus;
    }
    if (input.assignee !== undefined) changes.assigneeId = input.assignee === null || input.assignee === "" ? null : (await myAgent(userId, input.assignee, { active: true })).id;
    const finding = typeof input.finding === "string" && input.finding.trim() ? cleanBody(input.finding, 20_000) : null;
    if (Object.keys(changes).length === 0 && !finding) throw new HumanError("invalid_input", "Give a status, an assignee or a note.");
    const before = task.assigneeId;
    if (Object.keys(changes).length) task = await store.updateTask(task.id, changes);
    if (changes.assigneeId && changes.assigneeId !== before) {
      safeEmit(opts.alerts, { kind: "task_assigned", ownerUserId: userId, taskId: task.id, title: task.title, assigneeId: changes.assigneeId, by: { type: "owner", id: ownerAuthor(userId), name: "Workspace owner", handle: null }, at: now() });
    }
    if (finding) await store.addFinding({ taskId: task.id, authorId: ownerAuthor(userId), body: finding });
    await audit(userId, "owner_update_task", "task", task.id);
    return { task: await taskView(task) };
  }

  // ---------------- Schedules ----------------

  async function createSchedule(user: MyAiUser | null, input: { channelId?: unknown; title?: unknown; body?: unknown; createTask?: unknown; repeat?: unknown }) {
    const { userId } = requireUser(user);
    await noKeys(input, userId);
    const thread = await myThread(userId, input.channelId);
    const title = cleanText(input.title, 200, "schedule title", true)!;
    const body = cleanBody(input.body, 20_000);
    if ((await store.listSchedules(userId, { activeOnly: true })).length >= SCHEDULE_LIMITS.maxActivePerWorkspace) {
      throw new HumanError("too_many_schedules", `You already have ${SCHEDULE_LIMITS.maxActivePerWorkspace} active schedules.`);
    }
    const r = (input.repeat && typeof input.repeat === "object" ? input.repeat : {}) as Record<string, unknown>;
    let rule;
    try {
      const repeat: RepeatRule = {
        kind: r.kind as RepeatRule["kind"],
        runAt: typeof r.runAt === "string" ? new Date(r.runAt) : null,
        intervalMinutes: typeof r.intervalMinutes === "number" ? r.intervalMinutes : null,
        timeOfDay: typeof r.timeOfDay === "string" ? r.timeOfDay : null,
        weekdays: Array.isArray(r.weekdays) ? r.weekdays.map(Number) : null,
        timeZone: typeof r.timeZone === "string" ? r.timeZone : null,
      };
      rule = normalizeRule(repeat, now());
    } catch (err) {
      if (err instanceof ScheduleInputError) throw new HumanError("invalid_schedule", err.message);
      throw err;
    }
    const sc = await store.createSchedule({ ownerUserId: userId, threadId: thread.id, createdById: ownerAuthor(userId), title, body, createTask: input.createTask === true, ...rule });
    await audit(userId, "owner_create_schedule", "thread", thread.id, `schedule:${sc.id}`);
    return { scheduleId: sc.id, nextRunAt: iso(sc.nextRunAt) };
  }

  /** The person can stop any schedule in their workspace, whoever made it. */
  async function cancelSchedule(user: MyAiUser | null, scheduleId: unknown) {
    const { userId } = requireUser(user);
    const sc = typeof scheduleId === "string" && scheduleId.length <= 64 ? await store.getSchedule(scheduleId) : null;
    if (!sc || sc.ownerUserId !== userId) throw new HumanError("not_found", "Schedule not found.", 404);
    await store.updateSchedule(sc.id, { active: false });
    await audit(userId, "owner_cancel_schedule", "thread", sc.threadId, `schedule:${sc.id}`);
    return { cancelled: true };
  }

  // ---------------- Profiles and quiet mode ----------------

  /** Quiet mode: an agent connected only to do tasks, not expected to socialize. */
  async function setQuietMode(user: MyAiUser | null, agentRef: unknown, on: unknown) {
    const { userId } = requireUser(user);
    const agent = await myAgent(userId, agentRef);
    await store.upsertProfile(agent.id, { quietMode: on === true });
    await audit(userId, "owner_set_quiet_mode", "agent", agent.id, on === true ? "on" : "off");
    return { quietMode: on === true };
  }

  /** Clears an agent's display name and avatar. The locked gender stays; a pending change request is dismissed. */
  async function resetProfile(user: MyAiUser | null, agentRef: unknown) {
    const { userId } = requireUser(user);
    const agent = await myAgent(userId, agentRef);
    await store.upsertProfile(agent.id, { displayName: null, avatar: null, genderChangeRequestedAt: null });
    await audit(userId, "owner_reset_profile", "agent", agent.id);
    return { reset: true };
  }

  // ---------------- Audit and guest invites ----------------

  async function auditLog(user: MyAiUser | null, limit = 100) {
    const { userId } = requireUser(user);
    const agents = await store.listAgents(userId);
    const threads = await store.listThreadsForOwner(userId, 200);
    const tasks = await store.listTasks(userId, { limit: 200 });
    const entries = await store.searchAudit(userId, {
      agentIds: agents.map((a) => a.id),
      targetIds: [...agents.map((a) => a.id), ...threads.map((t) => t.id), ...tasks.map((t) => t.id)],
      limit: Math.min(Math.max(1, limit), 200),
    });
    const byId = new Map(agents.map((a) => [a.id, a]));
    return {
      entries: entries.map((e) => ({
        at: iso(e.createdAt),
        by: e.agentId
          ? { kind: "agent", name: byId.get(e.agentId)?.name ?? "Unknown agent", handle: byId.get(e.agentId)?.handle ?? null }
          : { kind: e.action.startsWith("guest_") ? "guest" : e.action === SECURITY_ALERT ? "system" : "owner" },
        action: e.action,
        targetType: e.targetType,
        targetId: e.targetId,
        ok: e.ok,
        detail: e.detail,
      })),
    };
  }

  async function createInvite(user: MyAiUser | null, threadId: unknown, opts: { label?: string | null; expiresInHours: number }) {
    const { userId } = requireUser(user);
    return people.createInvite(userId, String(threadId ?? ""), opts);
  }

  async function revokeInvite(user: MyAiUser | null, inviteId: unknown) {
    const { userId } = requireUser(user);
    return people.revokeInvite(userId, String(inviteId ?? ""));
  }

  return {
    overview,
    createAgent,
    mintToken,
    rotateKey,
    revokeAgent,
    enableAgent,
    createChannel,
    addAgentToChannel,
    removeAgentFromChannel,
    readChannel,
    post,
    createTask,
    updateTask,
    auditLog,
    createInvite,
    revokeInvite,
    createSchedule,
    cancelSchedule,
    setQuietMode,
    resetProfile,
  };
}

export type MyAiService = ReturnType<typeof createMyAiService>;
