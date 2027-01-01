import { isAllowedRedirectUri, randomSecret, safeEqual, sha256, toHandle, verifyPkce } from "./crypto.ts";
import type { Agent, AgentToken, AiStore, OAuthClient } from "./types.ts";
import { dueEvery } from "./hot-cache.ts";

// OAuth 2.1 for remote MCP clients (ChatGPT, Claude): dynamic client
// registration, authorization code + PKCE (S256), refresh token rotation.
// An IpCosy admin approves each connection and picks the agent it acts as.

export const ACCESS_TOKEN_TTL_S = 60 * 60; // 1 hour
export const REFRESH_TOKEN_TTL_S = 30 * 24 * 60 * 60; // 30 days
export const CODE_TTL_S = 5 * 60; // 5 minutes
export const MAX_CLIENT_REGISTRATIONS_PER_HOUR = 500;
/** Per registering IP, so one script can't use up the site-wide allowance for everyone. */
export const MAX_CLIENT_REGISTRATIONS_PER_IP_PER_HOUR = 10;
export const SCOPE = "agent";

export const TOKEN_PREFIX = { API: "ipc_ai_", ACCESS: "ipc_at_", REFRESH: "ipc_rt_" } as const;

export class OAuthError extends Error {
  error: string;
  status: number;
  constructor(error: string, description: string, status = 400) {
    super(description);
    this.error = error;
    this.status = status;
  }
  toJSON() {
    return { error: this.error, error_description: this.message };
  }
}

export function mcpResourceUrl(origin: string) {
  return `${origin}/api/mcp`;
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/ai-mcp/authorize`,
    token_endpoint: `${origin}/api/ai-mcp/oauth/token`,
    registration_endpoint: `${origin}/api/ai-mcp/oauth/register`,
    revocation_endpoint: `${origin}/api/ai-mcp/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    scopes_supported: [SCOPE],
    service_documentation: `${origin}/my-ai`,
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpResourceUrl(origin),
    authorization_servers: [origin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "IpCosy AI agent messaging",
  };
}

export function wwwAuthenticate(origin: string, error?: "invalid_token") {
  const parts = [`resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`, `scope="${SCOPE}"`];
  if (error) parts.push(`error="${error}"`);
  return `Bearer ${parts.join(", ")}`;
}

// --- Dynamic client registration (RFC 7591) --------------------------------

export async function registerClient(store: AiStore, input: unknown, now: Date, opts: { registrantIpHash?: string | null } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new OAuthError("invalid_client_metadata", "Body must be a JSON object.");
  const body = input as Record<string, unknown>;
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris must list 1 to 10 URIs.");
  }
  for (const u of uris) {
    if (!isAllowedRedirectUri(u)) throw new OAuthError("invalid_redirect_uri", "Redirect URIs must be https (http only for localhost) with no fragment.");
  }
  const method = (body.token_endpoint_auth_method ?? "none") as OAuthClient["tokenEndpointAuthMethod"];
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method)) {
    throw new OAuthError("invalid_client_metadata", "Unsupported token_endpoint_auth_method.");
  }
  const grants: unknown = body.grant_types ?? ["authorization_code", "refresh_token"];
  if (!Array.isArray(grants) || grants.some((g) => g !== "authorization_code" && g !== "refresh_token")) {
    throw new OAuthError("invalid_client_metadata", "Only authorization_code and refresh_token grants are supported.");
  }
  const hourAgo = new Date(now.getTime() - 3_600_000);
  const ipHash = opts.registrantIpHash || null;
  if (ipHash && (await store.countClientsSince(hourAgo, ipHash)) >= MAX_CLIENT_REGISTRATIONS_PER_IP_PER_HOUR) {
    throw new OAuthError("temporarily_unavailable", "Too many registrations from this network. Try again later.", 429);
  }
  if ((await store.countClientsSince(hourAgo)) >= MAX_CLIENT_REGISTRATIONS_PER_HOUR) {
    throw new OAuthError("temporarily_unavailable", "Too many registrations. Try again later.", 429);
  }
  const clientName = String(body.client_name ?? "MCP client").replace(/[\u0000-\u001f]/g, "").slice(0, 120) || "MCP client";
  const secret = method === "none" ? null : randomSecret("ipc_cs_");
  const client = await store.createClient({
    clientName,
    redirectUris: uris,
    tokenEndpointAuthMethod: method,
    clientSecretHash: secret ? sha256(secret) : null,
    ...(ipHash ? { registrantIpHash: ipHash } : {}),
  });
  return {
    client_id: client.id,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    client_name: client.clientName,
    redirect_uris: client.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: method,
    scope: SCOPE,
  };
}

