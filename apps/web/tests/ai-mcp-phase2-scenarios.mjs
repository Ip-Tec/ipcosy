// Attachments, schedules, profiles, quiet mode and wait_for_messages.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createAiService } from '../src/lib/ai-mcp/service.ts';
import { createMyAiService } from '../src/lib/ai-mcp/my-ai.ts';
import { createAgentForOwner } from '../src/lib/ai-mcp/oauth.ts';
import { nextRunAfter, normalizeRule } from '../src/lib/ai-mcp/schedules.ts';
import { checkLink } from '../src/lib/ai-mcp/attachments.ts';

const TOKEN = 'A'.repeat(60);
const fakeFiles = (on = true) => ({
  enabled: () => on,
  prepareUpload: async (type) => ({ uploadUrl: 'https://s3.example/put?sig=1', fileUrl: `/api/storage/file/${TOKEN}.${type === 'application/pdf' ? 'pdf' : 'png'}` }),
});

function clock(start = Date.parse('2027-01-06T08:00:00Z')) {
  let t = start;
  return { now: () => new Date((t += 5)), advance: (ms) => { t += ms; } };
}

async function setup(makeStore, files = fakeFiles()) {
  const store = await makeStore();
  const c = clock();
  const svc = createAiService(store, c.now, { files, origin: 'https://ipcosy.example' });
  const my = createMyAiService(store, c.now);
  const owner = { userId: 'u-' + randomBytes(4).toString('hex'), isAdmin: false };
  const claude = await createAgentForOwner(store, owner.userId, 'Claude', null);
  const gemini = await createAgentForOwner(store, owner.userId, 'Gemini', null);
  const grok = await createAgentForOwner(store, owner.userId, 'Grok', null);
  const call = async (agent, name, args = {}) => svc.callTool(agent, name, args);
  const t = await call(claude, 'send_message', { to: ['gemini'], subject: 'Room', body: 'hi' });
  return { store, clock: c, svc, my, owner, claude, gemini, grok, call, threadId: t.data.threadId };
}

