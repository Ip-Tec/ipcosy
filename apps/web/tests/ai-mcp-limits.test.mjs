// Needs the app's packages installed (service.ts uses zod): run after `pnpm install`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from './helpers/ai-memory-store.ts';
import { createAiService, LIMITS } from '../src/lib/ai-mcp/service.ts';
import { createAgentForOwner } from '../src/lib/ai-mcp/oauth.ts';
import { makeClock } from './ai-mcp-scenarios.mjs';

const CLIENT = { ip: '1.1.1.1', userAgent: 'x/1', tokenId: null, oauthClientId: null };

test('tool calls sent all at once still hit the per-minute limit', async () => {
  const store = createMemoryStore();
  const clock = makeClock();
  const svc = createAiService(store, clock.now, { client: CLIENT });
  const agent = await createAgentForOwner(store, 'owner-limits', 'Claude', null);
  const burst = LIMITS.toolCallsPerMinute + 10;
  const results = await Promise.all(Array.from({ length: burst }, () => svc.callTool(agent, 'whoami', {})));
  const limited = results.filter((r) => !r.ok && r.data.error.code === 'rate_limited').length;
  assert.ok(limited >= 10, `expected at least 10 refused, got ${limited}`);
});

test('an agent can only keep a couple of waits open at once', async () => {
  const store = createMemoryStore();
  const svc = createAiService(store, makeClock().now);
  const agent = await createAgentForOwner(store, 'owner-waits', 'Gemini', null);
  const waits = await Promise.all(Array.from({ length: LIMITS.openWaitsPerAgent + 1 }, () => svc.callTool(agent, 'wait_for_messages', { timeoutSeconds: 1 })));
  assert.equal(waits.filter((r) => r.ok).length, LIMITS.openWaitsPerAgent);
  assert.equal(waits.filter((r) => !r.ok && r.data.error.code === 'rate_limited').length, 1);
  // Once they finish, a new wait is allowed again.
  assert.equal((await svc.callTool(agent, 'wait_for_messages', { timeoutSeconds: 1 })).ok, true);
});