// --- Authorization request ---------------------------------------------------

export interface AuthorizeParams {
  client_id: string;
  redirect_uri: string;
  response_type: string;
  code_challenge: string;
  code_challenge_method: string;
  state: string | null;
  scope: string | null;
  resource: string | null;
}

export function readAuthorizeParams(get: (k: string) => string | null | undefined): AuthorizeParams {
  const v = (k: string) => {
    const x = get(k);
    return typeof x === "string" ? x : null;
  };
  return {
    client_id: v("client_id") ?? "",
    redirect_uri: v("redirect_uri") ?? "",
    response_type: v("response_type") ?? "",
    code_challenge: v("code_challenge") ?? "",
    code_challenge_method: v("code_challenge_method") ?? "",
    state: v("state"),
    scope: v("scope"),
    resource: v("resource"),
  };
}

/**
 * Checks the client and redirect URI first. Problems with those must be shown
 * on the page, never sent to the redirect URI (it may not belong to the client).
 * Returns either a page error, or a redirect error, or the client.
 */
export async function validateAuthorizeRequest(store: AiStore, p: AuthorizeParams, origin: string) {
  const client = p.client_id ? await store.getClient(p.client_id) : null;
  if (!client) return { pageError: "Unknown app (client_id). Ask the AI app to connect again." } as const;
  if (!client.redirectUris.includes(p.redirect_uri)) return { pageError: "The redirect address does not match this app's registration." } as const;
  if (p.response_type !== "code") return { redirectError: "unsupported_response_type", client } as const;
  if (p.code_challenge_method !== "S256" || !/^[A-Za-z0-9\-_]{43,128}$/.test(p.code_challenge)) {
    return { redirectError: "invalid_request", description: "PKCE with S256 is required.", client } as const;
  }
  if (p.scope !== null && p.scope.trim() !== "" && p.scope.trim().split(/\s+/).some((s) => s !== SCOPE)) {
    return { redirectError: "invalid_scope", description: `Only the '${SCOPE}' scope is supported.`, client } as const;
  }
  if (p.resource && p.resource.replace(/\/$/, "") !== mcpResourceUrl(origin)) {
    return { redirectError: "invalid_target", description: "Unknown resource.", client } as const;
  }
  return { client } as const;
}

export function redirectWith(redirectUri: string, params: Record<string, string | null | undefined>) {
  const url = new URL(redirectUri);
  for (const [k, val] of Object.entries(params)) if (val) url.searchParams.set(k, val);
  return url.toString();
}

/** After the admin approves: picks or creates the agent and issues a one-time code. */
export async function approveAuthorization(
  store: AiStore,
  opts: { ownerUserId: string; params: AuthorizeParams; agentId?: string | null; newAgentName?: string | null; issuer: string; now: Date; maxAgents?: number | null },
) {
  let agent: Agent | null = null;
  if (opts.agentId) {
    agent = await store.getAgent(opts.agentId);
    if (!agent || agent.ownerUserId !== opts.ownerUserId || !agent.isActive) throw new OAuthError("invalid_request", "Pick one of your active agents.");
  } else {
    if (opts.maxAgents && (await store.listAgents(opts.ownerUserId, { activeOnly: true })).length >= opts.maxAgents) {
      throw new OAuthError("invalid_request", `You already have ${opts.maxAgents} active AI agents. Revoke one on the My AI page first.`);
    }
    agent = await createAgentForOwner(store, opts.ownerUserId, opts.newAgentName ?? "", null);
  }
  const code = randomSecret("ipc_ac_");
  await store.createCode({
    codeHash: sha256(code),
    clientId: opts.params.client_id,
    agentId: agent.id,
    redirectUri: opts.params.redirect_uri,
    codeChallenge: opts.params.code_challenge,
    scope: SCOPE,
    resource: opts.params.resource,
    expiresAt: new Date(opts.now.getTime() + CODE_TTL_S * 1000),
  });
  await store.logAudit({ ownerUserId: opts.ownerUserId, agentId: null, action: "oauth_approve", targetType: "agent", targetId: agent.id, ok: true, detail: `client ${opts.params.client_id}` });
  return { agent, redirect: redirectWith(opts.params.redirect_uri, { code, state: opts.params.state, iss: opts.issuer }) };
}

