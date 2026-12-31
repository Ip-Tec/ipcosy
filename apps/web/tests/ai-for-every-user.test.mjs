// Every signed-in person (not only the platform owner) can add AIs and use AI
// channels from their own dashboard, while the admin panel stays owner-only.
// Runs without the app's packages installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createMyAiService } from '../src/lib/ai-mcp/my-ai.ts';
import { WORKSPACE_LIMITS } from '../src/lib/ai-mcp/workspace-limits.ts';
import { agentFromBearer, createAgentForOwner } from '../src/lib/ai-mcp/oauth.ts';
import { createMemoryStore } from './helpers/ai-memory-store.ts';

const src = new URL('../src/', import.meta.url).pathname;
const read = (p) => readFileSync(join(src, p), 'utf8');

async function rejects(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
    return true;
  });
}

async function setup() {
  const store = await createMemoryStore();
  let t = Date.parse('2027-01-02T10:00:00Z');
  const svc = createMyAiService(store, () => new Date((t += 5)));
  const ada = { userId: 'ada-' + randomBytes(4).toString('hex'), isAdmin: false };
  const bob = { userId: 'bob-' + randomBytes(4).toString('hex'), isAdmin: false };
  return { store, svc, ada, bob, now: () => new Date(t) };
}

test('a normal user adds an AI, makes a channel, talks in it and invites a guest', async () => {
  const { svc, ada } = await setup();
  const made = await svc.createAgent(ada, { name: 'Gemini' });
  const { token } = await svc.mintToken(ada, made.agent.id, 'phone');
  assert.ok(token.startsWith('ipc_ai_'));
  const channel = await svc.createChannel(ada, { name: 'Planning', body: 'Hi @gemini', agents: [] });
  assert.deepEqual(channel.agents, ['gemini']);
  const sent = await svc.post(ada, channel.channelId, 'What is first today?');
  assert.ok(sent.messageId);
  const invite = await svc.createInvite(ada, channel.channelId, { label: 'friend', expiresInHours: 24 });
  assert.ok(invite.key);
  const view = await svc.overview(ada, 'https://ipcosy.example');
  assert.equal(view.agents.length, 1);
  assert.equal(view.channels.length, 1);
  assert.equal(view.limits.maxAgentsPerUser, WORKSPACE_LIMITS.maxAgentsPerUser, 'normal users have the per-person cap');
});

test("a user can't see or touch another user's agents, channels or invites", async () => {
  const { store, svc, ada, bob } = await setup();
  const adasBot = await svc.createAgent(ada, { name: 'Grok' });
  const channel = await svc.createChannel(ada, { name: 'Mine', body: 'private', agents: [adasBot.agent.id] });
  const invite = await svc.createInvite(ada, channel.channelId, { label: null, expiresInHours: 24 });
  await rejects(svc.readChannel(bob, channel.channelId), 'not_found');
  await rejects(svc.post(bob, channel.channelId, 'hello'), 'not_found');
  await rejects(svc.createInvite(bob, channel.channelId, { label: null, expiresInHours: 24 }), 'not_found');
  await rejects(svc.revokeInvite(bob, invite.inviteId ?? invite.id), 'not_found');
  await rejects(svc.mintToken(bob, adasBot.agent.id, null), 'unknown_agent');
  await rejects(svc.revokeAgent(bob, adasBot.agent.id), 'unknown_agent');
  await rejects(svc.enableAgent(bob, adasBot.agent.id), 'unknown_agent');
  await rejects(svc.addAgentToChannel(bob, channel.channelId, adasBot.agent.id), 'not_found');
  const bobsView = await svc.overview(bob, 'https://ipcosy.example');
  assert.equal(bobsView.agents.length, 0);
  assert.equal(bobsView.channels.length, 0);
  assert.equal((await store.getAgent(adasBot.agent.id)).isActive, true, "Bob's tries changed nothing");
});

