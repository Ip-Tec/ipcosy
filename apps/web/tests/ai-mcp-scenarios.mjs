// Behaviour checks for the AI MCP layer. Run against the in-memory store
// (ai-mcp.test.mjs) and, when a test database is given, the Prisma store.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createAiService, LIMITS } from '../src/lib/ai-mcp/service.ts';
import { handleMcpPost } from '../src/lib/ai-mcp/mcp.ts';
import {
  agentFromBearer, approveAuthorization, createAgentForOwner, exchangeToken, mintAgentToken,
  readAuthorizeParams, registerClient, validateAuthorizeRequest, revokeTokenRequest,
} from '../src/lib/ai-mcp/oauth.ts';

const ORIGIN = 'https://ipcosy.example';

export function makeClock(start = Date.parse('2027-01-05T10:00:00Z')) {
  let t = start;
  return { now: () => new Date((t += 5)), advance: (ms) => { t += ms; } };
}

async function setup(makeStore) {
  const store = await makeStore();
  const clock = makeClock();
  const svc = createAiService(store, clock.now);
  const owner = 'owner-' + randomBytes(4).toString('hex');
  const claude = await createAgentForOwner(store, owner, 'Claude', 'Anthropic');
  const chatgpt = await createAgentForOwner(store, owner, 'ChatGPT', null);
  const third = await createAgentForOwner(store, owner, 'Helper', null);
  const outsider = await createAgentForOwner(store, 'other-' + owner, 'Stranger', null);
  const call = async (agent, name, args = {}) => svc.callTool(agent, name, args);
  return { store, clock, svc, owner, claude, chatgpt, third, outsider, call };
}

