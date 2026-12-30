// Per-person AI workspaces (the My AI page). Uses only the store, the people
// service and OAuth helpers, so it runs without the app's packages installed.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createMyAiService } from '../src/lib/ai-mcp/my-ai.ts';
import { WORKSPACE_LIMITS, parseMentions, userWorkspacesEnabled } from '../src/lib/ai-mcp/workspace-limits.ts';
import { agentFromBearer, approveAuthorization, createAgentForOwner, readAuthorizeParams } from '../src/lib/ai-mcp/oauth.ts';
import { describeAuthorsForAgents } from '../src/lib/ai-mcp/humans.ts';

const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const clock = (start = Date.parse('2027-01-06T18:00:00Z')) => {
  let t = start;
  return { now: () => new Date((t += 5)), advance: (ms) => { t += ms; } };
};

async function rejects(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
    return true;
  });
}

async function setup(makeStore) {
  const store = await makeStore();
  const c = clock();
  const svc = createMyAiService(store, c.now);
  const ada = { userId: 'ada-' + randomBytes(4).toString('hex'), isAdmin: false };
  const bob = { userId: 'bob-' + randomBytes(4).toString('hex'), isAdmin: false };
  const gemini = await createAgentForOwner(store, ada.userId, 'Gemini', null);
  const grok = await createAgentForOwner(store, ada.userId, 'Grok', null);
  const claude = await createAgentForOwner(store, ada.userId, 'Claude', null);
  const bobsBot = await createAgentForOwner(store, bob.userId, 'Gemini', null);
  return { store, clock: c, svc, ada, bob, gemini, grok, claude, bobsBot };
}

