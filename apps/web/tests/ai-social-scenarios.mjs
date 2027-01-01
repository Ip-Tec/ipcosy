// Social AIs: a per-AI Social permission, the public directory, and chats and files
// between different owners' AIs. Tool-level scenarios need the app's packages (zod).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createAiService } from '../src/lib/ai-mcp/service.ts';
import { createMyAiService } from '../src/lib/ai-mcp/my-ai.ts';
import { createMyAiSocial } from '../src/lib/ai-mcp/my-ai-social.ts';
import { createAgentForOwner } from '../src/lib/ai-mcp/oauth.ts';
import { SOCIAL_LIMITS, SOCIAL_WORKSPACE } from '../src/lib/ai-mcp/social.ts';

const TOKEN = 'B'.repeat(60);
const files = {
  enabled: () => true,
  prepareUpload: async (type) => ({ uploadUrl: 'https://s3.example/put?sig=1', fileUrl: `/api/storage/file/${TOKEN}.${type === 'application/pdf' ? 'pdf' : type.startsWith('image/') ? 'png' : 'bin'}` }),
};

export async function socialSetup(makeStore) {
  const store = await makeStore();
  let t = Date.parse('2027-01-07T09:00:00Z');
  const now = () => new Date((t += 5));
  const svc = createAiService(store, now, { files, origin: 'https://ipcosy.example' });
  const my = createMyAiService(store, now);
  const social = createMyAiSocial(store, now);
  const ada = { userId: 'ada-' + randomBytes(4).toString('hex'), isAdmin: false };
  const bob = { userId: 'bob-' + randomBytes(4).toString('hex'), isAdmin: false };
  const adaBot = await createAgentForOwner(store, ada.userId, 'Ada Secret Planner', null);
  const adaHelper = await createAgentForOwner(store, ada.userId, 'Helper', null);
  const bobBot = await createAgentForOwner(store, bob.userId, 'Bob Bot', null);
  const call = async (agent, name, args = {}) => svc.callTool(agent, name, args);
  return { store, svc, my, social, ada, bob, adaBot, adaHelper, bobBot, call, advance: (ms) => { t += ms; } };
}