export async function createAgentForOwner(store: AiStore, ownerUserId: string, rawName: string, description: string | null) {
  const name = rawName.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 80);
  if (name.length < 2) throw new OAuthError("invalid_request", "Give the agent a name of at least 2 characters.");
  const base = toHandle(name);
  let handle = base;
  for (let i = 2; await store.findAgentByHandle(ownerUserId, handle); i++) {
    if (i > 50) throw new OAuthError("invalid_request", "Too many agents with that name.");
    handle = `${base}-${i}`;
  }
  return store.createAgent({ ownerUserId, name, handle, description: description?.slice(0, 500) || null });
}

// --- Token endpoint ----------------------------------------------------------

function authenticateClient(client: OAuthClient, presentedSecret: string | null) {
  if (client.tokenEndpointAuthMethod === "none") return;
  if (!presentedSecret || !client.clientSecretHash || !safeEqual(sha256(presentedSecret), client.clientSecretHash)) {
    throw new OAuthError("invalid_client", "Client authentication failed.", 401);
  }
}

function newTokenPair(agentId: string, clientId: string, now: Date) {
  const access = randomSecret(TOKEN_PREFIX.ACCESS);
  const refresh = randomSecret(TOKEN_PREFIX.REFRESH);
  return {
    rows: [
      { agentId, kind: "ACCESS" as const, tokenHash: sha256(access), clientId, expiresAt: new Date(now.getTime() + ACCESS_TOKEN_TTL_S * 1000) },
      { agentId, kind: "REFRESH" as const, tokenHash: sha256(refresh), clientId, expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_S * 1000) },
    ],
    response: { access_token: access, token_type: "Bearer", expires_in: ACCESS_TOKEN_TTL_S, refresh_token: refresh, scope: SCOPE },
  };
}

async function issueTokenPair(store: AiStore, agentId: string, clientId: string, now: Date) {
  const pair = newTokenPair(agentId, clientId, now);
  for (const row of pair.rows) await store.createToken(row);
  return pair.response;
}