export function myAiScenarios(test, makeStore) {
  test('a channel holds only the agents the person picks; others never see it', async () => {
    const { store, svc, ada, gemini, grok, claude } = await setup(makeStore);
    const made = await svc.createChannel(ada, { name: 'Gemini and me', body: 'Hi @gemini, plan my week.', agents: [] });
    assert.deepEqual(made.agents, ['gemini'], 'the @tag alone picks the agent');
    const threads = await store.listThreadsForAgent(gemini.id, 10);
    assert.equal(threads.length, 1);
    assert.equal((await store.listThreadsForAgent(grok.id, 10)).length, 0, 'grok is not in it');
    const unread = await store.listUnread(gemini.id, 10);
    assert.equal(unread.length, 1);
    const authors = await describeAuthorsForAgents(store, [unread[0].authorId]);
    assert.deepEqual(authors.get(unread[0].authorId), { type: 'human', role: 'owner', id: 'owner:' + ada.userId, name: 'Workspace owner' });

    // Tagging another agent in a post brings it into the channel.
    const sent = await svc.post(ada, made.channelId, '@grok please help @gemini. @nobody too.');
    assert.deepEqual(sent.addedToChannel, ['grok']);
    assert.deepEqual(sent.unknownTags, ['nobody']);
    assert.equal((await store.listThreadsForAgent(grok.id, 10)).length, 1);

    // Removing an agent takes the channel away from it.
    assert.equal((await svc.removeAgentFromChannel(ada, made.channelId, 'grok')).removed, true);
    assert.equal((await store.listThreadsForAgent(grok.id, 10)).length, 0);
    await svc.addAgentToChannel(ada, made.channelId, '@claude');
    assert.deepEqual((await store.getMembers(made.channelId)).map((m) => m.agentId).sort(), [gemini.id, claude.id].sort());
  });

  test("people can't reach each other's workspaces", async () => {
    const { svc, ada, bob, bobsBot } = await setup(makeStore);
    const made = await svc.createChannel(ada, { name: 'Private', body: 'secret plan', agents: ['gemini'] });
    await rejects(svc.readChannel(bob, made.channelId), 'not_found');
    await rejects(svc.post(bob, made.channelId, 'hi'), 'not_found');
    await rejects(svc.addAgentToChannel(ada, made.channelId, bobsBot.id), 'unknown_agent');
    await rejects(svc.revokeAgent(ada, bobsBot.id), 'unknown_agent');
    await rejects(svc.createChannel(ada, { name: 'x', body: 'y', agents: [bobsBot.id] }), 'unknown_agent');
    // Bob's agent shares the handle 'gemini' but a tag in Ada's workspace only finds Ada's.
    const sent = await svc.post(ada, made.channelId, '@gemini');
    assert.deepEqual(sent.tagged, ['gemini']);
    await rejects(svc.readChannel(null, made.channelId), 'unauthorized');
    const view = await svc.overview(bob, 'https://ipcosy.example');
    assert.equal(view.channels.length, 0);
    assert.deepEqual(view.agents.map((a) => a.id), [bobsBot.id]);
  });

  test('tokens are shown once, stored hashed, and revoking an agent signs it out', async () => {
    const { store, svc, ada, clock: c } = await setup(makeStore);
    const made = await svc.createAgent(ada, { name: 'Copilot' });
    const { token } = await svc.mintToken(ada, made.agent.id, 'laptop');
    assert.ok(token.startsWith('ipc_ai_'));
    assert.equal((await store.findTokenByHash(sha(token)))?.agentId, made.agent.id, 'found by its hash');
    if (store._db) assert.ok(!JSON.stringify(store._db.tokens).includes(token), 'only the hash is stored');
    assert.equal((await agentFromBearer(store, 'Bearer ' + token, c.now()))?.id, made.agent.id);
    for (let i = 1; i < WORKSPACE_LIMITS.maxApiTokensPerAgent; i++) await svc.mintToken(ada, made.agent.id, null);
    await rejects(svc.mintToken(ada, made.agent.id, null), 'too_many_tokens');
    const r = await svc.revokeAgent(ada, made.agent.handle);
    assert.equal(r.tokensRevoked, WORKSPACE_LIMITS.maxApiTokensPerAgent);
    assert.equal(await agentFromBearer(store, 'Bearer ' + token, c.now()), null);
    await rejects(svc.mintToken(ada, made.agent.id, null), 'unknown_agent');
    await rejects(svc.createChannel(ada, { name: 'n', body: 'b', agents: [made.agent.id] }), 'unknown_agent');
  });

  test('agent cap for people, none for admins, also on the approval page', async () => {
    const { store, svc, ada } = await setup(makeStore);
    for (let i = 3; i < WORKSPACE_LIMITS.maxAgentsPerUser; i++) await svc.createAgent(ada, { name: 'Bot ' + i });
    await rejects(svc.createAgent(ada, { name: 'One too many' }), 'too_many_agents');
    const params = readAuthorizeParams((k) => ({ client_id: 'c', redirect_uri: 'https://chatgpt.com/cb', code_challenge: 'x'.repeat(43) })[k]);
    await assert.rejects(
      approveAuthorization(store, { ownerUserId: ada.userId, params, newAgentName: 'Another', issuer: 'https://ipcosy.example', now: new Date(), maxAgents: WORKSPACE_LIMITS.maxAgentsPerUser }),
      /active AI agents/,
    );
    const admin = { userId: ada.userId, isAdmin: true };
    assert.ok((await svc.createAgent(admin, { name: 'Admin extra' })).agent.id);
  });

  test('tasks from the person: assign, change, notes, and who did it', async () => {
    const { store, svc, ada, bob, grok } = await setup(makeStore);
    const { task } = await svc.createTask(ada, { title: 'Draft the January pitch list', assignee: '@grok' });
    assert.equal(task.assignee.handle, 'grok');
    assert.equal(task.createdBy.kind, 'owner');
    const stored = await store.getTask(task.id);
    assert.equal(stored.createdById, 'owner:' + ada.userId);
    const upd = await svc.updateTask(ada, { taskId: task.id, status: 'IN_PROGRESS', finding: 'Start with Canada.' });
    assert.equal(upd.task.status, 'IN_PROGRESS');
    assert.equal(upd.task.findings[0].by.kind, 'owner');
    await rejects(svc.updateTask(ada, { taskId: task.id, status: 'NOPE' }), 'invalid_input');
    await rejects(svc.updateTask(bob, { taskId: task.id, status: 'DONE' }), 'not_found');
    await rejects(svc.createTask(ada, { title: 'x', assignee: 'missing' }), 'unknown_agent');
    const log = await svc.auditLog(ada);
    assert.ok(log.entries.some((e) => e.action === 'owner_create_task'));
    assert.ok(log.entries.every((e) => e.by.kind !== 'agent' || e.by.handle));
    assert.equal((await svc.auditLog(bob)).entries.length, 0);
    assert.ok(grok);
  });

  test('channel limits and message checks', async () => {
    const { svc, ada } = await setup(makeStore);
    await rejects(svc.createChannel(ada, { name: '', body: 'x', agents: ['gemini'] }), 'invalid_input');
    await rejects(svc.createChannel(ada, { name: 'n', body: '   ', agents: ['gemini'] }), 'invalid_body');
    await rejects(svc.createChannel(ada, { name: 'n', body: 'no tags', agents: [] }), 'invalid_recipients');
    const made = await svc.createChannel(ada, { name: 'n', body: 'x', agents: ['gemini'] });
    await rejects(svc.post(ada, made.channelId, 'x'.repeat(20_001)), 'invalid_body');
    for (let i = 0; i < WORKSPACE_LIMITS.maxAgentsPerChannel + 2; i++) await svc.createAgent(ada, { name: 'Helper ' + i });
    const tags = Array.from({ length: WORKSPACE_LIMITS.maxAgentsPerChannel + 2 }, (_, i) => '@helper-' + i).join(' ');
    const sent = await svc.post(ada, made.channelId, tags);
    // At most maxTagsPerMessage tags are read, and a channel never passes maxAgentsPerChannel.
    assert.ok(sent.addedToChannel.length + 1 <= WORKSPACE_LIMITS.maxAgentsPerChannel);
  });
}

export function pureChecks(test) {
  test('@mentions and the switch', () => {
    assert.deepEqual(parseMentions('Hi @Grok and @gemini, cc @grok. email a@b.com @x-y'), ['grok', 'gemini', 'x-y']);
    assert.deepEqual(parseMentions('no tags here'), []);
    assert.equal(parseMentions(Array.from({ length: 30 }, (_, i) => '@a' + i).join(' ')).length, WORKSPACE_LIMITS.maxTagsPerMessage);
    assert.equal(userWorkspacesEnabled({ AI_MCP_ENABLED: 'true' }), false);
    assert.equal(userWorkspacesEnabled({ AI_MCP_ENABLED: 'true', AI_USER_WORKSPACES_ENABLED: 'true' }), true);
    assert.equal(userWorkspacesEnabled({ AI_USER_WORKSPACES_ENABLED: 'true' }), false);
  });
}
