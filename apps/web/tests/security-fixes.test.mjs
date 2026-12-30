import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { validHmacSha512, paidEnough, sameOriginUrl, metadataUserId } from '../src/lib/payment-checks.ts';
import { signSocketToken, verifySocketToken } from '../../../packages/ip-socket/src/token.ts';

const SECRET = 'x'.repeat(40);

test('socket tickets: valid, expired, tampered and wrong-secret tickets', () => {
  const now = Date.UTC(2026, 11, 30, 12);
  const token = signSocketToken('user-1', SECRET, 120, now);
  assert.equal(verifySocketToken(token, SECRET, now + 1000), 'user-1');
  assert.equal(verifySocketToken(token, SECRET, now + 121_000), null, 'expired');
  assert.equal(verifySocketToken(token, 'y'.repeat(40), now), null, 'other secret');
  const [body, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ uid: 'victim', exp: 9999999999 })).toString('base64url');
  assert.equal(verifySocketToken(`${forged}.${sig}`, SECRET, now), null, 'swapped body');
  assert.equal(verifySocketToken(`${body}.${sig}x`, SECRET, now), null, 'bad signature');
  assert.equal(verifySocketToken('victim-user-id', SECRET, now), null, 'a bare user id is not a ticket');
  assert.equal(verifySocketToken(token, undefined, now), null, 'no secret configured');
  assert.equal(verifySocketToken(token, 'short', now), null, 'short secret');
  assert.throws(() => signSocketToken('user-1', 'short'));
});

test('webhook signatures need a secret and an exact match', () => {
  const body = '{"event":"charge.success"}';
  const good = createHmac('sha512', 'secret').update(body).digest('hex');
  assert.equal(validHmacSha512(body, good, 'secret'), true);
  assert.equal(validHmacSha512(body, good.toUpperCase(), 'secret'), true);
  assert.equal(validHmacSha512(body + ' ', good, 'secret'), false);
  // Before the fix, a missing secret meant HMAC with "" and anyone could sign.
  const emptyKey = createHmac('sha512', '').update(body).digest('hex');
  assert.equal(validHmacSha512(body, emptyKey, undefined), false);
  assert.equal(validHmacSha512(body, emptyKey, ''), false);
  assert.equal(validHmacSha512(body, null, 'secret'), false);
  assert.equal(validHmacSha512(body, 'abc', 'secret'), false);
});

test('payments must cover the full price in naira', () => {
  assert.equal(paidEnough(45000, 'NGN', 45000), true);
  assert.equal(paidEnough('45000', 'ngn', 45000), true);
  assert.equal(paidEnough(50000, undefined, 45000), true);
  assert.equal(paidEnough(100, 'NGN', 45000), false, '₦1 payment');
  assert.equal(paidEnough(45000, 'USD', 45000), false, 'other currency');
  assert.equal(paidEnough(undefined, 'NGN', 45000), false);
  assert.equal(paidEnough('abc', 'NGN', 45000), false);
  assert.equal(paidEnough(1, 'NGN', 0), false, 'a zero price never passes');
});

test('payment return address stays on our site', () => {
  const origin = 'https://ipcosy.vercel.app';
  assert.equal(sameOriginUrl('https://ipcosy.vercel.app/profile?x=1', origin, '/profile'), 'https://ipcosy.vercel.app/profile?x=1');
  assert.equal(sameOriginUrl('/settings', origin, '/profile'), 'https://ipcosy.vercel.app/settings');
  assert.equal(sameOriginUrl('https://evil.example/phish', origin, '/profile'), 'https://ipcosy.vercel.app/profile');
  assert.equal(sameOriginUrl('//evil.example/x', origin, '/profile'), 'https://ipcosy.vercel.app/profile');
  assert.equal(sameOriginUrl(undefined, origin, '/profile'), 'https://ipcosy.vercel.app/profile');
});

test('metadata user id is read from object, string and custom fields', () => {
  assert.equal(metadataUserId({ userId: 'u1' }), 'u1');
  assert.equal(metadataUserId('{"userId":"u2"}'), 'u2');
  assert.equal(metadataUserId({ custom_fields: [{ variable_name: 'userId', value: 'u3' }] }), 'u3');
  assert.equal(metadataUserId('not json'), undefined);
  assert.equal(metadataUserId({ userId: 7 }), undefined);
});

// Run the real Paystack webhook route with doubles for the database and Next.js.
function paystackRoute(env) {
  const source = stripTypeScriptTypes(readFileSync(new URL('../src/app/api/webhooks/paystack/route.ts', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '').replace(/export /g, '');
  const upgrades = [];
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} }, process: { env }, validHmacSha512, paidEnough, metadataUserId,
    premiumPriceKobo: async () => 45000,
    prisma: { user: { findUnique: async () => null, update: async ({ where }) => { upgrades.push(where.id); return {}; } } },
    NextResponse: { json: (body, options = {}) => ({ body, status: options.status || 200 }) },
  });
  vm.runInContext(source + '\nthis.POST = POST;', context);
  return { POST: context.POST, upgrades };
}
function webhookRequest(body, signature) {
  return { text: async () => body, headers: { get: (name) => (name === 'x-paystack-signature' ? signature : null) } };
}