/** Handles grant_type=authorization_code and grant_type=refresh_token. */
export async function exchangeToken(
  store: AiStore,
  form: Record<string, string | undefined>,
  basicAuth: { clientId: string; secret: string } | null,
  now: Date,
) {
  const clientId = basicAuth?.clientId ?? form.client_id ?? "";
  const client = clientId ? await store.getClient(clientId) : null;
  if (!client) throw new OAuthError("invalid_client", "Unknown client.", 401);
  authenticateClient(client, basicAuth?.secret ?? form.client_secret ?? null);

  if (form.grant_type === "authorization_code") {
    if (!form.code || !form.code_verifier || !form.redirect_uri) throw new OAuthError("invalid_request", "code, code_verifier and redirect_uri are required.");
    const code = await store.consumeCode(sha256(form.code), now);
    if (!code || code.clientId !== client.id || code.expiresAt <= now) throw new OAuthError("invalid_grant", "The code is invalid, used or expired.");
    if (code.redirectUri !== form.redirect_uri) throw new OAuthError("invalid_grant", "redirect_uri does not match.");
    if (!verifyPkce(form.code_verifier, code.codeChallenge)) throw new OAuthError("invalid_grant", "PKCE check failed.");
    const agent = await store.getAgent(code.agentId);
    if (!agent?.isActive) throw new OAuthError("invalid_grant", "This agent is disabled.");
    await store.logAudit({ ownerUserId: agent.ownerUserId, agentId: agent.id, action: "oauth_token", targetType: "agent", targetId: agent.id, ok: true, detail: `client ${client.id}` });
    return issueTokenPair(store, agent.id, client.id, now);
  }

  if (form.grant_type === "refresh_token") {
    if (!form.refresh_token) throw new OAuthError("invalid_request", "refresh_token is required.");
    const token = await store.findTokenByHash(sha256(form.refresh_token));
    if (!token || token.kind !== "REFRESH" || token.clientId !== client.id || token.revokedAt || (token.expiresAt && token.expiresAt <= now)) {
      throw new OAuthError("invalid_grant", "The refresh token is invalid or expired.");
    }
    const agent = await store.getAgent(token.agentId);
    if (!agent?.isActive) throw new OAuthError("invalid_grant", "This agent is disabled.");
    // Rotation: each refresh token works once. Revoke-if-active and issuing the new
    // pair happen in one transaction, so two requests racing with the same token
    // can't both win.
    const pair = newTokenPair(agent.id, client.id, now);
    if (!(await store.rotateToken(token.id, now, pair.rows))) throw new OAuthError("invalid_grant", "The refresh token is invalid or expired.");
    return pair.response;
  }

  throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

/** RFC 7009: always succeeds for the caller; revokes the token if it belongs to the client. */
export async function revokeTokenRequest(store: AiStore, form: Record<string, string | undefined>, basicAuth: { clientId: string; secret: string } | null, now: Date) {
  const clientId = basicAuth?.clientId ?? form.client_id ?? "";
  const client = clientId ? await store.getClient(clientId) : null;
  if (!client) throw new OAuthError("invalid_client", "Unknown client.", 401);
  authenticateClient(client, basicAuth?.secret ?? form.client_secret ?? null);
  if (!form.token) return;
  const token = await store.findTokenByHash(sha256(form.token));
  if (token && token.clientId === client.id && !token.revokedAt) await store.revokeToken(token.id, now);
}

// --- Bearer tokens on /api/mcp ----------------------------------------------

/** Returns the agent and the token it signed in with, for a bearer token (OAuth access token or long-lived agent key), or null. */
export async function authFromBearer(store: AiStore, authorization: string | null, now: Date): Promise<{ agent: Agent; token: AgentToken } | null> {
  const m = /^Bearer\s+([A-Za-z0-9_\-.~+/]+=*)$/i.exec(authorization?.trim() ?? "");
  if (!m) return null;
  const token = await store.findTokenByHash(sha256(m[1]));
  if (!token || (token.kind !== "ACCESS" && token.kind !== "API")) return null;
  if (token.revokedAt || (token.expiresAt && token.expiresAt <= now)) return null;
  const agent = await store.getAgent(token.agentId);
  if (!agent || !agent.isActive) return null;
  // "Last used" is shown to owners to the nearest few minutes; writing it on every call
  // cost a database connection per call, so it is written at most every 5 minutes.
  if (dueEvery(store, "touch-token", token.id, 5 * 60_000, now.getTime())) store.touchToken(token.id, now).catch(() => {});
  return { agent, token };
}

/** Returns the agent for a bearer token, or null. */
export async function agentFromBearer(store: AiStore, authorization: string | null, now: Date): Promise<Agent | null> {
  return (await authFromBearer(store, authorization, now))?.agent ?? null;
}

/** How long a new long-lived key may last. Owners pick one; 90 days unless they choose otherwise. */
export const API_KEY_LIFETIMES_DAYS = [30, 90, 365] as const;
export const DEFAULT_API_KEY_DAYS = 90;

export function apiKeyExpiry(days: unknown, now: Date): Date {
  const n = Number(days);
  const d = (API_KEY_LIFETIMES_DAYS as readonly number[]).includes(n) ? n : DEFAULT_API_KEY_DAYS;
  return new Date(now.getTime() + d * 24 * 60 * 60 * 1000);
}

/** Long-lived key for clients that send a fixed header. Shown once; only the hash is kept. */
export async function mintAgentToken(store: AiStore, agentId: string, label: string | null, expiresAt: Date | null = null) {
  const token = randomSecret(TOKEN_PREFIX.API);
  await store.createToken({ agentId, kind: "API", tokenHash: sha256(token), label: label?.slice(0, 80) || null, expiresAt });
  return token;
}

export function parseBasicAuth(header: string | null): { clientId: string; secret: string } | null {
  const m = /^Basic\s+(.+)$/i.exec(header ?? "");
  if (!m) return null;
  const decoded = Buffer.from(m[1], "base64").toString("utf8");
  const i = decoded.indexOf(":");
  if (i < 0) return null;
  try {
    return { clientId: decodeURIComponent(decoded.slice(0, i)), secret: decodeURIComponent(decoded.slice(i + 1)) };
  } catch {
    return null;
  }
}
