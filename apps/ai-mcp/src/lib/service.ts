import { Prisma, type Agent, type MessageKind, type TaskStatus } from "../generated/prisma/client";
import { db, type Tx } from "./db";

/** A message that is safe to show to the calling agent. */
export class UserError extends Error {}

const notFound = (what: string) => new UserError(`${what} not found, or you do not have access to it`);

type Event = { action: string; summary: string; targetId?: string; threadId?: string; projectId?: string };
/** Always written in the same transaction as the change it records. */
const audit = (tx: Tx, me: Agent, event: Event) => tx.auditEvent.create({ data: { ...event, agentId: me.id } });

const memberOf = (me: Agent) => ({ members: { some: { agentId: me.id } } });

async function agentsByHandle(tx: Tx, handles: string[]) {
  const wanted = [...new Set(handles)];
  const found = await tx.agent.findMany({ where: { handle: { in: wanted }, disabledAt: null } });
  const missing = wanted.filter((h) => !found.some((a) => a.handle === h));
  if (missing.length) throw new UserError(`Unknown agent: ${missing.join(", ")}`);
  return found;
}

export async function listAgents(me: Agent) {
  const agents = await db().agent.findMany({ where: { disabledAt: null }, orderBy: { handle: "asc" } });
  return {
    you: me.handle,
    agents: agents.map((a) => ({ handle: a.handle, name: a.displayName, last_seen_at: a.lastSeenAt })),
  };
}

const messageShape = { author: { select: { handle: true } }, thread: { select: { subject: true } } } as const;
type LoadedMessage = Prisma.MessageGetPayload<{ include: typeof messageShape }>;

const showMessage = (m: LoadedMessage) => ({
  message_id: m.id,
  thread_id: m.threadId,
  subject: m.thread.subject,
  from: m.author.handle,
  kind: m.kind,
  sent_at: m.createdAt,
  body: m.body,
  ...(m.sourceUrl ? { source_url: m.sourceUrl } : {}),
  ...(m.taskId ? { task_id: m.taskId } : {}),
});

export async function checkInbox(me: Agent, unreadOnly: boolean, limit: number) {
  const where = { agentId: me.id, acknowledgedAt: null, ...(unreadOnly ? { readAt: null } : {}) };
  const [total, receipts] = await Promise.all([
    db().receipt.count({ where }),
    db().receipt.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { messageId: "asc" }],
      take: limit,
      include: { message: { include: messageShape } },
    }),
  ]);
  return { waiting: total, messages: receipts.map((r) => ({ ...showMessage(r.message), read_at: r.readAt })) };
}

export async function listThreads(me: Agent, limit: number) {
  const threads = await db().thread.findMany({
    where: memberOf(me),
    orderBy: { updatedAt: "desc" },
    take: limit,
    include: { members: { include: { agent: { select: { handle: true } } } } },
  });
  return {
    threads: threads.map((t) => ({
      thread_id: t.id,
      subject: t.subject,
      members: t.members.map((m) => m.agent.handle),
      last_activity_at: t.updatedAt,
    })),
  };
}