test('Paystack webhook: refuses without a secret, ignores underpayment, upgrades on full price', async () => {
  const charge = (amount) => JSON.stringify({ event: 'charge.success', data: { amount, currency: 'NGN', metadata: { userId: 'u1' } } });
  const sign = (body, key) => createHmac('sha512', key).update(body).digest('hex');

  const noSecret = paystackRoute({});
  const forged = charge(45000);
  assert.equal((await noSecret.POST(webhookRequest(forged, sign(forged, '')))).status, 503);
  assert.deepEqual(noSecret.upgrades, []);

  const api = paystackRoute({ PAYSTACK_SECRET_KEY: 'sk_test' });
  assert.equal((await api.POST(webhookRequest(forged, sign(forged, 'wrong')))).status, 401);
  const cheap = charge(100);
  assert.equal((await api.POST(webhookRequest(cheap, sign(cheap, 'sk_test')))).status, 200);
  assert.deepEqual(api.upgrades, [], 'a ₦1 payment must not unlock Premium');
  assert.equal((await api.POST(webhookRequest(forged, sign(forged, 'sk_test')))).status, 200);
  assert.deepEqual(api.upgrades, ['u1']);
});

// Run the real live-chat socket server logic with a fake database and sockets.
function socketServer(env, db) {
  const source = stripTypeScriptTypes(readFileSync(new URL('../../server/src/index.ts', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace(/\nconst port = [\s\S]*$/, '\n');
  const created = [];
  const prisma = {
    user: { findUnique: async ({ where }) => db.users.find((u) => u.id === where.id) || null },
    chat: { findUnique: async ({ where }) => db.chats.find((c) => c.id === where.id) || null, upsert: async () => null, findFirst: async () => null, create: async () => null },
    chatBlock: { findUnique: async () => null },
    message: { create: async ({ data }) => { created.push(data); return { id: 'm' + created.length, ...data }; } },
    notification: { create: async () => ({}) },
    chatParticipant: { findMany: async () => [] },
  };
  class IpServer { constructor() { this.wss = { clients: new Set() }; } }
  const context = vm.createContext({ console: { log() {}, warn() {}, error() {} }, process: { env, exit() {} }, prisma, ChatType: { ANONYMOUS: 'ANONYMOUS', DM: 'DM' }, IpServer, verifySocketToken, JSON, Date, URL });
  vm.runInContext(source + '\nthis.server = new ChatServer(0);', context);
  return { server: context.server, created };
}
function fakeSocket() { const sent = []; return { sent, readyState: 1, send: (d) => sent.push(JSON.parse(d)) }; }

test('socket server: a bare user id is not trusted, and private chats need membership', async () => {
  const db = {
    users: [{ id: 'alice', email: 'a@x', username: 'alice' }, { id: 'bob', email: 'b@x', username: 'bob' }, { id: 'eve', email: 'e@x', username: 'eve' }],
    chats: [{ id: 'dm-ab', isGroup: false, type: 'DM', participants: [{ userId: 'alice' }, { userId: 'bob' }] }],
  };
  const { server, created } = socketServer({ SOCKET_TOKEN_SECRET: SECRET }, db);

  // Old attack: claim to be Alice by sending her id.
  const attacker = fakeSocket();
  await server.onMessage(attacker, { visitorId: 'alice', chatId: 'dm-ab', text: 'hi from "alice"' });
  assert.equal(created.length, 0);

  // A real ticket for Eve can't post into Alice and Bob's DM.
  const eve = fakeSocket();
  await server.onMessage(eve, { type: 'identify', token: signSocketToken('eve', SECRET) });
  await server.onMessage(eve, { visitorId: 'alice', chatId: 'dm-ab', text: 'sneaky' });
  assert.equal(created.length, 0);
  assert.match(eve.sent.at(-1).message, /member/);

  // Alice, with her own ticket, can.
  const alice = fakeSocket();
  await server.onMessage(alice, { type: 'identify', token: signSocketToken('alice', SECRET) });
  await server.onMessage(alice, { chatId: 'dm-ab', text: 'hello bob', metadata: { ip: '1.2.3.4' } });
  assert.equal(created.length, 1);
  assert.equal(created[0].userId, 'alice');
  assert.equal(created[0].ipAddress, undefined, 'browser-sent IPs are not stored');

  // Without SOCKET_TOKEN_SECRET nobody can send.
  const off = socketServer({}, db);
  const s = fakeSocket();
  await off.server.onMessage(s, { type: 'identify', token: signSocketToken('alice', SECRET) });
  await off.server.onMessage(s, { chatId: 'dm-ab', text: 'x' });
  assert.equal(off.created.length, 0);
});