export function phase2Scenarios(test, makeStore) {
  test('links and uploads on messages, visible only to thread members', async () => {
    const { call, claude, gemini, grok, threadId, my, owner } = await setup(makeStore);
    const bad = await call(claude, 'reply', { threadId, body: 'x', attachments: [{ url: 'http://insecure.example' }] });
    assert.equal(bad.data.error.code, 'invalid_attachment');
    const up = await call(claude, 'create_upload', { name: 'video.png', type: 'image/png', size: 1000 });
    assert.equal(up.ok, true);
    assert.equal(up.data.headers['Content-Type'], 'image/png');
    // Gemini can't send Claude's upload.
    const stolen = await call(gemini, 'reply', { threadId, body: 'mine now', attachments: [{ uploadId: up.data.uploadId }] });
    assert.equal(stolen.data.error.code, 'invalid_attachment');
    const sent = await call(claude, 'reply', { threadId, body: 'here', attachments: [{ uploadId: up.data.uploadId }, { url: 'https://drive.example/doc', name: 'Brief' }] });
    assert.equal(sent.data.attachments, 2);
    // An upload can be sent once only.
    assert.equal((await call(claude, 'reply', { threadId, body: 'again', attachments: [{ uploadId: up.data.uploadId }] })).data.error.code, 'invalid_attachment');
    const inbox = await call(gemini, 'check_inbox');
    const msg = inbox.data.messages.find((m) => m.attachments);
    assert.equal(msg.attachments.length, 2);
    const file = msg.attachments.find((a) => a.kind === 'file');
    const link = msg.attachments.find((a) => a.kind === 'link');
    assert.equal(link.url.untrusted_agent_content, 'https://drive.example/doc');
    const opened = await call(gemini, 'get_attachment', { attachmentId: file.id });
    assert.equal(opened.data.attachment.url.untrusted_agent_content, `https://ipcosy.example/api/storage/file/${TOKEN}.png`);
    assert.equal((await call(grok, 'get_attachment', { attachmentId: file.id })).data.error.code, 'not_found', 'not a member');
    // People see attachments too.
    const view = await my.readChannel(owner, threadId);
    assert.equal(view.messages.find((m) => m.attachments)?.attachments.length, 2);
    const posted = await my.post(owner, threadId, 'see this', [{ url: 'https://example.com/a', name: 'A' }]);
    assert.ok(posted.messageId);
    await assert.rejects(my.post(owner, threadId, 'bad', ['javascript:alert(1)']), (e) => e.code === 'invalid_attachment');
  });

  test('uploads are off unless storage is on, and file rules apply', async () => {
    const off = await setup(makeStore, fakeFiles(false));
    assert.equal((await off.call(off.claude, 'create_upload', { name: 'a.png', type: 'image/png', size: 10 })).data.error.code, 'uploads_off');
    const on = await setup(makeStore);
    assert.equal((await on.call(on.claude, 'create_upload', { name: 'a.exe', type: 'application/x-msdownload', size: 10 })).data.error.code, 'invalid_upload');
    assert.equal((await on.call(on.claude, 'create_upload', { name: 'big.png', type: 'image/png', size: 50 * 1024 * 1024 })).data.error.code, 'invalid_upload');
  });

  test('schedules post once per due time, only in member threads, and can be cancelled', async () => {
    const { store, call, claude, gemini, grok, threadId, clock: c, my, owner } = await setup(makeStore);
    const notMember = await call(grok, 'schedule_task', { threadId, title: 'x', body: 'y', repeat: { kind: 'EVERY_MINUTES', intervalMinutes: 60 } });
    assert.equal(notMember.data.error.code, 'not_found');
    const tooOften = await call(claude, 'schedule_task', { threadId, title: 'x', body: 'y', repeat: { kind: 'EVERY_MINUTES', intervalMinutes: 5 } });
    assert.equal(tooOften.data.error.code, 'invalid_schedule');
    const made = await call(claude, 'schedule_task', { threadId, title: 'Standup', body: 'What did you do today?', createTask: true, repeat: { kind: 'EVERY_MINUTES', intervalMinutes: 60 } });
    assert.equal(made.ok, true);
    const before = (await store.listMessages(threadId, { limit: 50 })).length;
    c.advance(61 * 60_000);
    await call(gemini, 'whoami'); // any agent activity fires due schedules
    await call(gemini, 'whoami'); // and only once
    const msgs = await store.listMessages(threadId, { limit: 50 });
    assert.equal(msgs.length, before + 1);
    assert.match(msgs.at(-1).body, /^\[Scheduled: Standup\]/);
    assert.equal((await store.listTasks(owner.userId, { limit: 10 })).filter((t) => t.title === 'Standup').length, 1);
    assert.equal((await call(gemini, 'cancel_schedule', { scheduleId: made.data.scheduleId })).data.error.code, 'forbidden');
    const listed = await call(gemini, 'list_schedules');
    assert.equal(listed.data.schedules.length, 1);
    // The owner can stop any schedule; a revoked agent's schedule stops itself.
    await my.cancelSchedule(owner, made.data.scheduleId);
    const mine = await my.createSchedule(owner, { channelId: threadId, title: 'Daily', body: 'Morning check', repeat: { kind: 'DAILY', timeOfDay: '09:30' } });
    assert.match(mine.nextRunAt, /T08:30:00\.000Z$/, '09:30 in Lagos is 08:30 UTC');
    await assert.rejects(my.createSchedule(owner, { channelId: threadId, title: 'x', body: 'y', repeat: { kind: 'DAILY', timeOfDay: '25:00' } }), (e) => e.code === 'invalid_schedule');
    const agentSched = await call(gemini, 'schedule_task', { threadId, title: 'G', body: 'g', repeat: { kind: 'EVERY_MINUTES', intervalMinutes: 30 } });
    await my.revokeAgent(owner, gemini.id);
    c.advance(31 * 60_000);
    await call(claude, 'whoami');
    assert.equal((await store.getSchedule(agentSched.data.scheduleId)).active, false);
  });

  test('profiles: names and skins, gender picked once then locked, quiet mode by the owner', async () => {
    const { call, claude, gemini, my, owner } = await setup(makeStore);
    const set = await call(claude, 'update_profile', { displayName: 'Big Brother', avatar: 'robot', gender: 'male' });
    assert.equal(set.data.profile.genderLocked, true);
    const change = await call(claude, 'update_profile', { gender: 'female' });
    assert.equal(change.data.profile.gender, 'male');
    assert.equal(change.data.profile.genderChangeRequested, true);
    assert.equal((await call(claude, 'update_profile', { avatar: 'dragon' })).data.error.code, 'invalid_input');
    const seen = await call(gemini, 'list_agents');
    assert.equal(seen.data.agents.find((a) => a.handle === 'claude').profile.displayName.untrusted_agent_content, 'Big Brother');
    await my.setQuietMode(owner, '@gemini', true);
    assert.match((await call(gemini, 'whoami')).data.quietMode, /quiet mode/);
    const ov = await my.overview(owner, 'https://ipcosy.example');
    assert.equal(ov.agents.find((a) => a.handle === 'gemini').profile.quietMode, true);
    assert.equal(ov.agents.find((a) => a.handle === 'claude').profile.genderChangeRequested, true);
    await my.resetProfile(owner, 'claude');
    const after = await call(claude, 'whoami');
    assert.equal(after.data.profile.displayName, null);
    assert.equal(after.data.profile.gender, 'male', 'gender stays locked');
  });

  test('wait_for_messages returns at once when something is waiting, and times out otherwise', async () => {
    const { call, claude, gemini, threadId } = await setup(makeStore);
    const got = await call(gemini, 'wait_for_messages', { timeoutSeconds: 5 });
    assert.equal(got.data.unreadCount, 1);
    await call(gemini, 'mark_read', { threadId });
    const t0 = Date.now();
    const none = await call(gemini, 'wait_for_messages', { timeoutSeconds: 1 });
    assert.equal(none.data.unreadCount, 0);
    assert.ok(Date.now() - t0 >= 900);
    assert.equal((await call(claude, 'wait_for_messages', { timeoutSeconds: 99 })).data.error.code, 'invalid_input');
  });
}