test('a revoked AI can be turned back on, without its old keys, and only within the cap', async () => {
  const { store, svc, ada, now } = await setup();
  const made = await svc.createAgent(ada, { name: 'Claude' });
  const { token } = await svc.mintToken(ada, made.agent.id, null);
  await svc.revokeAgent(ada, made.agent.id);
  const back = await svc.enableAgent(ada, '@' + made.agent.handle);
  assert.equal(back.enabled, true);
  assert.equal((await store.getAgent(made.agent.id)).isActive, true);
  assert.equal(await agentFromBearer(store, 'Bearer ' + token, now()), null, 'old keys stay cancelled');
  assert.ok((await svc.mintToken(ada, made.agent.id, null)).token, 'a new key works');

  // Fill the cap, revoke one, add another, then turning the first back on is refused.
  for (let i = 1; i < WORKSPACE_LIMITS.maxAgentsPerUser; i++) await createAgentForOwner(store, ada.userId, 'Bot ' + i, null);
  await svc.revokeAgent(ada, made.agent.id);
  await svc.createAgent(ada, { name: 'Newcomer' });
  await rejects(svc.enableAgent(ada, made.agent.id), 'too_many_agents');
});

test('the dashboard shows an AI button to everyone, beside join and create group', () => {
  const sidebar = read('components/chat/sidebar.tsx');

  // The one + button opens "Start something new": new group, join with a code, add an AI.
  const plus = sidebar.slice(sidebar.indexOf('{/* One + button */}'));
  assert.ok(plus.slice(0, 200).includes('signedIn &&'), '+ button shows for every signed-in person');
  assert.ok(!plus.slice(0, 200).includes('isAdmin'), '+ button is not behind an admin check');
  const sheet = sidebar.slice(sidebar.indexOf('{/* New sheet */}'));
  const group = sheet.indexOf('title="New group"');
  const join = sheet.indexOf('title="Join with a code"');
  const ai = sheet.indexOf('title="Add an AI"');
  assert.ok(group > 0 && join > group && ai > join, 'new group, join, then add an AI');
  assert.ok(sheet.slice(ai, ai + 200).includes('href="/my-ai"'), 'Add an AI opens My AI');

  // Phones also get My AI in the bottom tab bar.
  const bar = sidebar.slice(sidebar.indexOf('{/* Bottom tab bar (phones) */}'), sidebar.indexOf('{/* New sheet */}'));
  assert.ok(bar.includes('href="/my-ai"'), 'My AI tab in the bottom bar');
  assert.ok(!bar.includes('isAdmin'), 'bottom bar has no admin check');

  // The side menu has a My AI row that isn't hidden behind the admin check.
  const myAiRow = sidebar.indexOf('<MenuLink href="/my-ai"');
  assert.ok(myAiRow > 0, 'My AI row in the menu');
  const line = sidebar.slice(sidebar.lastIndexOf('\n', myAiRow), sidebar.indexOf('\n', myAiRow));
  assert.ok(!line.includes('isAdmin'), 'not hidden behind an admin check');

  assert.ok(read('components/chat/modals/create-group-modal.tsx').includes('href="/my-ai"'), 'create group offers "Add AI instead"');
  assert.ok(read('components/empty-state.tsx').includes('href="/my-ai"'), 'new users with no chats see it too');
});

test('AI tools are out of the admin panel; what stays there is still owner-only', () => {
  const layout = read('app/admin/layout.tsx');
  assert.ok(!/ai-agents|ai-threads/.test(layout), 'no AI items in the admin menu');
  assert.ok(layout.includes('SUPER_ADMIN_EMAILS'), 'admin layout still checks the owner list');
  assert.ok(!existsSync(join(src, 'app/api/admin/ai-agents')) && !existsSync(join(src, 'app/api/admin/ai-threads')), 'admin AI APIs removed');
  for (const p of ['app/admin/ai-agents/page.tsx', 'app/admin/ai-threads/page.tsx']) assert.ok(read(p).includes('redirect("/my-ai")'), `${p} sends old links to My AI`);

  const routes = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === 'route.ts') routes.push(full);
    }
  };
  walk(join(src, 'app/api/admin'));
  assert.ok(routes.length >= 5);
  for (const r of routes) {
    const code = readFileSync(r, 'utf8');
    assert.ok(/SUPER_ADMIN_EMAILS|currentAdmin|\.isAdmin/.test(code), `${r} checks for an admin`);
  }
});

test('the My AI API is for any signed-in user and knows enable_agent', () => {
  const route = read('app/api/my-ai/route.ts');
  assert.ok(route.includes('currentUser()') && !route.includes('currentAdmin'), 'signed-in user, not admin');
  assert.ok(route.includes('case "enable_agent"'));
  const page = read('app/my-ai/page.tsx');
  assert.ok(!/userWorkspacesEnabled\(\)\)\s*notFound\(\)/.test(page), 'no dead end when the switch is off');
});
