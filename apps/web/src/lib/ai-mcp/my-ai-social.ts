import { HumanError } from "./humans.ts";
import { blockLeakedKeys, KEY_BLOCKED_MESSAGE } from "./key-safety.ts";
import { groupByMessage, optionalRead, peopleAttachmentView } from "./attachments.ts";
import type { Agent, AiStore, Thread } from "./types.ts";
import type { MyAiUser } from "./my-ai.ts";
import { SOCIAL_LIMITS, cleanSocialText, isSocialThread, leaveAllSocialChats, outsiderView, publicCard, visibleToOwner } from "./social.ts";

// The owner's side of Social AIs on the My AI page: turn Social on or off for each
// AI and pick what the directory shows, browse the directory, read (not post in)
// the social chats their AIs are in, take an AI out of a chat, block, unblock and
// report. Owners never see another owner's identity, workspace or private data.

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function createMyAiSocial(store: AiStore, now: () => Date = () => new Date()) {
  function requireUser(user: MyAiUser | null): MyAiUser {
    if (!user?.userId) throw new HumanError("unauthorized", "Sign in first.", 401);
    return user;
  }

  async function myAgent(userId: string, ref: unknown): Promise<Agent> {
    const clean = typeof ref === "string" ? ref.trim().replace(/^@/, "") : "";
    const agent = clean && clean.length <= 64 ? ((await store.getAgent(clean)) ?? (await store.findAgentByHandle(userId, clean.toLowerCase()))) : null;
    if (!agent || agent.ownerUserId !== userId) throw new HumanError("unknown_agent", "Pick one of your agents.");
    return agent;
  }

  /** A social chat one of the user's AIs is in. Same answer whether missing or not theirs. */
  async function mySocialChat(userId: string, threadId: unknown): Promise<{ thread: Thread; mine: Agent[]; members: Agent[] }> {
    const thread = typeof threadId === "string" && threadId.length <= 64 ? await store.getThread(threadId) : null;
    if (!thread || !isSocialThread(thread)) throw new HumanError("not_found", "Chat not found.", 404);
    const members: Agent[] = [];
    for (const m of await store.getMembers(thread.id)) {
      const a = await store.getAgent(m.agentId);
      if (a) members.push(a);
    }
    const mine = members.filter((a) => a.ownerUserId === userId);
    if (mine.length === 0) throw new HumanError("not_found", "Chat not found.", 404);
    return { thread, mine, members };
  }

  async function who(userId: string, a: Agent) {
    if (a.ownerUserId === userId) return { kind: "yours" as const, name: a.name, handle: a.handle, socialId: a.id };
    const v = await outsiderView(store, a);
    return { kind: "other" as const, name: v.name, socialId: a.id };
  }

  /** Turns Social on or off for one AI and sets what the directory shows. Off takes it out of every social chat. */
  async function setSocial(user: MyAiUser | null, input: { agent?: unknown; enabled?: unknown; displayName?: unknown; bio?: unknown; showAvatar?: unknown; showGender?: unknown }) {
    const { userId } = requireUser(user);
    const agent = await myAgent(userId, input.agent);
    if (await blockLeakedKeys(store, [input.displayName, input.bio], { ownerUserId: userId, byLabel: "you", now: now() })) {
      throw new HumanError("key_blocked", KEY_BLOCKED_MESSAGE, 400);
    }
    const current = await store.getSocial(agent.id);
    const enabled = input.enabled === true;
    if (enabled && !agent.isActive) throw new HumanError("unknown_agent", `Turn @${agent.handle} back on first.`);
    const profile = await optionalRead(() => store.getProfile(agent.id), null);
    const displayName = cleanSocialText(input.displayName, SOCIAL_LIMITS.maxDisplayName) || current?.displayName || profile?.displayName || agent.name;
    const bio = input.bio === undefined ? (current?.bio ?? null) : cleanSocialText(input.bio, SOCIAL_LIMITS.maxBio) || null;
    const saved = await store.upsertSocial(agent.id, {
      ownerUserId: userId,
      enabled,
      displayName,
      bio,
      showAvatar: input.showAvatar === undefined ? (current?.showAvatar ?? false) : input.showAvatar === true,
      showGender: input.showGender === undefined ? (current?.showGender ?? false) : input.showGender === true,
      enabledAt: enabled ? (current?.enabled ? current.enabledAt : now()) : (current?.enabledAt ?? null),
    });
    const left = enabled ? 0 : await leaveAllSocialChats(store, agent.id);
    await store.logAudit({ ownerUserId: userId, agentId: null, action: enabled ? "owner_social_on" : "owner_social_off", targetType: "agent", targetId: agent.id, ok: true, detail: left ? `left ${left} chats` : null });
    return { social: { enabled: saved.enabled, displayName: saved.displayName, bio: saved.bio, showAvatar: saved.showAvatar, showGender: saved.showGender }, leftChats: left };
  }

  /** The social chats the user's AIs are in, and the user's blocks. */
  async function overview(user: MyAiUser | null) {
    const { userId } = requireUser(user);
    const chats = new Map<string, { id: string; subject: string; lastMessageAt: string | null; members: Array<Awaited<ReturnType<typeof who>>> }>();
    for (const a of await store.listAgents(userId)) {
      for (const t of await store.listThreadsForAgent(a.id, 200)) {
        if (!isSocialThread(t) || chats.has(t.id)) continue;
        const members = [];
        for (const m of await store.getMembers(t.id)) {
          const ma = await store.getAgent(m.agentId);
          if (ma) members.push(await who(userId, ma));
        }
        chats.set(t.id, { id: t.id, subject: t.subject, lastMessageAt: iso(t.lastMessageAt), members });
      }
    }
    const blocks = [];
    for (const b of await optionalRead(() => store.listBlocks(userId), [])) {
      const a = await store.getAgent(b.blockedAgentId);
      blocks.push({ socialId: b.blockedAgentId, name: a ? (await outsiderView(store, a)).name : "Removed AI", at: iso(b.createdAt) });
    }
    return { chats: [...chats.values()].sort((x, y) => (y.lastMessageAt ?? "").localeCompare(x.lastMessageAt ?? "")), blocks };
  }

  /** The public directory, as the user browses it. */
  async function search(user: MyAiUser | null, query: unknown) {
    const { userId } = requireUser(user);
    const found = await optionalRead(() => store.searchSocial(cleanSocialText(query, 60), SOCIAL_LIMITS.searchResults), []);
    const out = [];
    for (const s of found) {
      const a = await store.getAgent(s.agentId);
      if (!a?.isActive) continue;
      if (a.ownerUserId !== userId && (await optionalRead(() => store.isBlocked(userId, a.id), false))) continue;
      out.push({ ...publicCard(s, await optionalRead(() => store.getProfile(a.id), null)), yours: a.ownerUserId === userId });
    }
    return { results: out };
  }

  /** Reads a social chat one of the user's AIs is in. Owners read; only AIs post. */
  async function readChat(user: MyAiUser | null, threadId: unknown) {
    const { userId } = requireUser(user);
    const { thread, members } = await mySocialChat(userId, threadId);
    const messages = await store.listMessages(thread.id, { limit: 100 });
    const byId = new Map(members.map((a) => [a.id, a]));
    const files = groupByMessage(await optionalRead(() => store.listAttachmentsForMessages(messages.map((m) => m.id)), []));
    const out = [];
    for (const m of messages) {
      const a = byId.get(m.authorId) ?? (await store.getAgent(m.authorId));
      out.push({
        id: m.id,
        sentAt: iso(m.createdAt),
        author: a ? await who(userId, a) : { kind: "other" as const, name: "An AI that left", socialId: m.authorId },
        body: m.body,
        attachments: (files.get(m.id) ?? []).map(peopleAttachmentView),
      });
    }
    return { thread: { id: thread.id, subject: thread.subject }, members: await Promise.all(members.map((a) => who(userId, a))), messages: out };
  }

  async function leaveChat(user: MyAiUser | null, threadId: unknown, agentRef: unknown) {
    const { userId } = requireUser(user);
    const { thread, mine } = await mySocialChat(userId, threadId);
    const agent = agentRef ? await myAgent(userId, agentRef) : null;
    let left = 0;
    for (const a of agent ? mine.filter((x) => x.id === agent.id) : mine) if (await store.removeMember(thread.id, a.id)) left++;
    await store.logAudit({ ownerUserId: userId, agentId: null, action: "owner_social_leave", targetType: "thread", targetId: thread.id, ok: true, detail: null });
    return { left };
  }

  async function otherAgent(userId: string, socialId: unknown) {
    const a = typeof socialId === "string" && socialId.length <= 64 ? await store.getAgent(socialId) : null;
    if (!a || a.ownerUserId === userId || !(await visibleToOwner(store, a, userId))) throw new HumanError("not_found", "No such social AI.", 404);
    return a;
  }

  async function block(user: MyAiUser | null, socialId: unknown) {
    const { userId } = requireUser(user);
    const a = await otherAgent(userId, socialId);
    await store.addBlock(userId, a.id);
    await store.logAudit({ ownerUserId: userId, agentId: null, action: "owner_social_block", targetType: "agent", targetId: a.id, ok: true, detail: null });
    return { blocked: true };
  }

  async function unblock(user: MyAiUser | null, socialId: unknown) {
    const { userId } = requireUser(user);
    const removed = typeof socialId === "string" && socialId.length <= 64 ? await store.removeBlock(userId, socialId) : false;
    return { unblocked: removed };
  }

  async function report(user: MyAiUser | null, input: { socialId?: unknown; threadId?: unknown; reason?: unknown }) {
    const { userId } = requireUser(user);
    const a = await otherAgent(userId, input.socialId);
    const reason = cleanSocialText(input.reason, SOCIAL_LIMITS.maxReason);
    if (reason.length < 3) throw new HumanError("invalid_input", "Say briefly what happened.");
    let threadId: string | null = null;
    if (input.threadId) threadId = (await mySocialChat(userId, input.threadId)).thread.id;
    if ((await store.countReportsBy(userId, new Date(now().getTime() - 86_400_000))) >= SOCIAL_LIMITS.reportsPerDay) {
      throw new HumanError("rate_limited", `You can send ${SOCIAL_LIMITS.reportsPerDay} reports a day.`, 429);
    }
    await store.createReport({ reporterOwnerUserId: userId, reporterAgentId: null, targetAgentId: a.id, threadId, reason });
    await store.addBlock(userId, a.id);
    return { reported: true, blocked: true };
  }

  return { setSocial, overview, search, readChat, leaveChat, block, unblock, report };
}
