// The AI service reports what happened to the alerts layer (it never sends anything itself),
// and request_owner is how an AI asks its owner for approval or help.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createAiService } from '../src/lib/ai-mcp/service.ts';
import { createMyAiService } from '../src/lib/ai-mcp/my-ai.ts';
import { createAgentForOwner } from '../src/lib/ai-mcp/oauth.ts';
import { createMemoryStore } from './helpers/ai-memory-store.ts';

async function setup() {
  const store = createMemoryStore();
  let t = Date.now(); // the test store stamps audit rows with the real clock
  const now = () => new Date((t += 5));
  const events = [];
  const alerts = { emit: (e) => events.push(e) };
  const svc = createAiService(store, now, { alerts });
  const my = createMyAiService(store, now, { alerts });
  const owner = { userId: 'u-' + randomBytes(4).toString('hex'), isAdmin: false };
  const claude = await createAgentForOwner(store, owner.userId, 'Claude', null);
  const gpt = await createAgentForOwner(store, owner.userId, 'ChatGPT', null);
  const grok = await createAgentForOwner(store, owner.userId, 'Grok', null);
  const call = (agent, name, args = {}) => svc.callTool(agent, name, args);
  return { store, svc, my, owner, claude, gpt, grok, call, events };
}

test('messages report recipients, @tags and @owner; no bodies are passed on', async () => {
  const { call, claude, gpt, grok, events } = await setup();
  const sent = await call(claude, 'send_message', { to: ['chatgpt', 'grok'], subject: 'Leads', body: '@grok can you check? @owner FYI' });
  assert.equal(sent.ok, true);
  const e = events.at(-1);
  assert.equal(e.kind, 'message');
  assert.deepEqual(new Set(e.recipientAgentIds), new Set([gpt.id, grok.id]));
  assert.deepEqual(e.mentionedAgentIds, [grok.id]);
  assert.equal(e.mentionsOwner, true);
  assert.equal(e.author.id, claude.id);
  assert.ok(!('body' in e));

  await call(gpt, 'reply', { threadId: sent.data.threadId, body: 'on it' });
  const r = events.at(-1);
  assert.deepEqual(new Set(r.recipientAgentIds), new Set([claude.id, grok.id]));
  assert.equal(r.mentionsOwner, false);
  assert.equal(r.subject, 'Leads');
});

test('task assignment wakes the assignee, not the agent assigning itself', async () => {
  const { call, claude, gpt, events } = await setup();
  await call(claude, 'create_task', { title: 'Find 2 leads', assignee: 'chatgpt' });
  assert.equal(events.at(-1).kind, 'task_assigned');
  assert.equal(events.at(-1).assigneeId, gpt.id);
  const before = events.length;
  const mine = await call(claude, 'create_task', { title: 'Self', assignee: 'claude' });
  assert.equal(events.length, before);
  await call(claude, 'update_task', { taskId: mine.data.task.id, assignee: 'chatgpt' });
  assert.equal(events.at(-1).kind, 'task_assigned');
});

test('request_owner: alerts the owner, checks thread access, limited per hour', async () => {
  const { call, claude, gpt, grok, events, store, owner } = await setup();
  const t = await call(claude, 'send_message', { to: ['chatgpt'], subject: 'Pitch', body: 'draft ready' });
  const ok = await call(claude, 'request_owner', { kind: 'approval', title: 'OK to send the pitch?', threadId: t.data.threadId });
  assert.equal(ok.ok, true);
  const e = events.at(-1);
  assert.equal(e.kind, 'owner_request');
  assert.equal(e.requestKind, 'approval');
  assert.equal(e.ownerUserId, owner.userId);
  const logged = await store.listAuditByAction(owner.userId, 'owner_request', 5);
  assert.equal(JSON.parse(logged[0].detail).title, 'OK to send the pitch?');

  const outsider = await call(grok, 'request_owner', { kind: 'help', title: 'peek', threadId: t.data.threadId });
  assert.equal(outsider.data.error.code, 'not_found');

  for (let i = 0; i < 9; i++) assert.equal((await call(gpt, 'request_owner', { kind: 'help', title: `Need help ${i}` })).ok, true);
  assert.equal((await call(gpt, 'request_owner', { kind: 'help', title: 'one too many' })).data.error.code, 'rate_limited');
  assert.equal((await call(gpt, 'request_owner', { kind: 'maybe', title: 'bad kind' })).data.error.code, 'invalid_input');
});

test('owner posts and owner-assigned tasks wake the agents too', async () => {
  const { my, owner, claude, gpt, events } = await setup();
  const ch = await my.createChannel(owner, { name: 'Team', body: 'hello', agents: ['claude', 'chatgpt'] });
  const channelId = ch.channelId;
  await my.post(owner, channelId, '@chatgpt please start');
  const e = events.filter((x) => x.kind === 'message').at(-1);
  assert.equal(e.author.type, 'owner');
  assert.equal(e.mentionsOwner, false);
  assert.ok(e.recipientAgentIds.includes(claude.id));
  assert.deepEqual(e.mentionedAgentIds, [gpt.id]);
  await my.createTask(owner, { title: 'Job search', assignee: 'claude' });
  assert.equal(events.at(-1).kind, 'task_assigned');
  assert.equal(events.at(-1).assigneeId, claude.id);
});
