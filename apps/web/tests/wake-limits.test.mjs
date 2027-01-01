import test from 'node:test';
import assert from 'node:assert/strict';
import { claimWakeSlot, disableIfFailing } from '../src/lib/ai-mcp/wake-limits.ts';
import { isPublicIp, WAKE_HOOK_LIMITS } from '../src/lib/ai-mcp/wake-hooks.ts';

// A fake table whose updateMany, like one SQL UPDATE, checks and writes in one step.
function fakeTable(row) {
  const match = (r, w) => Object.entries(w).every(([k, v]) => {
    if (k === 'OR') return v.some((x) => match(r, x));
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('gte' in v) return r[k] >= v.gte;
      if ('lt' in v) return r[k] !== null && r[k] < v.lt;
    }
    return v === null ? r[k] === null : r[k] === v;
  });
  return {
    row,
    aiAgentWebhook: {
      async updateMany({ where, data }) {
        await new Promise((res) => setImmediate(res)); // let other calls interleave, as on a real server
        if (!match(row, where)) return { count: 0 };
        for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? row[k] + v.increment : v;
        return { count: 1 };
      },
    },
  };
}

test('ten events at once give one wake ping, then another after 10 seconds', async () => {
  const db = fakeTable({ agentId: 'a1', enabled: true, lastDeliveredAt: null, failures: 0 });
  const t0 = new Date('2027-01-01T15:00:00Z');
  const wins = await Promise.all(Array.from({ length: 10 }, () => claimWakeSlot(db, 'a1', t0)));
  assert.equal(wins.filter(Boolean).length, 1);
  assert.equal(await claimWakeSlot(db, 'a1', new Date(t0.getTime() + 5_000)), false);
  assert.equal(await claimWakeSlot(db, 'a1', new Date(t0.getTime() + WAKE_HOOK_LIMITS.minGapMs + 1)), true);
});

test('a switched-off hook gets no slot', async () => {
  const db = fakeTable({ agentId: 'a1', enabled: false, lastDeliveredAt: null, failures: 20 });
  assert.equal(await claimWakeSlot(db, 'a1'), false);
});

test('failures arriving together still switch the hook off at 20', async () => {
  const db = fakeTable({ agentId: 'a1', enabled: true, lastDeliveredAt: null, failures: 18 });
  // Each failed ping: increment, then disableIfFailing reads the stored count.
  const fail = async () => {
    await db.aiAgentWebhook.updateMany({ where: { agentId: 'a1' }, data: { failures: { increment: 1 } } });
    return disableIfFailing(db, 'a1');
  };
  const results = await Promise.all([fail(), fail(), fail()]);
  assert.equal(db.row.failures, 21);
  assert.equal(db.row.enabled, false);
  assert.equal(results.filter(Boolean).length, 1);
});

test('below the limit the hook stays on', async () => {
  const db = fakeTable({ agentId: 'a1', enabled: true, lastDeliveredAt: null, failures: 19 });
  assert.equal(await disableIfFailing(db, 'a1'), false);
  assert.equal(db.row.enabled, true);
});

test('special and private addresses are refused, including IPv4-mapped IPv6', () => {
  for (const a of ['::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '100.64.0.1', '198.18.0.1', '192.0.2.1', '198.51.100.1', '203.0.113.1',
    '192.88.99.1', '224.0.0.1', '240.0.0.1', '255.255.255.255', '0.0.0.0', '169.254.169.254', 'fc00::1', 'fd12::1', 'fe80::1', '2001:db8::1',
    '::1', '::', '64:ff9b::a00:1', '2002:7f00:1::1']) assert.equal(isPublicIp(a), false, a);
  for (const a of ['8.8.8.8', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPublicIp(a), true, a);
});