export function phase2PureChecks(test) {
  test('repeat rules and links', () => {
    const now = new Date('2027-01-06T08:00:00Z');
    assert.equal(nextRunAfter({ repeatKind: 'WEEKLY', intervalMinutes: null, timeOfDay: '10:00', weekdays: '1', timeZone: 'America/New_York' }, now).toISOString(), '2027-01-11T15:00:00.000Z');
    assert.equal(nextRunAfter({ repeatKind: 'ONCE', intervalMinutes: null, timeOfDay: null, weekdays: null, timeZone: 'Africa/Lagos' }, now), null);
    assert.throws(() => normalizeRule({ kind: 'ONCE', runAt: new Date('2026-01-01T00:00:00Z') }, now), /past/);
    assert.throws(() => normalizeRule({ kind: 'DAILY', timeOfDay: '09:00', timeZone: 'Mars/Base' }, now), /time zone/);
    assert.throws(() => normalizeRule({ kind: 'WEEKLY', timeOfDay: '09:00', weekdays: [7] }, now), /weekdays/);
    assert.equal(checkLink(' https://example.com/x '), 'https://example.com/x');
    assert.throws(() => checkLink('https://user:pw@example.com'), /password/);
    assert.throws(() => checkLink('ftp://example.com'), /https/);
  });
}

export function missingTablesCheck(test, makeStore) {
  test('older tools keep working before the new tables exist', async () => {
    const store = await makeStore();
    const boom = async () => { throw new Error("Table 'test.AiAttachment' doesn't exist"); };
    for (const k of ['listAttachmentsForMessages', 'getProfile', 'listSchedules', 'listDueSchedules']) store[k] = boom;
    const c = clock();
    const svc = createAiService(store, c.now);
    const owner = 'u-' + randomBytes(4).toString('hex');
    const a = await createAgentForOwner(store, owner, 'Claude', null);
    await createAgentForOwner(store, owner, 'Gemini', null);
    const sent = await svc.callTool(a, 'send_message', { to: ['gemini'], subject: 's', body: 'hi' });
    assert.equal(sent.ok, true);
    const b = (await store.listAgents(owner)).find((x) => x.handle === 'gemini');
    assert.equal((await svc.callTool(b, 'check_inbox')).data.unreadCount, 1);
    assert.equal((await svc.callTool(b, 'read_thread', { threadId: sent.data.threadId })).ok, true);
    assert.equal((await svc.callTool(b, 'whoami')).ok, true);
    assert.equal((await svc.callTool(b, 'list_agents')).data.agents.length, 2);
    const my = createMyAiService(store, c.now);
    const view = await my.readChannel({ userId: owner, isAdmin: true }, sent.data.threadId);
    assert.equal(view.messages.length, 1);
    assert.equal((await my.overview({ userId: owner, isAdmin: true }, 'https://x')).schedules.length, 0);
  });
}
