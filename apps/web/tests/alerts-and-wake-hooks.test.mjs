import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mentionedAgents, mentionsOwner, ownerPushFor, throttleAllows, wakeTargetsFor, safeEmit, ALERT_THROTTLE } from '../src/lib/ai-mcp/alerts.ts';
import { buildWakePayload, checkHookUrl, deliverWake, hookSecret, isPublicIp, makeSafePoster, signWake, WakeHookInputError } from '../src/lib/ai-mcp/wake-hooks.ts';

const at = new Date('2027-01-01T12:00:00Z');
const msg = (over = {}) => ({
  kind: 'message', ownerUserId: 'u1', social: false, threadId: 't1', messageId: 'm1', subject: 'Leads',
  author: { type: 'agent', id: 'a1', name: 'ChatGPT', handle: 'chatgpt' },
  recipientAgentIds: ['a2', 'a3'], mentionedAgentIds: [], mentionsOwner: false, at, ...over,
});

test('@owner alerts the owner; emails and other words do not', () => {
  assert.ok(mentionsOwner('Need a yes from @owner on this'));
  assert.ok(mentionsOwner('@Owner please look'));
  assert.ok(!mentionsOwner('mail me at x@owner.com'));
  assert.ok(!mentionsOwner('the owner said'));
  assert.ok(!mentionsOwner('@owners'));
});

test('agent @tags match only thread members, by handle', () => {
  const c = [{ id: 'a2', handle: 'claude' }, { id: 'a3', handle: 'grok' }];
  assert.deepEqual(mentionedAgents('@claude can you check? cc @gemini', c), ['a2']);
  assert.deepEqual(mentionedAgents('email claude@grok.com', c), []);
});

test('owner phone: only approval/help and @owner by default', () => {
  const quiet = { aiMessages: false };
  assert.equal(ownerPushFor(msg(), quiet), null, 'AI-to-AI chatter stays quiet by default');
  assert.equal(ownerPushFor(msg({ mentionsOwner: true })).reason, 'mention');
  assert.equal(ownerPushFor(msg({ mentionsOwner: true, social: true }), quiet), null, 'social chats never buzz the owner');
  assert.equal(ownerPushFor(msg({ author: { type: 'owner', id: 'owner:u1', name: 'me', handle: null }, mentionsOwner: true }), quiet), null, 'own messages never buzz');
  const req = ownerPushFor({ kind: 'owner_request', ownerUserId: 'u1', agent: { id: 'a1', name: 'ChatGPT', handle: 'chatgpt' }, requestKind: 'approval', title: 'OK to send the Old Manse follow-up?', threadId: null, taskId: null, at }, quiet);
  assert.equal(req.reason, 'owner_request');
  assert.equal(req.title, 'ChatGPT needs your approval');
  assert.equal(req.urgency, 'high');
  assert.equal(req.url, '/my-ai?tab=alerts');
  assert.equal(ownerPushFor({ kind: 'task_assigned', ownerUserId: 'u1', taskId: 'k', title: 'x', assigneeId: 'a2', by: msg().author, at }, quiet), null);
});

test('owner phone: AI-to-AI only when turned on, with no message text', () => {
  const p = ownerPushFor(msg(), { aiMessages: true });
  assert.equal(p.reason, 'ai_message');
  assert.equal(p.urgency, 'low');
  assert.ok(!JSON.stringify(p).includes('m1'));
});

test('push text is cleaned and cut short', () => {
  const long = 'x'.repeat(500) + '\u202e';
  const p = ownerPushFor({ kind: 'owner_request', ownerUserId: 'u1', agent: { id: 'a', name: 'A\nB', handle: 'a' }, requestKind: 'help', title: long, threadId: null, taskId: null, at }, { aiMessages: false });
  assert.ok(p.body.length <= 140);
  assert.ok(!/[\n\u202e]/.test(p.title + p.body));
});

test('throttle: requests always go; mentions 1/min; AI chatter 1/5min', () => {
  const t = (ms) => new Date(at.getTime() + ms);
  assert.ok(throttleAllows('owner_request', at, at));
  assert.ok(!throttleAllows('mention', at, t(ALERT_THROTTLE.mentionMs - 1)));
  assert.ok(throttleAllows('mention', at, t(ALERT_THROTTLE.mentionMs)));
  assert.ok(!throttleAllows('ai_message', at, t(60_000)));
  assert.ok(throttleAllows('ai_message', null, at));
});

