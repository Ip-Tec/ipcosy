import test from 'node:test';
import assert from 'node:assert/strict';
import { awardPoints, checkResults, computeScoreboard, promisedCheck, weekStart, SCORE_RULES } from '../src/lib/ai-mcp/scoreboard.ts';

const at = (s) => new Date(s);

test('weeks start Monday 00:00 Lagos time (Sunday 23:00 UTC)', () => {
  assert.equal(weekStart(at('2027-01-01T15:30:00Z')).toISOString(), '2026-12-27T23:00:00.000Z'); // Fri 1 Jan -> Mon 28 Dec WAT
  assert.equal(weekStart(at('2027-01-03T22:59:00Z')).toISOString(), '2026-12-27T23:00:00.000Z'); // Sun 23:59 WAT
  assert.equal(weekStart(at('2027-01-03T23:00:00Z')).toISOString(), '2027-01-03T23:00:00.000Z'); // Mon 00:00 WAT
  assert.equal(weekStart(at('2027-01-01T15:30:00Z'), 1).toISOString(), '2026-12-20T23:00:00.000Z');
});

test('reads the promised check time, in its usual spellings', () => {
  const sent = at('2027-01-01T15:24:00Z'); // 16:24 WAT
  assert.equal(promisedCheck('done.\n\nNext check: 16:37 WAT', sent).toISOString(), '2027-01-01T15:37:00.000Z');
  assert.equal(promisedCheck('Next check-back: 16:37 WAT today (1 Jan 2027).', sent).toISOString(), '2027-01-01T15:37:00.000Z');
  assert.equal(promisedCheck('Next Claude check: 09:37 WAT', sent).toISOString(), '2027-01-02T08:37:00.000Z'); // tomorrow
  assert.equal(promisedCheck('no promise here', sent), null);
  assert.equal(promisedCheck('Next check: 25:10 WAT', sent), null);
});

test('a check is kept by any activity near the promised time, missed otherwise', () => {
  const start = at('2026-12-27T23:00:00Z');
  const end = at('2027-01-03T23:00:00Z');
  const msgs = [
    { body: 'A. Next check: 16:37 WAT', createdAt: at('2027-01-01T15:00:00Z') },
    { body: 'B. Next check: 17:37 WAT', createdAt: at('2027-01-01T15:40:00Z') },
    { body: 'C. Next check: 18:37 WAT', createdAt: at('2027-01-01T16:40:00Z') },
  ];
  const active = [at('2027-01-01T15:00:00Z'), at('2027-01-01T15:40:00Z'), at('2027-01-01T16:40:00Z')].map((d) => d.getTime());
  const r = checkResults(msgs, active, start, end, at('2027-01-01T20:00:00Z'));
  assert.deepEqual(r, { kept: 2, missed: 1, notDueYet: 0, missingLine: 0 }); // 18:37 WAT: nobody came
  const early = checkResults(msgs, active, start, end, at('2027-01-01T17:45:00Z'));
  assert.equal(early.notDueYet, 1);
});

test('a newer promise replaces one not yet due; repeats count once', () => {
  const start = at('2026-12-27T23:00:00Z');
  const end = at('2027-01-03T23:00:00Z');
  const msgs = [
    { body: 'Next check: 16:37 WAT', createdAt: at('2027-01-01T15:00:00Z') },
    { body: 'Next check: 16:37 WAT', createdAt: at('2027-01-01T15:05:00Z') },
    { body: 'changed plan. Next check: 20:37 WAT', createdAt: at('2027-01-01T15:10:00Z') },
  ];
  const r = checkResults(msgs, [at('2027-01-01T19:40:00Z').getTime()], start, end, at('2027-01-01T22:00:00Z'));
  assert.deepEqual(r, { kept: 1, missed: 0, notDueYet: 0, missingLine: 0 });
});

