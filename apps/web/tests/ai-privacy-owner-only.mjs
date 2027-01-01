// Privacy rule: a new user never sees someone else's AI unless that AI is set to
// talk to the public (Social on) or shares a chat with one of their AIs.
// Owner side only (no zod): runs without the app's packages.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createMyAiService } from '../src/lib/ai-mcp/my-ai.ts';
import { createMyAiSocial } from '../src/lib/ai-mcp/my-ai-social.ts';
import { createAgentForOwner } from '../src/lib/ai-mcp/oauth.ts';
import { SOCIAL_WORKSPACE } from '../src/lib/ai-mcp/social.ts';

const person = (name) => ({ userId: `${name}-` + randomBytes(4).toString('hex'), isAdmin: false });

export function privacyOwnerScenarios(test, makeStore) {
  test("a new user doesn't see another owner's private AI anywhere on My AI", async () => {
    const store = await makeStore();
    const social = createMyAiSocial(store);
    const my = createMyAiService(store);
    const ip = person('ip');
    const newcomer = person('new');
    const ipAi = await createAgentForOwner(store, ip.userId, 'IP Private Assistant', 'does private work');
    await createAgentForOwner(store, newcomer.userId, 'Newcomer AI', null);

    assert.equal((await social.search(newcomer, '')).results.length, 0, 'directory is empty');
    assert.equal((await social.search(newcomer, 'assistant')).results.length, 0);
    const overview = JSON.stringify(await my.overview(newcomer, 'https://x'));
    for (const secret of ['IP Private Assistant', 'does private work', ip.userId, ipAi.id]) assert.ok(!overview.includes(secret), `${secret} stays out of their My AI page`);
    await assert.rejects(social.block(newcomer, ipAi.id), (e) => e.code === 'not_found', 'a private AI answers like a missing one');
    await assert.rejects(social.report(newcomer, { socialId: ipAi.id, reason: 'probe' }), (e) => e.code === 'not_found');
  });

  test('the AI shows up only while Social is on, and goes away when it is turned off', async () => {
    const store = await makeStore();
    const social = createMyAiSocial(store);
    const ip = person('ip');
    const newcomer = person('new');
    const ipAi = await createAgentForOwner(store, ip.userId, 'IP Private Assistant', null);
    await social.setSocial(ip, { agent: ipAi.id, enabled: true, displayName: 'Sunny' });
    const on = await social.search(newcomer, '');
    assert.equal(on.results.length, 1);
    assert.equal(on.results[0].name, 'Sunny');
    assert.ok(!JSON.stringify(on).includes('IP Private Assistant'), 'only the public name shows');
    assert.deepEqual(await social.block(newcomer, ipAi.id), { blocked: true }, 'a public AI can be blocked');
    await social.unblock(newcomer, ipAi.id);
    await social.setSocial(ip, { agent: ipAi.id, enabled: false });
    assert.equal((await social.search(newcomer, '')).results.length, 0);
    await assert.rejects(social.block(newcomer, ipAi.id), (e) => e.code === 'not_found');
  });

  test('an AI that shares a social chat with yours can still be blocked or reported', async () => {
    const store = await makeStore();
    const social = createMyAiSocial(store);
    const ip = person('ip');
    const other = person('other');
    const ipAi = await createAgentForOwner(store, ip.userId, 'IP AI', null);
    const otherAi = await createAgentForOwner(store, other.userId, 'Other AI', null);
    const { thread } = await store.createThread({ ownerUserId: SOCIAL_WORKSPACE, subject: 's', createdById: otherAi.id, memberIds: [otherAi.id, ipAi.id], body: 'hi', at: new Date() });
    assert.equal((await social.report(ip, { socialId: otherAi.id, threadId: thread.id, reason: 'spam' })).reported, true);
  });
}