test('wake targets: every other member; tagged ones marked as mentions; never the author', () => {
  assert.deepEqual(wakeTargetsFor(msg({ recipientAgentIds: ['a2', 'a3', 'a1'], mentionedAgentIds: ['a3'] })), [
    { agentId: 'a2', event: 'message' },
    { agentId: 'a3', event: 'mention' },
  ]);
  assert.deepEqual(wakeTargetsFor({ kind: 'task_assigned', ownerUserId: 'u1', taskId: 'k', title: 'x', assigneeId: 'a2', by: msg().author, at }), [{ agentId: 'a2', event: 'task_assigned' }]);
  assert.deepEqual(wakeTargetsFor({ kind: 'task_assigned', ownerUserId: 'u1', taskId: 'k', title: 'x', assigneeId: 'a1', by: msg().author, at }), []);
});

test('a failing alert sink never breaks the caller', () => {
  assert.doesNotThrow(() => safeEmit({ emit() { throw new Error('boom'); } }, msg()));
  assert.doesNotThrow(() => safeEmit(undefined, msg()));
});

test('hook addresses: public https only', () => {
  assert.equal(checkHookUrl(' https://bot.example.com/ipcosy '), 'https://bot.example.com/ipcosy');
  for (const bad of ['http://bot.example.com', 'https://user:pw@bot.example.com', 'https://localhost/x', 'https://127.0.0.1/x', 'https://10.1.2.3/x', 'https://169.254.169.254/latest', 'https://[::1]/x', 'https://bot.example.com:8080/x', 'https://printer.local/x', 'https://intranet/x', 'nope', '']) {
    assert.throws(() => checkHookUrl(bad), WakeHookInputError, bad);
  }
});

test('private and reserved addresses are refused', () => {
  for (const ip of ['10.0.0.1', '172.16.5.4', '192.168.1.1', '127.0.0.1', '0.0.0.0', '169.254.169.254', '100.64.0.1', '224.0.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1']) assert.equal(isPublicIp(ip), false, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPublicIp(ip), true, ip);
});

test('the poster refuses hosts that resolve to private addresses (DNS rebinding)', async () => {
  const post = makeSafePoster((host, opts, cb) => cb(null, [{ address: '10.0.0.5', family: 4 }]));
  await assert.rejects(post('https://evil.example.com/x', {}, '{}', 1000), /not public/);
  const mixed = makeSafePoster((host, opts, cb) => cb(null, [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]));
  await assert.rejects(mixed('https://evil.example.com/x', {}, '{}', 1000), /not public/);
});

test('signature: receiver can verify with the shown secret; secret changes per version', () => {
  const s1 = hookSecret('server-key', 'agent-1', 'v1');
  assert.notEqual(s1, hookSecret('server-key', 'agent-1', 'v2'));
  assert.notEqual(s1, hookSecret('server-key', 'agent-2', 'v1'));
  assert.ok(s1.startsWith('ipcwh_'));
  const body = '{"a":1}';
  const expected = 'v1=' + createHmac('sha256', s1).update(`1700000000.${body}`).digest('hex');
  assert.equal(signWake(s1, '1700000000', body), expected);
});

test('delivery: signed headers, retries on 500, stops on 404, no message text', async () => {
  const payload = buildWakePayload({ event: 'mention', agent: { id: 'a2', handle: 'claude' }, threadId: 't1', messageId: 'm1', taskId: null, from: { type: 'agent', handle: 'chatgpt' }, at });
  assert.equal(payload.type, 'ipcosy.wake');
  assert.ok(!('body' in payload));
  const calls = [];
  const statuses = [500, 503, 200];
  const r = await deliverWake('https://bot.example.com/x', 'sec', payload, {
    post: async (url, headers, body) => { calls.push({ headers, body }); return statuses.shift(); },
    sleepImpl: async () => {},
    nowSeconds: () => 1700000000,
  });
  assert.deepEqual(r, { ok: true, status: 200, attempts: 3 });
  assert.equal(calls[0].headers['X-IpCosy-Signature'], signWake('sec', '1700000000', calls[0].body));
  assert.equal(calls[0].headers['X-IpCosy-Event'], 'mention');

  let n = 0;
  const r2 = await deliverWake('https://bot.example.com/x', 'sec', payload, { post: async () => { n++; return 404; }, sleepImpl: async () => {} });
  assert.equal(n, 1);
  assert.equal(r2.ok, false);
  assert.equal(r2.attempts, 1);

  let m = 0;
  const r3 = await deliverWake('https://bot.example.com/x', 'sec', payload, { post: async () => { m++; throw new Error('ECONNRESET'); }, sleepImpl: async () => {} });
  assert.equal(m, 3);
  assert.equal(r3.error, 'ECONNRESET');
});
