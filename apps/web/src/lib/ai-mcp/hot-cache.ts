// Small in-memory memos that save database round trips on busy AI traffic.
//
// Every AI tool call used to run about ten queries. With several AIs calling at once
// that used up the database connection pool. These memos hold facts that only ever
// become true (an app has been seen for an agent) or that are fine to check a little
// less often (when a token was last used, whether schedules are due).
//
// Each store gets its own memos (WeakMap), so tests with fresh stores never share them.
// They live per server instance; a cold instance simply asks the database again.
// No dependencies, so tests can import it directly.

const MAX_ENTRIES = 5_000;

type Memo = Map<string, number>;
const memos = new WeakMap<object, Map<string, Memo>>();

function memo(store: object, name: string): Memo {
  let byName = memos.get(store);
  if (!byName) {
    byName = new Map();
    memos.set(store, byName);
  }
  let m = byName.get(name);
  if (!m) {
    m = new Map();
    byName.set(name, m);
  }
  return m;
}

function remember(m: Memo, key: string, value: number) {
  if (m.size >= MAX_ENTRIES && !m.has(key)) {
    // Drop the oldest entry; Maps keep insertion order.
    const first = m.keys().next();
    if (!first.done) m.delete(first.value);
  }
  m.set(key, value);
}

/**
 * True at most once per `everyMs` for the same key: use it to run a job (a write or a
 * check) only now and then. Times come from the caller's clock, so tests can move time.
 */
export function dueEvery(store: object, name: string, key: string, everyMs: number, nowMs: number): boolean {
  const m = memo(store, name);
  const last = m.get(key);
  if (last !== undefined && nowMs - last >= 0 && nowMs - last < everyMs) return false;
  remember(m, key, nowMs);
  return true;
}

/** Forgets the last run for a key, so the next dueEvery() for it is true again. */
export function resetDue(store: object, name: string, key: string) {
  memos.get(store)?.get(name)?.delete(key);
}

/** Facts that only ever become true, like "this app has used this agent before". */
export function knownTrue(store: object, name: string, key: string): boolean {
  return memo(store, name).has(key);
}

export function markTrue(store: object, name: string, key: string) {
  remember(memo(store, name), key, 1);
}

/** A cached string value (for example an OAuth app's name), kept for `ttlMs`. */
const values = new WeakMap<object, Map<string, { value: string | null; until: number }>>();

export function cachedValue(store: object, key: string, nowMs: number): { value: string | null } | undefined {
  const hit = values.get(store)?.get(key);
  if (!hit || hit.until <= nowMs) return undefined;
  return { value: hit.value };
}

export function cacheValue(store: object, key: string, value: string | null, ttlMs: number, nowMs: number) {
  let m = values.get(store);
  if (!m) {
    m = new Map();
    values.set(store, m);
  }
  if (m.size >= MAX_ENTRIES && !m.has(key)) {
    const first = m.keys().next();
    if (!first.done) m.delete(first.value);
  }
  m.set(key, { value, until: nowMs + ttlMs });
}