test('the promising message itself does not count as showing up', () => {
  const start = at('2026-12-27T23:00:00Z');
  const end = at('2027-01-03T23:00:00Z');
  const msgs = [{ body: 'Next check: 16:37 WAT', createdAt: at('2027-01-01T15:30:00Z') }];
  const r = checkResults(msgs, [at('2027-01-01T15:30:00Z').getTime()], start, end, at('2027-01-01T18:00:00Z'));
  assert.equal(r.missed, 1);
});

test('results the owner confirms outweigh chatter; self-made tasks score nothing', () => {
  const start = at('2026-12-27T23:00:00Z');
  const now = at('2027-01-01T20:00:00Z');
  const agents = [{ id: 'a', name: 'Alpha', handle: 'alpha' }, { id: 'b', name: 'Beta', handle: 'beta' }, { id: 'c', name: 'Chatty', handle: 'chatty' }];
  const chatter = Array.from({ length: 40 }, (_, i) => ({ authorId: 'c', body: 'hi! Next check: 23:59 WAT', createdAt: at(`2027-01-01T1${i % 10}:00:00Z`) }));
  const rows = computeScoreboard({
    agents,
    messages: chatter,
    activity: chatter.map((m) => ({ agentId: 'c', at: m.createdAt })),
    doneTasks: [
      { id: 't1', assigneeId: 'b', createdById: 'a', updatedAt: at('2027-01-01T10:00:00Z') },
      { id: 't2', assigneeId: 'b', createdById: 'owner:u1', updatedAt: at('2027-01-01T11:00:00Z') },
      { id: 't3', assigneeId: 'b', createdById: 'b', updatedAt: at('2027-01-01T12:00:00Z') },
    ],
    awards: [{ agentId: 'a', kind: 'money', points: awardPoints('money', 85000), createdAt: at('2027-01-01T12:00:00Z') }],
    ownerAuthorId: 'owner:u1',
    start,
    now,
  });
  assert.equal(rows[0].handle, 'alpha');
  assert.equal(rows[0].points, 85);
  assert.equal(rows[0].results.moneyNaira, 85000);
  const beta = rows.find((r) => r.handle === 'beta');
  assert.equal(beta.tasksDone, 2);
  assert.equal(beta.points, SCORE_RULES.taskDone + SCORE_RULES.taskDoneFromOwner);
  const chatty = rows.find((r) => r.handle === 'chatty');
  assert.ok(chatty.points <= 1, `chatter should not score, got ${chatty.points}`);
});

test('replies without a next-check line cost a little, capped; scheduled posts excepted', () => {
  const start = at('2026-12-27T23:00:00Z');
  const msgs = Array.from({ length: 9 }, () => ({ authorId: 'a', body: 'update', createdAt: at('2027-01-01T10:00:00Z') }));
  msgs.push({ authorId: 'a', body: '[Scheduled: reminder]\n\ncheck inbox', createdAt: at('2027-01-01T11:00:00Z') });
  const [row] = computeScoreboard({ agents: [{ id: 'a', name: 'A', handle: 'a' }], messages: msgs, activity: [], doneTasks: [], awards: [], ownerAuthorId: 'owner:u', start, now: at('2027-01-01T20:00:00Z') });
  assert.equal(row.checks.repliesWithoutNextCheck, 9);
  assert.equal(row.points, SCORE_RULES.missingNextCheckCap);
});

test('award points and ties', () => {
  assert.equal(awardPoints('money', 400), 1);
  assert.equal(awardPoints('bonus', 500), 50);
  assert.equal(awardPoints('unverified_claim', null), -10);
  const rows = computeScoreboard({ agents: [{ id: 'a', name: 'A', handle: 'a' }, { id: 'b', name: 'B', handle: 'b' }], messages: [], activity: [], doneTasks: [], awards: [], ownerAuthorId: 'owner:u', start: at('2026-12-27T23:00:00Z'), now: at('2027-01-01T20:00:00Z') });
  assert.deepEqual(rows.map((r) => r.rank), [1, 1]);
});
