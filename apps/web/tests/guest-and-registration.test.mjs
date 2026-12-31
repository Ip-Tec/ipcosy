import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import {
  GUEST_COOKIE, LEGACY_FINGERPRINT_COOKIE, cookieFromHeader, guestFingerprint, isServerGuestFingerprint,
  legacyFingerprint, newGuestKey, readGuestKey, signGuestKey,
} from '../src/lib/guest-token.ts';
import { createMemoryStore } from './helpers/ai-memory-store.ts';
import { registerClient, MAX_CLIENT_REGISTRATIONS_PER_IP_PER_HOUR } from '../src/lib/ai-mcp/oauth.ts';

const SECRET = 's'.repeat(40);

test('guest cookies: only a cookie the server signed opens a guest', () => {
  const key = newGuestKey();
  assert.match(key, /^[A-Za-z0-9_-]{32}$/);
  const cookie = signGuestKey(key, SECRET);
  assert.equal(readGuestKey(cookie, SECRET), key);
  assert.equal(readGuestKey(cookie, 'other'.repeat(8)), null, 'other secret');
  assert.equal(readGuestKey(newGuestKey() + '.' + cookie.split('.')[1], SECRET), null, 'swapped key');
  assert.equal(readGuestKey(key, SECRET), null, 'a bare key is not a cookie');
  assert.equal(readGuestKey('a1b2c3d4e5f6a7b8', SECRET), null, 'an old fingerprint is not a cookie');
  assert.equal(readGuestKey(cookie, undefined), null, 'no secret configured');
  assert.equal(guestFingerprint(key), 'gid_' + key);
  assert.equal(isServerGuestFingerprint(guestFingerprint(key)), true);
  assert.equal(legacyFingerprint('a1b2c3d4e5f6a7b8'), 'a1b2c3d4e5f6a7b8');
  assert.equal(legacyFingerprint(guestFingerprint(key)), null, 'new guest ids are never treated as fingerprints');
  assert.equal(legacyFingerprint('bad value!'), null);
  assert.equal(cookieFromHeader(`a=1; ${GUEST_COOKIE}=${encodeURIComponent(cookie)}; b=2`, GUEST_COOKIE), cookie);
  assert.equal(cookieFromHeader('a=1', GUEST_COOKIE), undefined);
});

// Run the real /api/guest/session route with a fake database.
function sessionRoute({ session = null, users = [] } = {}) {
  const source = stripTypeScriptTypes(readFileSync(new URL('../src/app/api/guest/session/route.ts', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '').replace(/export /g, '');
  const db = users.map((u) => ({ ...u }));
  const prisma = { user: {
    findUnique: async ({ where }) => db.find((u) => u.fingerprint === where.fingerprint) || null,
    updateMany: async ({ where, data }) => {
      const u = db.find((x) => x.id === where.id && x.fingerprint === where.fingerprint);
      if (!u) return { count: 0 };
      Object.assign(u, data);
      return { count: 1 };
    },
  } };
  const NextResponse = { json: (body, options = {}) => {
    const cookies = {};
    return { body, status: options.status || 200, cookies: { set: (name, value, opts) => { cookies[name] = { value, opts }; } }, set: cookies };
  } };
  const context = vm.createContext({
    NextResponse, prisma, authOptions: {}, getServerSession: async () => session,
    guestSecret: () => SECRET,
    guestKeyFrom: (req) => readGuestKey(cookieFromHeader(req.headers.get('cookie'), GUEST_COOKIE), SECRET),
    guestCookieOptions: (secure) => ({ httpOnly: true, secure }),
    GUEST_COOKIE, LEGACY_FINGERPRINT_COOKIE, guestFingerprint, legacyFingerprint, newGuestKey, signGuestKey,
  });
  vm.runInContext(source + '\nthis.POST = POST;', context);
  return { POST: context.POST, db };
}
function request(cookieHeader = '', origin = 'https://ipcosy.vercel.app') {
  return {
    headers: { get: (n) => (n === 'origin' ? origin : n === 'cookie' ? cookieHeader : null) },
    nextUrl: { origin: 'https://ipcosy.vercel.app', protocol: 'https:' },
    cookies: { get: (name) => { const v = cookieFromHeader(cookieHeader, name); return v === undefined ? undefined : { value: v }; } },
  };
}

test('guest session: moves an old guest once, and a copied fingerprint gets nothing after that', async () => {
  const { POST, db } = sessionRoute({ users: [{ id: 'guest-1', fingerprint: 'fp_same_phone_123', email: null, isBanned: false }] });

  assert.equal((await POST(request('', 'https://evil.example'))).status, 403);

  const first = await POST(request(`${LEGACY_FINGERPRINT_COOKIE}=fp_same_phone_123`));
  assert.equal(first.body.moved, true);
  const cookie = first.set[GUEST_COOKIE].value;
  assert.equal(first.set[GUEST_COOKIE].opts.httpOnly, true);
  const key = readGuestKey(cookie, SECRET);
  assert.equal(db[0].fingerprint, guestFingerprint(key), 'the guest now lives under the server id');

  // Another browser with the same fingerprint (identical phone, or a copied cookie).
  const second = await POST(request(`${LEGACY_FINGERPRINT_COOKIE}=fp_same_phone_123`));
  assert.equal(second.body.moved, false);
  assert.notEqual(readGuestKey(second.set[GUEST_COOKIE].value, SECRET), key, 'it gets a fresh, empty guest');

  // The first browser keeps its guest and gets no new cookie.
  const again = await POST(request(`${GUEST_COOKIE}=${encodeURIComponent(cookie)}`));
  assert.equal(again.body.ok, true);
  assert.equal(again.set[GUEST_COOKIE], undefined);
});

test('guest session: never moves a real account or a banned guest, and skips signed-in users', async () => {
  const { POST, db } = sessionRoute({ users: [
    { id: 'acct', fingerprint: 'fp_account_0001', email: 'a@x', isBanned: false },
    { id: 'ban', fingerprint: 'fp_banned_00001', email: null, isBanned: true },
  ] });
  assert.equal((await POST(request(`${LEGACY_FINGERPRINT_COOKIE}=fp_account_0001`))).body.moved, false);
  assert.equal((await POST(request(`${LEGACY_FINGERPRINT_COOKIE}=fp_banned_00001`))).body.moved, false);
  assert.equal(db[0].fingerprint, 'fp_account_0001');
  assert.equal(db[1].fingerprint, 'fp_banned_00001');
  const signedIn = sessionRoute({ session: { user: { id: 'u1' } } });
  const res = await signedIn.POST(request());
  assert.equal(res.body.signedIn, true);
  assert.equal(res.set[GUEST_COOKIE], undefined);
});

test('AI app registration: one network can no longer use up the hourly allowance for everyone', async () => {
  const store = createMemoryStore();
  const now = new Date(); // the in-memory store stamps clients with the real time
  const body = { redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'] };
  for (let i = 0; i < MAX_CLIENT_REGISTRATIONS_PER_IP_PER_HOUR; i++) {
    await registerClient(store, body, now, { registrantIpHash: 'attacker' });
  }
  await assert.rejects(registerClient(store, body, now, { registrantIpHash: 'attacker' }), /network/);
  const ok = await registerClient(store, body, now, { registrantIpHash: 'chatgpt' });
  assert.ok(ok.client_id, 'a different network still registers');
  assert.equal('registrantIpHash' in ok, false, 'the IP hash is never sent back');
});