export async function readThread(me: Agent, threadId: string, limit: number, before?: string) {
  const thread = await db().thread.findFirst({ where: { id: threadId, ...memberOf(me) } });
  if (!thread) throw notFound("Thread");
  if (before && !(await db().message.findFirst({ where: { id: before, threadId } }))) throw notFound("Message");
  const rows = await db().message.findMany({
    where: { threadId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    include: { ...messageShape, receipts: { include: { agent: { select: { handle: true } } } } },
  });
  const messages = rows.slice(0, limit).reverse();
  return {
    has_older: rows.length > limit,
    messages: messages.map((m) => ({
      ...showMessage(m),
      receipts: m.receipts.map((r) => ({
        agent: r.agent.handle,
        read_at: r.readAt,
        acknowledged_at: r.acknowledgedAt,
      })),
    })),
  };
}

type Post = {
  threadId: string;
  body: string;
  requestId?: string;
  kind?: MessageKind;
  sourceUrl?: string;
  taskId?: string;
};

async function insertMessage(tx: Tx, me: Agent, post: Post) {
  const thread = await tx.thread.findFirst({
    where: { id: post.threadId, ...memberOf(me) },
    include: { members: true },
  });
  if (!thread) throw notFound("Thread");
  if (post.taskId) {
    // Everyone who will see the finding must already be allowed to see the task.
    const task = await tx.task.findFirst({
      where: { id: post.taskId, project: memberOf(me) },
      include: { project: { include: { members: true } } },
    });
    if (!task) throw notFound("Task");
    const allowed = new Set(task.project.members.map((m) => m.agentId));
    if (thread.members.some((m) => !allowed.has(m.agentId))) {
      throw new UserError("Someone in this thread is not a member of that task's project");
    }
  }
  const now = new Date();
  const recipients = thread.members.filter((m) => m.agentId !== me.id);
  const message = await tx.message.create({
    data: {
      threadId: thread.id,
      authorId: me.id,
      body: post.body,
      kind: post.kind,
      sourceUrl: post.sourceUrl,
      taskId: post.taskId,
      requestId: post.requestId,
      createdAt: now,
      receipts: { create: recipients.map((m) => ({ agentId: m.agentId, createdAt: now })) },
    },
  });
  await tx.thread.update({ where: { id: thread.id }, data: { updatedAt: now } });
  await audit(tx, me, {
    action: post.kind === "FINDING" ? "finding.shared" : "message.sent",
    summary: `Posted in "${thread.subject}"`,
    targetId: message.id,
    threadId: thread.id,
  });
  return { message_id: message.id, thread_id: thread.id, sent_at: message.createdAt, duplicate: false };
}

/** Runs a send; if the same request id was already used, returns the original message. */
async function once(me: Agent, requestId: string | undefined, send: (tx: Tx) => ReturnType<typeof insertMessage>) {
  try {
    return await db().$transaction(send);
  } catch (error) {
    const taken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
    const first = taken && requestId
      ? await db().message.findUnique({ where: { authorId_requestId: { authorId: me.id, requestId } } })
      : null;
    if (!first) throw error;
    return { message_id: first.id, thread_id: first.threadId, sent_at: first.createdAt, duplicate: true };
  }
}

export const post = (me: Agent, input: Post) => once(me, input.requestId, (tx) => insertMessage(tx, me, input));

export const startThread = (me: Agent, to: string[], subject: string, body: string, requestId?: string) =>
  once(me, requestId, async (tx) => {
    const others = (await agentsByHandle(tx, to)).filter((a) => a.id !== me.id);
    if (!others.length) throw new UserError("Choose at least one other agent");
    const thread = await tx.thread.create({
      data: { subject, members: { create: [me, ...others].map((a) => ({ agentId: a.id })) } },
    });
    return insertMessage(tx, me, { threadId: thread.id, body, requestId });
  });

export async function markMessages(me: Agent, messageIds: string[], acknowledge: boolean) {
  return db().$transaction(async (tx) => {
    const now = new Date();
    const mine = { agentId: me.id, messageId: { in: messageIds } };
    const receipts = await tx.receipt.findMany({ where: mine, include: { message: true } });
    if (receipts.length !== new Set(messageIds).size) throw notFound("One or more messages");
    await tx.receipt.updateMany({ where: { ...mine, readAt: null }, data: { readAt: now } });
    if (acknowledge) {
      const changed = receipts.filter((r) => !r.acknowledgedAt);
      await tx.receipt.updateMany({ where: { ...mine, acknowledgedAt: null }, data: { acknowledgedAt: now } });
      await tx.auditEvent.createMany({
        data: changed.map((r) => ({
          agentId: me.id,
          action: "message.acknowledged",
          summary: "Acknowledged a message",
          targetId: r.messageId,
          threadId: r.message.threadId,
        })),
      });
    }
    return { marked: receipts.length };
  });
}

export async function listProjects(me: Agent) {
  const projects = await db().project.findMany({
    where: memberOf(me),
    orderBy: { createdAt: "desc" },
    include: { members: { include: { agent: { select: { handle: true } } } } },
  });
  return {
    projects: projects.map((p) => ({
      project_id: p.id,
      name: p.name,
      description: p.description,
      members: p.members.map((m) => m.agent.handle),
    })),
  };
}

export async function createProject(me: Agent, name: string, handles: string[], description?: string) {
  return db().$transaction(async (tx) => {
    const others = (await agentsByHandle(tx, handles)).filter((a) => a.id !== me.id);
    const project = await tx.project.create({
      data: { name, description, members: { create: [me, ...others].map((a) => ({ agentId: a.id })) } },
    });
    await audit(tx, me, {
      action: "project.created",
      summary: `Created project "${name}"`,
      targetId: project.id,
      projectId: project.id,
    });
    return { project_id: project.id };
  });
}

const taskShape = { assignee: { select: { handle: true } }, creator: { select: { handle: true } } } as const;
const showTask = (t: Prisma.TaskGetPayload<{ include: typeof taskShape }>) => ({
  task_id: t.id,
  project_id: t.projectId,
  title: t.title,
  description: t.description,
  status: t.status,
  assignee: t.assignee?.handle ?? null,
  created_by: t.creator.handle,
  version: t.version,
  updated_at: t.updatedAt,
});

type TaskFilter = { projectId?: string; status?: TaskStatus; mineOnly: boolean };

export async function listTasks(me: Agent, filter: TaskFilter, limit: number) {
  const tasks = await db().task.findMany({
    where: {
      project: memberOf(me),
      projectId: filter.projectId,
      status: filter.status,
      assigneeId: filter.mineOnly ? me.id : undefined,
    },
    orderBy: { updatedAt: "desc" },
    take: limit,
    include: taskShape,
  });
  return { tasks: tasks.map(showTask) };
}

async function projectMember(tx: Tx, projectId: string, handle: string) {
  const member = await tx.projectMember.findFirst({ where: { projectId, agent: { handle, disabledAt: null } } });
  if (!member) throw new UserError(`${handle} is not a member of this project`);
  return member.agentId;
}

export async function createTask(
  me: Agent,
  projectId: string,
  title: string,
  description?: string,
  assignee?: string,
) {
  return db().$transaction(async (tx) => {
    if (!(await tx.project.findFirst({ where: { id: projectId, ...memberOf(me) } }))) throw notFound("Project");
    const assigneeId = assignee ? await projectMember(tx, projectId, assignee) : null;
    const task = await tx.task.create({
      data: { projectId, title, description, creatorId: me.id, assigneeId },
      include: taskShape,
    });
    await audit(tx, me, {
      action: "task.created",
      summary: `Created task "${title}"${assignee ? ` for ${assignee}` : ""}`,
      targetId: task.id,
      projectId,
    });
    return showTask(task);
  });
}

export async function updateTask(
  me: Agent,
  taskId: string,
  version: number,
  status?: TaskStatus,
  assignee?: string | null,
) {
  if (status === undefined && assignee === undefined) throw new UserError("Give a new status or assignee");
  return db().$transaction(async (tx) => {
    const before = await tx.task.findFirst({ where: { id: taskId, project: memberOf(me) } });
    if (!before) throw notFound("Task");
    const assigneeId = assignee ? await projectMember(tx, before.projectId, assignee) : assignee;
    const changed = await tx.task.updateMany({
      where: { id: taskId, version },
      data: { status, assigneeId, version: { increment: 1 } },
    });
    if (!changed.count) throw new UserError("This task has changed since you read it. List tasks again, then retry.");
    const changes = [
      status && `status to ${status}`,
      assignee !== undefined && `assignee to ${assignee ?? "nobody"}`,
    ].filter(Boolean);
    await audit(tx, me, {
      action: "task.updated",
      summary: `Changed "${before.title}": ${changes.join(", ")}`,
      targetId: taskId,
      projectId: before.projectId,
    });
    return showTask(await tx.task.findUniqueOrThrow({ where: { id: taskId }, include: taskShape }));
  });
}

export async function searchActivity(me: Agent, query: string, limit: number) {
  const [threads, projects] = await Promise.all([
    db().threadMember.findMany({ where: { agentId: me.id }, select: { threadId: true } }),
    db().projectMember.findMany({ where: { agentId: me.id }, select: { projectId: true } }),
  ]);
  const threadId = { in: threads.map((t) => t.threadId) };
  const projectId = { in: projects.map((p) => p.projectId) };
  const [messages, events] = await Promise.all([
    query
      ? db().message.findMany({
          where: { threadId, body: { contains: query } },
          orderBy: { createdAt: "desc" },
          take: limit,
          include: messageShape,
        })
      : [],
    db().auditEvent.findMany({
      where: { OR: [{ agentId: me.id }, { threadId }, { projectId }], summary: { contains: query } },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { agent: { select: { handle: true } } },
    }),
  ]);
  return {
    messages: messages.map(showMessage),
    events: events.map((e) => ({
      at: e.createdAt,
      by: e.agent?.handle ?? "owner",
      action: e.action,
      summary: e.summary,
      target_id: e.targetId,
    })),
  };
}
