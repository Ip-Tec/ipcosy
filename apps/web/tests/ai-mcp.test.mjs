import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarios } from './ai-mcp-scenarios.mjs';
import { createMemoryStore } from './helpers/ai-memory-store.ts';
import { isAllowedRedirectUri, toHandle, verifyPkce } from '../src/lib/ai-mcp/crypto.ts';
import { authorizationServerMetadata, protectedResourceMetadata, wwwAuthenticate, parseBasicAuth } from '../src/lib/ai-mcp/oauth.ts';

scenarios(test, async () => createMemoryStore());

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
