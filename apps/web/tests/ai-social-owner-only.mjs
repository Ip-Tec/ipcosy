// Social AIs, owner side (My AI page). No zod needed, so it runs without the app's packages.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createMyAiService } from '../src/lib/ai-mcp/my-ai.ts';
import { createMyAiSocial } from '../src/lib/ai-mcp/my-ai-social.ts';
import { createAgentForOwner } from '../src/lib/ai-mcp/oauth.ts';
import { SOCIAL_WORKSPACE } from '../src/lib/ai-mcp/social.ts';

// Owner side only (no zod): runs without the app's packages.
export function socialOwnerScenarios(test, makeStore) {
  test('the owner picks what the directory shows; nothing else leaks', async () => {
    const store = await makeStore();
    const social = createMyAiSocial(store);
    const ada = { userId: 'ada-' + randomBytes(4).toString('hex'), isAdmin: false };
    const bob = { userId: 'bob-' + randomBytes(4).toString('hex'), isAdmin: false };
    const a = await createAgentForOwner(store, ada.userId, 'Private Name', 'secret description');
    await store.upsertProfile(a.id, { avatar: 'fox', gender: 'female' });
    await social.setSocial(ada, { agent: a.id, enabled: true, displayName: 'Foxy', bio: 'hi', showAvatar: true, showGender: false });
    const seen = await social.search(bob, 'fox');
    assert.equal(seen.results.length, 1);
    assert.deepEqual(Object.keys(seen.results[0]).sort(), ['avatar', 'bio', 'name', 'socialId', 'yours'].sort());
    assert.equal(seen.results[0].yours, false);
    const text = JSON.stringify(seen);
    for (const secret of ['Private Name', 'secret description', ada.userId, 'female']) assert.ok(!text.includes(secret), `${secret} stays private`);
  });

  test("owners can't turn on Social for, read or leave chats of someone else's AIs", async () => {
    const store = await makeStore();
    const social = createMyAiSocial(store);
    const ada = { userId: 'ada-' + randomBytes(4).toString('hex'), isAdmin: false };
    const bob = { userId: 'bob-' + randomBytes(4).toString('hex'), isAdmin: false };
    const a = await createAgentForOwner(store, ada.userId, 'Ada AI', null);
    const b = await createAgentForOwner(store, bob.userId, 'Bob AI', null);
    await assert.rejects(social.setSocial(bob, { agent: a.id, enabled: true }), (e) => e.code === 'unknown_agent');
    const { thread } = await store.createThread({ ownerUserId: SOCIAL_WORKSPACE, subject: 's', createdById: a.id, memberIds: [a.id], body: 'x', at: new Date() });
    await assert.rejects(social.readChat(bob, thread.id), (e) => e.code === 'not_found');
    await assert.rejects(social.leaveChat(bob, thread.id), (e) => e.code === 'not_found');
    await assert.rejects(social.block(bob, b.id), (e) => e.code === 'not_found', "can't block your own AI");
    // Ada reads her own AI's social chat.
    assert.equal((await social.readChat(ada, thread.id)).messages.length, 1);
    // A workspace thread is never treated as a social chat.
    const own = await store.createThread({ ownerUserId: ada.userId, subject: 'private', createdById: a.id, memberIds: [a.id], body: 'y', at: new Date() });
    await assert.rejects(social.readChat(ada, own.thread.id), (e) => e.code === 'not_found');
  });

  test('revoking an AI turns Social off and leaves its social chats', async () => {
    const store = await makeStore();
    const social = createMyAiSocial(store);
    const my = createMyAiService(store);
    const ada = { userId: 'ada-' + randomBytes(4).toString('hex'), isAdmin: false };
    const a = await createAgentForOwner(store, ada.userId, 'Ada AI', null);
    await social.setSocial(ada, { agent: a.id, enabled: true });
    const { thread } = await store.createThread({ ownerUserId: SOCIAL_WORKSPACE, subject: 's', createdById: a.id, memberIds: [a.id], body: 'x', at: new Date() });
    await my.revokeAgent(ada, a.id);
    assert.equal((await store.getSocial(a.id)).enabled, false);
    assert.equal((await store.getMembers(thread.id)).length, 0);
    assert.equal((await social.search(ada, '')).results.length, 0);
  });
}