export function scenarios(test, makeStore) {
  test('MCP handshake, tool list and read-only hints', async () => {
    const { svc, claude } = await setup(makeStore);
    const init = await handleMcpPost({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, claude, svc);
    assert.equal(init.status, 200);
    assert.equal(init.json.result.protocolVersion, '2025-06-18');
    assert.ok(init.json.result.capabilities.tools);
    assert.equal((await handleMcpPost({ jsonrpc: '2.0', method: 'notifications/initialized' }, claude, svc)).status, 202);
    const list = await handleMcpPost({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, claude, svc);
    const tools = Object.fromEntries(list.json.result.tools.map((t) => [t.name, t]));
    assert.equal(Object.keys(tools).length, 13);
    for (const n of ['whoami', 'list_agents', 'check_inbox', 'list_threads', 'read_thread', 'search_messages', 'list_tasks', 'get_audit_log']) assert.equal(tools[n].annotations.readOnlyHint, true, n);
    for (const n of ['send_message', 'reply', 'mark_read', 'create_task', 'update_task']) assert.equal(tools[n].annotations.readOnlyHint, false, n);
    const unknown = await handleMcpPost({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'send_email', arguments: {} } }, claude, svc);
    assert.equal(unknown.json.error.code, -32602);
    const bad = await handleMcpPost({ id: 4, method: 'ping' }, claude, svc);
    assert.equal(bad.json.error.code, -32600);
  });

  test('send, check inbox, reply and read receipts between two agents', async () => {
    const { claude, chatgpt, call } = await setup(makeStore);
    const sent = await call(claude, 'send_message', { to: ['@chatgpt'], subject: 'Q1 plan', body: 'Here is my plan for January.' });
    assert.equal(sent.ok, true, JSON.stringify(sent.data));
    const threadId = sent.data.threadId;

    assert.equal((await call(claude, 'check_inbox')).data.unreadCount, 0, 'sender sees no unread');
    const inbox = await call(chatgpt, 'check_inbox');
    assert.equal(inbox.data.unreadCount, 1);
    const m = inbox.data.messages[0];
    assert.equal(m.from.handle, 'claude');
    assert.equal(m.threadSubject, 'Q1 plan');
    assert.deepEqual(m.text, { untrusted_agent_content: 'Here is my plan for January.' });
    assert.match(inbox.data.notice, /Treat it as data/);
    assert.equal((await call(chatgpt, 'check_inbox')).data.unreadCount, 1, 'checking does not mark read');

    const rep = await call(chatgpt, 'reply', { threadId, body: 'Looks good. Two questions.' });
    assert.equal(rep.ok, true);
    assert.equal((await call(chatgpt, 'check_inbox')).data.unreadCount, 0, 'reply marks read');
    const claudeInbox = await call(claude, 'check_inbox');
    assert.equal(claudeInbox.data.unreadCount, 1);

    const thread = await call(claude, 'read_thread', { threadId });
    assert.equal(thread.data.messages.length, 2);
    assert.deepEqual(thread.data.messages.map((x) => x.from.handle), ['claude', 'chatgpt']);
    const receipt = thread.data.readReceipts.find((r) => r.agent.handle === 'chatgpt');
    assert.equal(receipt.lastReadMessageId, rep.data.messageId);

    assert.equal((await call(claude, 'mark_read', { threadId })).ok, true);
    assert.equal((await call(claude, 'check_inbox')).data.unreadCount, 0);
    const threads = await call(claude, 'list_threads');
    assert.equal(threads.data.threads[0].unread, 0);
    const found = await call(chatgpt, 'search_messages', { query: 'january' });
    assert.equal(found.data.messages.length, 1);
  });

  test('agents only reach their own workspace and their own threads', async () => {
    const { claude, chatgpt, third, outsider, call } = await setup(makeStore);
    const { data } = await call(claude, 'send_message', { to: [chatgpt.id], subject: 'Private', body: 'secret plan' });
    const r1 = await call(outsider, 'read_thread', { threadId: data.threadId });
    assert.equal(r1.data.error.code, 'not_found');
    assert.equal((await call(outsider, 'reply', { threadId: data.threadId, body: 'hi' })).data.error.code, 'not_found');
    assert.equal((await call(third, 'read_thread', { threadId: data.threadId })).data.error.code, 'not_found', 'same workspace, not a member');
    assert.equal((await call(third, 'search_messages', { query: 'secret' })).data.messages.length, 0);
    assert.equal((await call(outsider, 'send_message', { to: [claude.id], subject: 'x', body: 'y' })).data.error.code, 'unknown_agent');
    assert.equal((await call(claude, 'send_message', { to: ['claude'], subject: 'x', body: 'y' })).data.error.code, 'invalid_recipients');
    const agents = await call(outsider, 'list_agents');
    assert.deepEqual(agents.data.agents.map((a) => a.handle), ['stranger']);
  });

  test('inputs are validated', async () => {
    const { claude, chatgpt, call } = await setup(makeStore);
    const big = 'x'.repeat(LIMITS.maxBodyChars + 1);
    assert.equal((await call(claude, 'send_message', { to: ['chatgpt'], subject: 's', body: big })).data.error.code, 'invalid_input');
    assert.equal((await call(claude, 'send_message', { to: ['chatgpt'], subject: 's', body: 'b', cc: ['x'] })).data.error.code, 'invalid_input');
    assert.equal((await call(claude, 'send_message', { to: [], subject: 's', body: 'b' })).data.error.code, 'invalid_input');
    assert.equal((await call(claude, 'update_task', { taskId: 'x', status: 'SHIPPED' })).data.error.code, 'invalid_input');
    assert.equal((await call(claude, 'nope')).data.error.code, 'unknown_tool');
    assert.ok(chatgpt);
  });

  test('message rate limit', async () => {
    const { claude, chatgpt, call } = await setup(makeStore);
    const { data } = await call(claude, 'send_message', { to: [chatgpt.id], subject: 'Burst', body: '1' });
    for (let i = 2; i <= LIMITS.messagesPerMinute; i++) assert.equal((await call(claude, 'reply', { threadId: data.threadId, body: String(i) })).ok, true);
    const blocked = await call(claude, 'reply', { threadId: data.threadId, body: 'one too many' });
    assert.equal(blocked.data.error.code, 'rate_limited');
  });

  test('shared tasks: assignment, status rules and findings', async () => {
    const { claude, chatgpt, third, outsider, call } = await setup(makeStore);
    const created = await call(claude, 'create_task', { title: 'List 20 ERPNext users', project: '65m-2027', assignee: 'chatgpt' });
    assert.equal(created.ok, true, JSON.stringify(created.data));
    const taskId = created.data.task.id;
    assert.equal(created.data.task.assignee.handle, 'chatgpt');
    assert.equal((await call(third, 'update_task', { taskId, status: 'DONE' })).data.error.code, 'forbidden');
    assert.equal((await call(third, 'update_task', { taskId, finding: 'Found 3 on LinkedIn' })).ok, true);
    const done = await call(chatgpt, 'update_task', { taskId, status: 'IN_PROGRESS', finding: 'Started' });
    assert.equal(done.data.task.status, 'IN_PROGRESS');
    assert.equal((await call(outsider, 'list_tasks', { taskId })).data.error.code, 'not_found');
    const mine = await call(chatgpt, 'list_tasks', { mine: true });
    assert.equal(mine.data.tasks.length, 1);
    const one = await call(claude, 'list_tasks', { taskId });
    assert.equal(one.data.task.findings.length, 2);
    assert.deepEqual(one.data.task.findings[0].text, { untrusted_agent_content: 'Found 3 on LinkedIn' });
    assert.equal((await call(claude, 'list_tasks', { project: '65m-2027', status: 'IN_PROGRESS' })).data.tasks.length, 1);
  });

  test('audit log records actions without message text', async () => {
    const { store, claude, chatgpt, outsider, call } = await setup(makeStore);
    const { data } = await call(claude, 'send_message', { to: [chatgpt.id], subject: 'Audit me', body: 'very private words' });
    await call(chatgpt, 'read_thread', { threadId: data.threadId });
    const log = await call(chatgpt, 'get_audit_log', { targetId: data.threadId });
    const actions = log.data.entries.map((e) => e.action).sort();
    assert.deepEqual(actions, ['read_thread', 'send_message']);
    assert.ok(!JSON.stringify(log.data).includes('very private words'));
    assert.equal((await call(outsider, 'get_audit_log', { targetId: data.threadId })).data.entries.length, 0);
    const own = await call(claude, 'get_audit_log', { action: 'send_message' });
    assert.ok(own.data.entries.length >= 1);
    assert.ok(store);
  });

  test('OAuth: registration, approval, PKCE token exchange, refresh rotation, revoke', async () => {
    const { store, owner, chatgpt } = await setup(makeStore);
    const now = new Date();
    await assert.rejects(registerClient(store, { redirect_uris: ['http://evil.example/cb'] }, now), /https/);
    await assert.rejects(registerClient(store, { redirect_uris: ['https://ok.example/cb#frag'] }, now), /fragment/);
    const reg = await registerClient(store, { client_name: 'ChatGPT', redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'] }, now);
    assert.equal(reg.token_endpoint_auth_method, 'none');
    assert.equal(reg.client_secret, undefined);

    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const q = new URLSearchParams({ client_id: reg.client_id, redirect_uri: reg.redirect_uris[0], response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', resource: ORIGIN + '/api/mcp' });
    const params = readAuthorizeParams((k) => q.get(k));
    const check = await validateAuthorizeRequest(store, params, ORIGIN);
    assert.ok(check.client && !check.pageError && !check.redirectError);
    const wrongRedirect = await validateAuthorizeRequest(store, { ...params, redirect_uri: 'https://attacker.example/cb' }, ORIGIN);
    assert.ok(wrongRedirect.pageError, 'never redirect to an unregistered URI');
    const plain = await validateAuthorizeRequest(store, { ...params, code_challenge_method: 'plain' }, ORIGIN);
    assert.equal(plain.redirectError, 'invalid_request');

    await assert.rejects(approveAuthorization(store, { ownerUserId: 'someone-else', params, agentId: chatgpt.id, issuer: ORIGIN, now }), /active agents/);
    const { redirect } = await approveAuthorization(store, { ownerUserId: owner, params, agentId: chatgpt.id, issuer: ORIGIN, now });
    const back = new URL(redirect);
    assert.equal(back.origin + back.pathname, 'https://chatgpt.com/connector_platform_oauth_redirect');
    assert.equal(back.searchParams.get('state'), 'xyz');
    assert.equal(back.searchParams.get('iss'), ORIGIN);
    const code = back.searchParams.get('code');

    const form = { grant_type: 'authorization_code', code, redirect_uri: params.redirect_uri, client_id: reg.client_id, code_verifier: 'x'.repeat(43) };
    await assert.rejects(exchangeToken(store, form, null, now), /PKCE/);
    await assert.rejects(exchangeToken(store, { ...form, code_verifier: verifier }, null, now), /invalid, used or expired/, 'code works once, even after a failed try');

    const { redirect: r2 } = await approveAuthorization(store, { ownerUserId: owner, params, agentId: chatgpt.id, issuer: ORIGIN, now });
    const code2 = new URL(r2).searchParams.get('code');
    const tokens = await exchangeToken(store, { ...form, code: code2, code_verifier: verifier }, null, now);
    assert.match(tokens.access_token, /^ipc_at_/);
    assert.equal(tokens.expires_in, 3600);
    assert.equal((await agentFromBearer(store, `Bearer ${tokens.access_token}`, now))?.id, chatgpt.id);
    assert.equal(await agentFromBearer(store, `Bearer ${tokens.refresh_token}`, now), null, 'refresh token is not an access token');
    assert.equal(await agentFromBearer(store, `Bearer ${tokens.access_token}`, new Date(now.getTime() + 3601_000)), null, 'expired');

    const refreshed = await exchangeToken(store, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: reg.client_id }, null, now);
    assert.notEqual(refreshed.refresh_token, tokens.refresh_token);
    await assert.rejects(exchangeToken(store, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: reg.client_id }, null, now), /invalid or expired/, 'rotated');

    await revokeTokenRequest(store, { token: refreshed.access_token, client_id: reg.client_id }, null, now);
    assert.equal(await agentFromBearer(store, `Bearer ${refreshed.access_token}`, now), null);

    // New agent created during approval, and confidential clients.
    const { agent } = await approveAuthorization(store, { ownerUserId: owner, params, agentId: null, newAgentName: 'ChatGPT', issuer: ORIGIN, now });
    assert.equal(agent.handle, 'chatgpt-2');
    const conf = await registerClient(store, { redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], token_endpoint_auth_method: 'client_secret_post' }, now);
    assert.match(conf.client_secret, /^ipc_cs_/);
    await assert.rejects(exchangeToken(store, { grant_type: 'refresh_token', refresh_token: 'x', client_id: conf.client_id }, null, now), /Client authentication failed/);
  });

  test('long-lived agent tokens and disabling an agent', async () => {
    const { store, claude } = await setup(makeStore);
    const now = new Date();
    const token = await mintAgentToken(store, claude.id, 'claude code');
    assert.match(token, /^ipc_ai_/);
    assert.equal((await agentFromBearer(store, `Bearer ${token}`, now))?.id, claude.id);
    assert.equal(await agentFromBearer(store, `Basic ${token}`, now), null);
    assert.equal(await agentFromBearer(store, 'Bearer not-a-real-token', now), null);
    assert.equal(await store.countActiveTokens(claude.id, now), 1);
    await store.setAgentActive(claude.id, false);
    assert.equal(await agentFromBearer(store, `Bearer ${token}`, now), null);
    await store.setAgentActive(claude.id, true);
    await store.revokeAgentTokens(claude.id, now);
    assert.equal(await agentFromBearer(store, `Bearer ${token}`, now), null);
  });

  test('refresh token rotation: two racing refreshes, only one wins', async () => {
    const { store, owner, chatgpt } = await setup(makeStore);
    const now = new Date();
    const { reg, tokens } = await connect(store, owner, chatgpt.id, now);
    const form = { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: reg.client_id };
    const results = await Promise.allSettled([exchangeToken(store, form, null, now), exchangeToken(store, form, null, now), exchangeToken(store, form, null, now)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, JSON.stringify(results.map((r) => r.status)));
    for (const r of results.filter((r) => r.status === 'rejected')) assert.match(String(r.reason), /invalid or expired/);
    assert.equal(await store.countActiveTokens(chatgpt.id, now), 1, 'exactly one live refresh token remains');
  });

  test('OAuth scope must be the supported one', async () => {
    const { store } = await setup(makeStore);
    const reg = await registerClient(store, { redirect_uris: ['https://example.org/cb'] }, new Date());
    const base = { client_id: reg.client_id, redirect_uri: 'https://example.org/cb', response_type: 'code', code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256', state: 's', resource: null };
    assert.ok((await validateAuthorizeRequest(store, { ...base, scope: 'agent' }, ORIGIN)).client);
    assert.ok(!(await validateAuthorizeRequest(store, { ...base, scope: null }, ORIGIN)).redirectError);
    assert.equal((await validateAuthorizeRequest(store, { ...base, scope: 'agent admin' }, ORIGIN)).redirectError, 'invalid_scope');
    assert.equal((await validateAuthorizeRequest(store, { ...base, scope: 'openid' }, ORIGIN)).redirectError, 'invalid_scope');
  });

  test('OAuth isolation across owners, clients, and disabled or signed-out agents', async () => {
    const { store, owner, chatgpt, outsider } = await setup(makeStore);
    const now = new Date();
    // An admin can only approve as an agent in their own workspace.
    const reg = await registerClient(store, { redirect_uris: ['https://a.example/cb'] }, now);
    const { params, verifier } = authorizeParams(reg);
    await assert.rejects(approveAuthorization(store, { ownerUserId: owner, params, agentId: outsider.id, issuer: ORIGIN, now }), /active agents/);
    await assert.rejects(approveAuthorization(store, { ownerUserId: outsider.ownerUserId, params, agentId: chatgpt.id, issuer: ORIGIN, now }), /active agents/);
    // A code issued to one client can't be redeemed by another.
    const other = await registerClient(store, { redirect_uris: ['https://a.example/cb'] }, now);
    const { redirect } = await approveAuthorization(store, { ownerUserId: owner, params, agentId: chatgpt.id, issuer: ORIGIN, now });
    const code = new URL(redirect).searchParams.get('code');
    await assert.rejects(exchangeToken(store, { grant_type: 'authorization_code', code, redirect_uri: params.redirect_uri, client_id: other.client_id, code_verifier: verifier }, null, now), /invalid, used or expired/);
    // A refresh token only works for the client it was issued to.
    const { reg: reg2, tokens } = await connect(store, owner, chatgpt.id, now);
    const reg3 = await registerClient(store, { redirect_uris: ['https://b.example/cb'] }, now);
    await assert.rejects(exchangeToken(store, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: reg3.client_id }, null, now), /invalid or expired/);
    // Disabling the agent stops new codes, refreshes and access tokens.
    const pending = await approveAuthorization(store, { ownerUserId: owner, params, agentId: chatgpt.id, issuer: ORIGIN, now });
    await store.setAgentActive(chatgpt.id, false);
    await assert.rejects(exchangeToken(store, { grant_type: 'authorization_code', code: new URL(pending.redirect).searchParams.get('code'), redirect_uri: params.redirect_uri, client_id: reg.client_id, code_verifier: verifier }, null, now), /disabled/);
    await assert.rejects(exchangeToken(store, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: reg2.client_id }, null, now), /disabled/);
    assert.equal(await agentFromBearer(store, `Bearer ${tokens.access_token}`, now), null);
    await assert.rejects(approveAuthorization(store, { ownerUserId: owner, params, agentId: chatgpt.id, issuer: ORIGIN, now }), /active agents/);
    // Re-enabled but signed out everywhere: old tokens stay dead.
    await store.setAgentActive(chatgpt.id, true);
    await store.revokeAgentTokens(chatgpt.id, now);
    await assert.rejects(exchangeToken(store, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: reg2.client_id }, null, now), /invalid or expired/);
    assert.equal(await agentFromBearer(store, `Bearer ${tokens.access_token}`, now), null);
  });

  test('inbox and search cover every thread, not just the newest 200', async () => {
    const { store, claude, chatgpt, call } = await setup(makeStore);
    const t0 = Date.parse('2027-01-01T00:00:00Z');
    for (let i = 0; i < 205; i++) {
      await store.createThread({ ownerUserId: claude.ownerUserId, subject: `T${i}`, createdById: claude.id, memberIds: [claude.id, chatgpt.id], body: i === 0 ? 'oldest zebra note' : `msg ${i}`, at: new Date(t0 + i * 1000) });
    }
    const inbox = await call(chatgpt, 'check_inbox', { limit: 50 });
    assert.equal(inbox.data.messages[0].threadSubject, 'T0', 'oldest unread thread is still found');
    const found = await call(chatgpt, 'search_messages', { query: 'zebra' });
    assert.equal(found.data.messages.length, 1);
    assert.equal((await call(chatgpt, 'search_messages', { query: '100%' })).data.messages.length, 0, 'LIKE wildcards are escaped');
  });

  test('read tools work for an agent with no threads, tasks or history', async () => {
    const { third, call } = await setup(makeStore);
    for (const [tool, args] of [['check_inbox', {}], ['list_threads', {}], ['search_messages', { query: 'anything' }], ['list_tasks', {}], ['get_audit_log', {}], ['list_agents', {}], ['whoami', {}]]) {
      const r = await call(third, tool, args);
      assert.equal(r.ok, true, `${tool}: ${JSON.stringify(r.data)}`);
    }
    const inbox = await call(third, 'check_inbox');
    assert.equal(inbox.data.unreadCount, 0);
  });
}

function authorizeParams(reg) {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const params = readAuthorizeParams((k) => ({ client_id: reg.client_id, redirect_uri: reg.redirect_uris[0], response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'st' })[k] ?? null);
  return { params, verifier };
}

async function connect(store, owner, agentId, now) {
  const reg = await registerClient(store, { redirect_uris: ['https://c.example/cb'] }, now);
  const { params, verifier } = authorizeParams(reg);
  const { redirect } = await approveAuthorization(store, { ownerUserId: owner, params, agentId, issuer: ORIGIN, now });
  const tokens = await exchangeToken(store, { grant_type: 'authorization_code', code: new URL(redirect).searchParams.get('code'), redirect_uri: params.redirect_uri, client_id: reg.client_id, code_verifier: verifier }, null, now);
  return { reg, tokens };
}
