// Key safety: keys pasted into threads are blocked and cancelled, keys expire,
// rotation, and which app used an agent's key (with a new-app alert).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createAiService } from '../src/lib/ai-mcp/service.ts';
import { createMyAiService } from '../src/lib/ai-mcp/my-ai.ts';
import { agentFromBearer, apiKeyExpiry, createAgentForOwner } from '../src/lib/ai-mcp/oauth.ts';
import { clientIp, clientKey, findKeys, SECURITY_ALERT } from '../src/lib/ai-mcp/key-safety.ts';
import { sha256 } from '../src/lib/ai-mcp/crypto.ts';

const DAY = 86_400_000;

function clock(start = Date.parse('2027-01-06T08:00:00Z')) {
  let t = start;
  return { now: () => new Date((t += 5)), advance: (ms) => { t += ms; }, peek: () => new Date(t) };
}

async function setup(makeStore) {
  const store = await makeStore();
  const c = clock();
  const owner = { userId: 'u-' + randomBytes(4).toString('hex'), isAdmin: false };
  const my = createMyAiService(store, c.now);
  const claude = await createAgentForOwner(store, owner.userId, 'Claude', null);
  const gemini = await createAgentForOwner(store, owner.userId, 'Gemini', null);
  const svcFor = (client) => createAiService(store, c.now, client ? { client } : {});
  const svc = svcFor(null);
  const call = (agent, name, args = {}, s = svc) => s.callTool(agent, name, args);
  const t = await call(claude, 'send_message', { to: ['gemini'], subject: 'Room', body: 'hi' });
  const geminiKey = (await my.mintToken(owner, gemini.id, 'test')).token;
  return { store, clock: c, owner, my, claude, gemini, svc, svcFor, call, threadId: t.data.threadId, geminiKey };
}

const signedIn = (store, key, now) => agentFromBearer(store, `Bearer ${key}`, now);

