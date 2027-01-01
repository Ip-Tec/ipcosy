// The in-memory memos that save database round trips on busy AI traffic. No packages needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheValue, cachedValue, dueEvery, knownTrue, markTrue, resetDue } from '../src/lib/ai-mcp/hot-cache.ts';

test('dueEvery runs a job at most once per interval, per key and per store', () => {
  const store = {};
  assert.equal(dueEvery(store, 'job', 'a', 1000, 0), true);
  assert.equal(dueEvery(store, 'job', 'a', 1000, 500), false);
  assert.equal(dueEvery(store, 'job', 'b', 1000, 500), true, 'other keys are separate');
  assert.equal(dueEvery({}, 'job', 'a', 1000, 500), true, 'other stores are separate');
  assert.equal(dueEvery(store, 'job', 'a', 1000, 1000), true);
  resetDue(store, 'job', 'a');
  assert.equal(dueEvery(store, 'job', 'a', 1000, 1001), true);
  assert.equal(dueEvery(store, 'job', 'a', 1000, 10), true, 'a clock that moved back never blocks the job');
});

test('known facts stay known; cached values expire', () => {
  const store = {};
  assert.equal(knownTrue(store, 'seen', 'x'), false);
  markTrue(store, 'seen', 'x');
  assert.equal(knownTrue(store, 'seen', 'x'), true);
  assert.equal(knownTrue({}, 'seen', 'x'), false);
  cacheValue(store, 'name', 'ChatGPT', 100, 0);
  assert.deepEqual(cachedValue(store, 'name', 50), { value: 'ChatGPT' });
  assert.equal(cachedValue(store, 'name', 100), undefined);
  cacheValue(store, 'none', null, 100, 0);
  assert.deepEqual(cachedValue(store, 'none', 1), { value: null }, 'a missing name is cached too');
});
