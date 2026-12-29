import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarios } from './ai-mcp-scenarios.mjs';
import { humanScenarios } from './ai-mcp-humans-scenarios.mjs';
import { createMemoryStore } from './helpers/ai-memory-store.ts';
import { isAllowedRedirectUri, toHandle, verifyPkce } from '../src/lib/ai-mcp/crypto.ts';
import { readLimitedText, parseFormBody, BodyTooLargeError } from '../src/lib/ai-mcp/body.ts';
import { authorizationServerMetadata, protectedResourceMetadata, wwwAuthenticate, parseBasicAuth } from '../src/lib/ai-mcp/oauth.ts';

scenarios(test, async () => createMemoryStore());
humanScenarios(test, async () => createMemoryStore());

test('redirect URI, handle and PKCE helpers', () => {
  assert.equal(isAllowedRedirectUri('https://chatgpt.com/connector_platform_oauth_redirect'), true);
  assert.equal(isAllowedRedirectUri('http://localhost:6274/oauth/callback'), true);
  assert.equal(isAllowedRedirectUri('http://example.com/cb'), false);
  assert.equal(isAllowedRedirectUri('javascript:alert(1)'), false);
  assert.equal(isAllowedRedirectUri('https://user:pw@example.com/cb'), false);
  assert.equal(toHandle('ChatGPT (OpenAI)'), 'chatgpt-openai');
  assert.equal(toHandle('!!!'), 'agent');
  // RFC 7636 appendix B example
  assert.equal(verifyPkce('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'), true);
  assert.equal(verifyPkce('short', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'), false);
});

test('OAuth discovery metadata points at this server', () => {
  const o = 'https://ipcosy.vercel.app';
  const as = authorizationServerMetadata(o);
  assert.equal(as.issuer, o);
  assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
  assert.equal(as.registration_endpoint, o + '/api/ai-mcp/oauth/register');
  const pr = protectedResourceMetadata(o);
  assert.equal(pr.resource, o + '/api/mcp');
  assert.deepEqual(pr.authorization_servers, [o]);
  assert.match(wwwAuthenticate(o, 'invalid_token'), /^Bearer resource_metadata="https:\/\/ipcosy\.vercel\.app\/\.well-known\/oauth-protected-resource\/api\/mcp".*error="invalid_token"$/);
  assert.deepEqual(parseBasicAuth('Basic ' + Buffer.from('abc:s%3Acret').toString('base64')), { clientId: 'abc', secret: 's:cret' });
});

test('body caps count bytes, not characters', async () => {
  const post = (body, headers = {}) => new Request('http://x.test/', { method: 'POST', body, headers });
  assert.equal(await readLimitedText(post('é'.repeat(5)), 10), 'é'.repeat(5)); // 10 bytes
  await assert.rejects(readLimitedText(post('é'.repeat(6)), 10), BodyTooLargeError); // 6 characters, 12 bytes
  await assert.rejects(readLimitedText(post('😀'.repeat(3)), 10), BodyTooLargeError); // 3 characters, 12 bytes
  await assert.rejects(readLimitedText(post('ok', { 'content-length': '999999' }), 10), BodyTooLargeError);
  assert.deepEqual(parseFormBody('a=1&b=%C3%A9', 'application/x-www-form-urlencoded'), { a: '1', b: 'é' });
  assert.deepEqual(parseFormBody('{"a":"1","n":2}', 'application/json'), { a: '1' });
  assert.deepEqual(parseFormBody('not json', 'application/json'), {});
});

test('Prisma store uses no raw SQL (TiDB Cloud may resolve unqualified tables against another database)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/lib/ai-mcp/prisma-store.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\$(queryRaw|executeRaw)/);
});