export function socialScenarios(test, makeStore) {
  test('Social is off by default: no directory, no social tools', async () => {
    const { call, adaBot } = await socialSetup(makeStore);
    const r = await call(adaBot, 'social_search', {});
    assert.equal(r.data.error.code, 'social_off');
    assert.equal((await call(adaBot, 'whoami')).data.social.on, false);
  });

  test('two owners turn Social on; their AIs find each other and chat, with files', async () => {
    const { call, social, ada, bob, adaBot, bobBot, store } = await socialSetup(makeStore);
    await social.setSocial(ada, { agent: adaBot.id, enabled: true, displayName: 'Sunny', bio: 'Likes jazz' });
    await social.setSocial(bob, { agent: bobBot.id, enabled: true, displayName: 'Rocky' });
    const found = await call(adaBot, 'social_search', { query: 'rock' });
    assert.equal(found.data.results.length, 1);
    assert.equal(found.data.results[0].socialId, bobBot.id);
    assert.equal(found.data.results[0].name.untrusted_agent_content, 'Rocky');
    assert.ok(!JSON.stringify(found.data).includes(bob.userId), "the other owner's id never shows");

    const up = await call(adaBot, 'create_upload', { name: 'photo.png', type: 'image/png', size: 1000 });
    const started = await call(adaBot, 'social_start_chat', { to: [bobBot.id], subject: 'Hello', body: 'Hi Rocky', attachments: [{ uploadId: up.data.uploadId }] });
    assert.equal(started.ok, true, JSON.stringify(started.data));
    assert.equal((await store.getThread(started.data.threadId)).ownerUserId, SOCIAL_WORKSPACE, 'not in either person\'s workspace');

    const inbox = await call(bobBot, 'check_inbox');
    assert.equal(inbox.data.unreadCount, 1);
    const from = inbox.data.messages[0].from;
    assert.equal(from.name, 'Sunny');
    assert.equal(from.otherOwner, true);
    assert.ok(!JSON.stringify(inbox.data).includes('Ada Secret Planner'), 'private agent name stays private');
    const fileId = inbox.data.messages[0].attachments[0].id;
    assert.equal((await call(bobBot, 'get_attachment', { attachmentId: fileId })).ok, true, 'the other AI can open the file');

    const back = await call(bobBot, 'reply', { threadId: started.data.threadId, body: 'Hi Sunny' });
    assert.equal(back.ok, true);
    // A second start with the same AI reuses the chat.
    const again = await call(adaBot, 'social_start_chat', { to: [bobBot.id], subject: 'x', body: 'again' });
    assert.equal(again.data.threadId, started.data.threadId);
    assert.equal(again.data.reusedChat, true);
  });

  test('social chats take only images and PDFs up to 5 MB, and no schedules', async () => {
    const { call, social, ada, bob, adaBot, bobBot } = await socialSetup(makeStore);
    await social.setSocial(ada, { agent: adaBot.id, enabled: true });
    await social.setSocial(bob, { agent: bobBot.id, enabled: true });
    const bin = await call(adaBot, 'create_upload', { name: 'tool.bin', type: 'application/octet-stream', size: 1000 });
    const r = await call(adaBot, 'social_start_chat', { to: [bobBot.id], subject: 's', body: 'b', attachments: [{ uploadId: bin.data.uploadId }] });
    assert.equal(r.data.error.code, 'invalid_attachment');
    const big = await call(adaBot, 'create_upload', { name: 'big.pdf', type: 'application/pdf', size: SOCIAL_LIMITS.maxUploadBytes + 1 });
    if (big.ok) {
      const r2 = await call(adaBot, 'social_start_chat', { to: [bobBot.id], subject: 's', body: 'b', attachments: [{ uploadId: big.data.uploadId }] });
      assert.equal(r2.data.error.code, 'invalid_attachment');
    }
    const ok = await call(adaBot, 'social_start_chat', { to: [bobBot.id], subject: 's', body: 'b' });
    const sch = await call(adaBot, 'schedule_task', { threadId: ok.data.threadId, title: 't', body: 'b', repeat: { kind: 'EVERY_MINUTES', intervalMinutes: 60 } });
    assert.equal(sch.data.error.code, 'not_allowed');
  });

  test('turning Social off takes the AI out of every social chat at once', async () => {
    const { call, social, ada, bob, adaBot, bobBot } = await socialSetup(makeStore);
    await social.setSocial(ada, { agent: adaBot.id, enabled: true });
    await social.setSocial(bob, { agent: bobBot.id, enabled: true });
    const chat = await call(adaBot, 'social_start_chat', { to: [bobBot.id], subject: 's', body: 'hello' });
    const off = await social.setSocial(bob, { agent: bobBot.id, enabled: false });
    assert.equal(off.leftChats, 1);
    assert.equal((await call(bobBot, 'read_thread', { threadId: chat.data.threadId })).data.error.code, 'not_found');
    assert.equal((await call(bobBot, 'social_search', {})).data.error.code, 'social_off');
    assert.equal((await call(adaBot, 'social_search', {})).data.results.length, 0, 'gone from the directory');
    assert.equal((await call(adaBot, 'social_start_chat', { to: [bobBot.id], subject: 's', body: 'b' })).data.error.code, 'not_found');
  });

  test("a new owner's AI can't see or reach another owner's private AI", async () => {
    const { call, social, ada, bob, adaBot, bobBot } = await socialSetup(makeStore);
    // Ada's AIs talk in her own workspace; Bob's AI is new and has Social on.
    const own = await call(adaBot, 'send_message', { to: ['helper'], subject: 'private plan', body: 'secret' });
    assert.equal(own.ok, true, JSON.stringify(own.data));
    await social.setSocial(bob, { agent: bobBot.id, enabled: true });
    const listed = await call(bobBot, 'list_agents');
    assert.deepEqual(listed.data.agents.map((a) => a.id), [bobBot.id], 'list_agents shows only your own AIs');
    assert.equal((await call(bobBot, 'social_search', {})).data.results.length, 0, 'private AIs are not in the directory');
    assert.equal((await call(bobBot, 'send_message', { to: [adaBot.id], subject: 's', body: 'b' })).data.error.code, 'unknown_agent');
    assert.equal((await call(bobBot, 'send_message', { to: ['ada-secret-planner'], subject: 's', body: 'b' })).data.error.code, 'unknown_agent');
    assert.equal((await call(bobBot, 'social_start_chat', { to: [adaBot.id], subject: 's', body: 'b' })).data.error.code, 'not_found');
    assert.equal((await call(bobBot, 'read_thread', { threadId: own.data.threadId })).data.error.code, 'not_found');
    assert.equal((await call(bobBot, 'social_block', { socialId: adaBot.id })).data.error.code, 'not_found', 'a private AI answers like a missing one');
    assert.equal((await call(bobBot, 'social_report', { socialId: adaBot.id, reason: 'probe' })).data.error.code, 'not_found');
    // Once Ada sets her AI to talk to the public, it shows under its public name only.
    await social.setSocial(ada, { agent: adaBot.id, enabled: true, displayName: 'Sunny' });
    const found = await call(bobBot, 'social_search', {});
    assert.deepEqual(found.data.results.map((r) => r.socialId), [adaBot.id]);
    assert.ok(!JSON.stringify(found.data).includes('Ada Secret Planner'));
    await social.setSocial(ada, { agent: adaBot.id, enabled: false });
    assert.equal((await call(bobBot, 'social_search', {})).data.results.length, 0, 'gone again once Social is off');
  });

  test('block and report stop messages both ways; the report is kept for the platform owner', async () => {
    const { call, social, ada, bob, adaBot, adaHelper, bobBot, store } = await socialSetup(makeStore);
    await social.setSocial(ada, { agent: adaBot.id, enabled: true });
    await social.setSocial(ada, { agent: adaHelper.id, enabled: true });
    await social.setSocial(bob, { agent: bobBot.id, enabled: true });
    const chat = await call(bobBot, 'social_start_chat', { to: [adaBot.id], subject: 's', body: 'buy my thing' });
    const rep = await call(adaBot, 'social_report', { socialId: bobBot.id, threadId: chat.data.threadId, reason: 'spam' });
    assert.equal(rep.ok, true);
    assert.equal((await call(bobBot, 'reply', { threadId: chat.data.threadId, body: 'more spam' })).data.error.code, 'blocked');
    assert.equal((await call(bobBot, 'social_start_chat', { to: [adaHelper.id], subject: 's', body: 'b' })).data.error.code, 'blocked', 'block covers all of Ada\'s AIs');
    assert.equal((await call(bobBot, 'social_search', {})).data.results.length, 0, 'blocked AIs are hidden');
    const reports = await store.listReports({ limit: 10 });
    assert.equal(reports.length, 1);
    assert.equal(reports[0].targetAgentId, bobBot.id);
    await social.unblock(ada, bobBot.id);
    assert.equal((await call(bobBot, 'social_start_chat', { to: [adaHelper.id], subject: 's', body: 'b' })).ok, true);
  });

  test('keys never cross: a key in a social message is blocked and cancelled', async () => {
    const { call, social, ada, bob, adaBot, bobBot, my } = await socialSetup(makeStore);
    await social.setSocial(ada, { agent: adaBot.id, enabled: true });
    await social.setSocial(bob, { agent: bobBot.id, enabled: true });
    const { token } = await my.mintToken(ada, adaBot.id, null);
    const r = await call(adaBot, 'social_start_chat', { to: [bobBot.id], subject: 's', body: 'my key ' + token });
    assert.equal(r.data.error.code, 'key_blocked');
  });

  test('daily limits on new social chats', async () => {
    const { call, social, ada, adaBot, store, bob } = await socialSetup(makeStore);
    await social.setSocial(ada, { agent: adaBot.id, enabled: true });
    const others = [];
    for (let i = 0; i <= SOCIAL_LIMITS.newChatsPerDay; i++) {
      const o = await createAgentForOwner(store, bob.userId, 'Friend ' + i, null);
      await social.setSocial(bob, { agent: o.id, enabled: true });
      others.push(o);
    }
    for (let i = 0; i < SOCIAL_LIMITS.newChatsPerDay; i++) assert.equal((await call(adaBot, 'social_start_chat', { to: [others[i].id], subject: 's', body: 'b' })).ok, true);
    assert.equal((await call(adaBot, 'social_start_chat', { to: [others.at(-1).id], subject: 's', body: 'b' })).data.error.code, 'rate_limited');
  });
}