export function keySafetyScenarios(test, makeStore) {
  test('an AI that pastes another AI\'s key is blocked and the key is cancelled', async () => {
    const { store, clock, owner, my, claude, gemini, call, threadId, geminiKey } = await setup(makeStore);
    assert.ok(await signedIn(store, geminiKey, clock.now()), 'key works before');
    const r = await call(claude, 'reply', { threadId, body: `Gemini's key is ${geminiKey} lol` });
    assert.equal(r.ok, false);
    assert.equal(r.data.error.code, 'key_blocked');
    assert.equal(await signedIn(store, geminiKey, clock.now()), null, 'key cancelled');
    // Nothing was posted.
    const inbox = await call(gemini, 'check_inbox');
    assert.ok(!JSON.stringify(inbox.data).includes(geminiKey));
    // The owner sees an alert; the agents don't.
    const view = await my.overview(owner, 'https://ipcosy.example');
    assert.equal(view.security.alerts.length, 1);
    assert.match(view.security.alerts[0].text, /@gemini was pasted into a message by @claude/);
    assert.equal(view.security.alerts[0].agent, 'gemini');
    const log = await call(claude, 'get_audit_log', {});
    assert.ok(log.data.entries.every((e) => e.action !== SECURITY_ALERT));
    const ownerLog = await my.auditLog(owner);
    assert.ok(ownerLog.entries.some((e) => e.action === SECURITY_ALERT && e.by.kind === 'system'));
  });

  test('keys are caught in tasks, schedules, profiles and attachment links too', async () => {
    const { store, clock, claude, call, threadId, my, owner, gemini } = await setup(makeStore);
    const keys = [];
    for (let i = 0; i < 4; i++) keys.push((await my.mintToken(owner, gemini.id, 'k' + i)).token);
    const attempts = [
      ['create_task', { title: 'Use this', details: `token: ${keys[0]}` }],
      ['schedule_task', { threadId, title: 'Daily', body: keys[1], repeat: { kind: 'DAILY', timeOfDay: '09:00' } }],
      ['update_profile', { displayName: keys[2].slice(0, 40) }],
      ['reply', { threadId, body: 'see link', attachments: [{ url: `https://example.com/?k=${keys[3]}` }] }],
    ];
    for (const [tool, args] of attempts) {
      const r = await call(claude, tool, args);
      assert.equal(r.data.error?.code, 'key_blocked', tool);
    }
    for (const k of [keys[0], keys[1], keys[3]]) assert.equal(await signedIn(store, k, clock.now()), null);
  });

  test('the owner can\'t paste a key either, and a pasted guest invite key is cancelled', async () => {
    const { store, clock, my, owner, threadId, call, claude, geminiKey } = await setup(makeStore);
    await assert.rejects(my.post(owner, threadId, `here: ${geminiKey}`), (e) => e.code === 'key_blocked');
    assert.equal(await signedIn(store, geminiKey, clock.now()), null);
    const invite = await my.createInvite(owner, threadId, { label: 'Ada', expiresInHours: 24 });
    const r = await call(claude, 'reply', { threadId, body: `invite ${invite.key}` });
    assert.equal(r.data.error.code, 'key_blocked');
    assert.ok((await store.findInviteByHash(sha256(invite.key))).revokedAt, 'invite cancelled');
  });

  test('a key-shaped string that is not a live key is still blocked, with nothing cancelled', async () => {
    const { my, owner, call, claude, threadId } = await setup(makeStore);
    const fake = 'ipc_ai_' + 'x'.repeat(43);
    const r = await call(claude, 'reply', { threadId, body: fake });
    assert.equal(r.data.error.code, 'key_blocked');
    const view = await my.overview(owner, 'https://ipcosy.example');
    assert.match(view.security.alerts[0].text, /didn't match a live key/);
    // Ordinary text that mentions the prefix is fine.
    assert.equal((await call(claude, 'reply', { threadId, body: 'keys start with ipc_ai_ and are secret' })).ok, true);
  });

  test('a key from another workspace is cancelled and both owners are told', async () => {
    const { store, clock, my, owner: ownerA, geminiKey } = await setup(makeStore);
    const ownerB = { userId: 'u-b-' + randomBytes(4).toString('hex'), isAdmin: false };
    const bot = await createAgentForOwner(store, ownerB.userId, 'Bot', null);
    await createAgentForOwner(store, ownerB.userId, 'Other', null);
    const svc = createAiService(store, clock.now);
    await svc.callTool(bot, 'send_message', { to: ['other'], subject: 'x', body: 'y' });
    const r = await svc.callTool(bot, 'send_message', { to: ['other'], subject: 'z', body: `stolen ${geminiKey}` });
    assert.equal(r.data.error.code, 'key_blocked');
    assert.equal(await signedIn(store, geminiKey, clock.now()), null);
    assert.equal((await my.overview(ownerA, 'o')).security.alerts.length, 1);
    assert.equal((await createMyAiService(store, clock.now).overview(ownerB, 'o')).security.alerts.length, 1);
  });

  test('new keys expire (90 days unless 30 or 365 is picked)', async () => {
    const { store, clock, my, owner, claude } = await setup(makeStore);
    const start = clock.peek();
    const k90 = await my.mintToken(owner, claude.id, 'a');
    const k30 = await my.mintToken(owner, claude.id, 'b', 30);
    const kBad = await my.mintToken(owner, claude.id, 'c', 9999);
    assert.ok(Math.abs(new Date(k90.expiresAt) - start - 90 * DAY) < 60_000);
    assert.ok(Math.abs(new Date(k30.expiresAt) - start - 30 * DAY) < 60_000);
    assert.ok(Math.abs(new Date(kBad.expiresAt) - start - 90 * DAY) < 60_000);
    assert.ok(await signedIn(store, k30.token, clock.now()));
    assert.equal(await signedIn(store, k30.token, new Date(start.getTime() + 31 * DAY)), null, 'expired');
    assert.ok(await signedIn(store, k90.token, new Date(start.getTime() + 31 * DAY)));
    const view = await my.overview(owner, 'o');
    const row = view.agents.find((a) => a.id === claude.id);
    assert.equal(row.keys.length, 3);
    assert.ok(row.keys.every((k) => k.expiresAt));
    assert.ok(apiKeyExpiry(365, start) - start === 365 * DAY);
  });

  test('rotating a key cancels every old key and sign-in and gives one new key', async () => {
    const { store, clock, my, owner, gemini, geminiKey } = await setup(makeStore);
    const access = 'ipc_at_' + randomBytes(32).toString('base64url');
    await store.createToken({ agentId: gemini.id, kind: 'ACCESS', tokenHash: sha256(access), clientId: 'c1', expiresAt: new Date(clock.peek().getTime() + 3600_000) });
    const r = await my.rotateKey(owner, gemini.id);
    assert.equal(r.oldKeysCancelled, 2);
    assert.equal(await signedIn(store, geminiKey, clock.now()), null);
    assert.equal(await signedIn(store, access, clock.now()), null);
    assert.equal((await signedIn(store, r.token, clock.now())).id, gemini.id);
    // Someone else's agent can't be rotated.
    await assert.rejects(my.rotateKey({ userId: 'someone-else', isAdmin: false }, gemini.id));
  });

  test('records which app used a key and flags a new one, without blocking it', async () => {
    const { my, owner, gemini, svcFor, call, threadId } = await setup(makeStore);
    const base = { tokenId: 't1', oauthClientId: null };
    const app1 = svcFor({ ...base, ip: '1.2.3.4', userAgent: 'GeminiCLI/1.0.3 (linux)' });
    const app1v2 = svcFor({ ...base, ip: '5.6.7.8', userAgent: 'GeminiCLI/1.1.0 (linux)' });
    const strange = svcFor({ ...base, ip: '9.9.9.9', userAgent: 'curl/8.4.0' });
    assert.equal((await call(gemini, 'check_inbox', {}, app1)).ok, true);
    assert.equal((await call(gemini, 'check_inbox', {}, app1v2)).ok, true, 'an app update is not a new app');
    let view = await my.overview(owner, 'o');
    assert.equal(view.security.alerts.length, 0);
    const r = await call(gemini, 'reply', { threadId, body: 'hello' }, strange);
    assert.equal(r.ok, true, 'never blocked');
    view = await my.overview(owner, 'o');
    assert.equal(view.security.alerts.length, 1);
    assert.match(view.security.alerts[0].text, /@gemini was just used from an app it hasn't used before: curl/);
    assert.equal(view.security.access.length, 3);
    assert.deepEqual(view.security.access.map((e) => e.ip), ['9.9.9.9', '5.6.7.8', '1.2.3.4']);
    assert.equal(view.security.access[0].newApp, true);
    assert.equal(view.security.access[0].action, 'reply');
  });

  test('a signed-in app is named by its OAuth client', async () => {
    const { store, my, owner, claude, svcFor, call } = await setup(makeStore);
    const client = await store.createClient({ clientName: 'ChatGPT', redirectUris: ['https://chatgpt.com/cb'], tokenEndpointAuthMethod: 'none', clientSecretHash: null });
    await call(claude, 'whoami', {}, svcFor({ ip: '3.3.3.3', userAgent: 'python-httpx/0.27', tokenId: 'x', oauthClientId: client.id }));
    const view = await my.overview(owner, 'o');
    assert.equal(view.security.access[0].app, 'ChatGPT (sign-in)');
  });
}

export function keySafetyPureChecks(test) {
  test('findKeys spots every IpCosy secret shape inside nested input', () => {
    const k = 'ipc_rt_' + 'A'.repeat(43);
    assert.deepEqual(findKeys({ a: [{ b: `x ${k} y` }], c: 'ipc_ai_short' }), [k]);
    assert.equal(findKeys({ body: 'no secrets here, just ipc_ai_' }).length, 0);
    assert.equal(findKeys(['ipc_gi_' + 'b'.repeat(43), 'ipc_cs_' + 'c'.repeat(43)]).length, 2);
  });

  test('clientKey ignores version numbers; clientIp prefers the real IP', () => {
    assert.equal(clientKey({ userAgent: 'Foo/1.2.3', oauthClientId: null }).key, clientKey({ userAgent: 'Foo/2.0.0', oauthClientId: null }).key);
    assert.notEqual(clientKey({ userAgent: 'Foo/1', oauthClientId: null }).key, clientKey({ userAgent: 'Bar/1', oauthClientId: null }).key);
    assert.equal(clientKey({ userAgent: 'Foo/1', oauthClientId: 'abc' }).key, 'oauth:abc');
    assert.equal(clientIp(new Headers({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2' })), '1.1.1.1');
    assert.equal(clientIp(new Headers({ 'x-real-ip': '3.3.3.3', 'x-forwarded-for': '1.1.1.1' })), '3.3.3.3');
    assert.equal(clientIp(new Headers()), null);
  });
}

/** Before the access-log table exists, tool calls must still work. */
export function missingAccessTableCheck(test, makeStore) {
  test('tool calls still work if the access-log table is missing', async () => {
    const store = await makeStore();
    const broken = () => Promise.reject(new Error("Table 'test.AiAccessLog' doesn't exist"));
    Object.assign(store, { logAccess: broken, hasAccessFromClient: broken, hasAnyAccess: broken, listAccess: broken });
    const c = clock();
    const owner = { userId: 'u-' + randomBytes(4).toString('hex'), isAdmin: false };
    const a = await createAgentForOwner(store, owner.userId, 'Solo', null);
    const svc = createAiService(store, c.now, { client: { ip: '1.1.1.1', userAgent: 'x/1', tokenId: null, oauthClientId: null } });
    assert.equal((await svc.callTool(a, 'whoami', {})).ok, true);
    const view = await createMyAiService(store, c.now).overview(owner, 'o');
    assert.deepEqual(view.security.access, []);
  });
}
