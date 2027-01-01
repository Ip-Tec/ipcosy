import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createDecipheriv, createHmac, createPublicKey, verify } from 'node:crypto';
import { encryptPayload, generateVapidKeys, isKnownPushEndpoint, sendWebPush, vapidAuthorization } from '../src/lib/ai-mcp/webpush.ts';

const b = (s) => Buffer.from(s, 'base64url');

// RFC 8291 Appendix A example.
const RFC = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  result:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

// Receiver side, written from the RFC, to check round trips with random keys.
function decrypt(body, uaPrivate, uaPublic, auth) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const ct = body.subarray(21 + idlen);
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(uaPrivate);
  const secret = ecdh.computeSecret(asPublic);
  const h = (k, d) => createHmac('sha256', k).update(d).digest();
  const ikm = h(h(auth, secret), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const prk = h(salt, ikm);
  const cek = h(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'latin1')).subarray(0, 16);
  const nonce = h(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'latin1')).subarray(0, 12);
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const out = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(out[out.length - 1], 2, 'last-record delimiter');
  return out.subarray(0, out.length - 1);
}

test('encryption matches the RFC 8291 example byte for byte', () => {
  const out = encryptPayload(b(RFC.plaintext), { p256dh: RFC.uaPublic, auth: RFC.auth }, { salt: b(RFC.salt), senderPrivateKey: b(RFC.asPrivate) });
  assert.equal(out.toString('base64url'), RFC.result);
});

test('random-key round trip decrypts to the same JSON', () => {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const auth = Buffer.alloc(16, 7);
  const msg = Buffer.from(JSON.stringify({ title: 'Hi', url: '/my-ai' }));
  const out = encryptPayload(msg, { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') });
  assert.deepEqual(decrypt(out, ua.getPrivateKey(), ua.getPublicKey(), auth), msg);
});

test('VAPID JWT is a valid ES256 signature for the push origin', () => {
  const keys = generateVapidKeys();
  const h = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', { ...keys, subject: 'https://ipcosy.vercel.app' }, 1_800_000_000);
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h);
  assert.ok(m);
  assert.equal(m[4], keys.publicKey);
  const claims = JSON.parse(Buffer.from(m[2], 'base64url'));
  assert.equal(claims.aud, 'https://fcm.googleapis.com');
  assert.equal(claims.exp, 1_800_000_000 + 12 * 3600);
  const pub = b(keys.publicKey);
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, b(m[3])));
});

test('only real push services are contacted', async () => {
  assert.ok(isKnownPushEndpoint('https://fcm.googleapis.com/fcm/send/x'));
  assert.ok(isKnownPushEndpoint('https://web.push.apple.com/abc'));
  assert.ok(isKnownPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'));
  assert.ok(!isKnownPushEndpoint('http://fcm.googleapis.com/x'));
  assert.ok(!isKnownPushEndpoint('https://evil.example.com/fcm.googleapis.com'));
  assert.ok(!isKnownPushEndpoint('https://fcm.googleapis.com.evil.com/x'));
  assert.ok(!isKnownPushEndpoint('https://169.254.169.254/latest'));
  let called = false;
  const r = await sendWebPush({ endpoint: 'https://10.0.0.1/x', p256dh: 'x', auth: 'y' }, {}, { ...generateVapidKeys(), subject: 'mailto:a@b.c' }, { fetchImpl: async () => { called = true; return new Response(null, { status: 201 }); } });
  assert.equal(called, false);
  assert.equal(r.ok, false);
});

test('410 from the push service marks the subscription gone', async () => {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: ua.getPublicKey().toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') };
  const vapid = { ...generateVapidKeys(), subject: 'mailto:a@b.c' };
  let seen;
  const ok = await sendWebPush(sub, { title: 't' }, vapid, { fetchImpl: async (url, init) => { seen = init; return new Response(null, { status: 201 }); } });
  assert.deepEqual(ok, { ok: true, status: 201 });
  assert.equal(seen.headers['Content-Encoding'], 'aes128gcm');
  assert.equal(seen.redirect, 'manual');
  const gone = await sendWebPush(sub, { title: 't' }, vapid, { fetchImpl: async () => new Response(null, { status: 410 }) });
  assert.deepEqual(gone, { ok: false, status: 410, gone: true });
});
