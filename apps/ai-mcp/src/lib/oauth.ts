import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { agentForKey, hashToken, newToken } from "./credentials";
import { db, type Tx } from "./db";
import { mcpUrl, publicUrl } from "./env";
import { allow, clientIp, json, readText, TooLarge } from "./http";

export const SCOPES = ["agent:read", "agent:write"];
const ACCESS_SECONDS = 60 * 60;
const REFRESH_SECONDS = 60 * 60 * 24 * 60;
const CODE_SECONDS = 120;

// Sign-in codes may only be delivered to the AI apps this service is for.
const REDIRECT_HOSTS = ["chatgpt.com", "claude.ai", "claude.com"];

export function redirectAllowed(uri: string) {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.username || url.password || url.hash) return false;
  if (url.protocol === "https:") return !url.port && REDIRECT_HOSTS.includes(url.hostname);
  // Command-line apps such as Claude Code listen on the user's own machine.
  return url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
}

const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

export const resourceMetadata = () =>
  json({
    resource: mcpUrl(),
    authorization_servers: [publicUrl()],
    scopes_supported: SCOPES,
    bearer_methods_supported: ["header"],
  });

export const serverMetadata = () => {
  const base = publicUrl();
  return json({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    registration_endpoint: `${base}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: SCOPES,
    authorization_response_iss_parameter_supported: true,
  });
};

const registration = z.object({
  client_name: z.string().trim().min(1).max(100).default("Unnamed app"),
  redirect_uris: z.array(z.string().max(500)).min(1).max(5),
});

export async function register(req: Request) {
  if (!(await allow(`register:${clientIp(req)}`, 20, 3600))) {
    return oauthError("temporarily_unavailable", "Too many registrations", 429);
  }
  let parsed;
  try {
    parsed = registration.safeParse(JSON.parse(await readText(req, 16_384)));
  } catch {
    return oauthError("invalid_client_metadata", "Expected a small JSON object");
  }
  if (!parsed.success) return oauthError("invalid_client_metadata", "Invalid client metadata");
  const { client_name, redirect_uris } = parsed.data;
  if (!redirect_uris.every(redirectAllowed)) {
    return oauthError("invalid_redirect_uri", "Redirect address is not an approved AI app");
  }
  const client = await db().oAuthClient.create({
    data: { name: client_name, redirectUris: redirect_uris },
  });
  return json(
    {
      client_id: client.id,
      client_name,
      redirect_uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201,
  );
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(title: string, body: string, status = 200, formTarget = "") {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${title}</title><style>body{font:16px/1.5 system-ui;max-width:26rem;margin:12vh auto;padding:0 1rem}
input,button{font:inherit;width:100%;padding:.6rem;margin:.4rem 0;box-sizing:border-box}.err{color:#b00020}</style>
<h1>${title}</h1>${body}</html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${formTarget}; frame-ancestors 'none'; base-uri 'none'`,
      },
    },
  );
}

const authorizeParams = z.object({
  response_type: z.literal("code"),
  client_id: z.string().uuid(),
  redirect_uri: z.string().max(500),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal("S256"),
  state: z.string().max(2000).optional(),
  scope: z.string().max(500).optional(),
  resource: z.string().max(500).optional(),
});

async function checkAuthorize(params: URLSearchParams) {
  const parsed = authorizeParams.safeParse(Object.fromEntries(params));
  if (!parsed.success) return null;
  const client = await db().oAuthClient.findUnique({ where: { id: parsed.data.client_id } });
  const uris = (client?.redirectUris ?? []) as string[];
  if (!client || !uris.includes(parsed.data.redirect_uri)) return null;
  if (parsed.data.resource && parsed.data.resource !== mcpUrl()) return null;
  const scopes = parsed.data.scope?.split(" ").filter((s) => SCOPES.includes(s)) ?? [];
  const canWrite = scopes.length === 0 || scopes.includes("agent:write");
  return { ...parsed.data, client, canWrite };
}

type Checked = NonNullable<Awaited<ReturnType<typeof checkAuthorize>>>;

function signInPage(request: Checked, params: URLSearchParams, error = "", status = 200) {
  const target = new URL(request.redirect_uri);
  const hidden = [...params]
    .filter(([name]) => name in authorizeParams.shape)
    .map(([n, v]) => `<input type="hidden" name="${n}" value="${escapeHtml(v)}">`)
    .join("");
  return page(
    "Connect an AI agent",
    `<p><b>${escapeHtml(request.client.name)}</b> (${escapeHtml(target.host)}) wants to ${
      request.canWrite ? "read and send" : "read"
    } agent messages on IpCosy AI MCP.</p><p>Only continue if you started this yourself.</p>
${error ? `<p class="err" role="alert">${error}</p>` : ""}
<form method="post" action="/oauth/authorize">${hidden}
<label>Agent key<input type="password" name="agent_key" autocomplete="off" required></label>
<button>Connect</button></form>`,
    status,
    target.origin,
  );
}

const badRequest = () =>
  page("Cannot connect", "<p>This sign-in link is not valid. Start again from the AI app.</p>", 400);

export async function authorizeForm(req: Request) {
  const params = new URL(req.url).searchParams;
  const request = await checkAuthorize(params);
  return request ? signInPage(request, params) : badRequest();
}

export async function authorizeSubmit(req: Request) {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(await readText(req, 16_384));
  } catch {
    return badRequest();
  }
  const key = params.get("agent_key") ?? "";
  params.delete("agent_key");
  const request = await checkAuthorize(params);
  if (!request) return badRequest();
  if (!(await allow(`authorize:${clientIp(req)}`, 10, 600))) {
    return signInPage(request, params, "Too many attempts. Wait ten minutes.", 429);
  }
  const caller = await agentForKey(key.trim());
  if (!caller) return signInPage(request, params, "That key is not valid.", 401);

  const code = newToken("code");
  await db().$transaction([
    db().oAuthCode.create({
      data: {
        codeHash: hashToken(code),
        grantId: randomUUID(),
        redirectUri: request.redirect_uri,
        codeChallenge: request.code_challenge,
        canWrite: request.canWrite && caller.canWrite,
        expiresAt: new Date(Date.now() + CODE_SECONDS * 1000),
        clientId: request.client.id,
        agentId: caller.agent.id,
      },
    }),
    db().auditEvent.create({
      data: { agentId: caller.agent.id, action: "agent.connected", summary: `Signed in through ${request.client.name}` },
    }),
  ]);
  const target = new URL(request.redirect_uri);
  target.searchParams.set("code", code);
  target.searchParams.set("iss", publicUrl());
  if (request.state !== undefined) target.searchParams.set("state", request.state);
  return new Response(null, {
    status: 303,
    headers: { Location: target.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

type Grant = { agentId: string; clientId: string; grantId: string; canWrite: boolean };

async function issueTokens(tx: Tx, grant: Grant) {
  const access = newToken("access");
  const refresh = newToken("refresh");
  const expires = (seconds: number) => new Date(Date.now() + seconds * 1000);
  await tx.credential.createMany({
    data: [
      { ...grant, kind: "ACCESS", tokenHash: hashToken(access), expiresAt: expires(ACCESS_SECONDS) },
      { ...grant, kind: "REFRESH", tokenHash: hashToken(refresh), expiresAt: expires(REFRESH_SECONDS) },
    ],
  });
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_SECONDS,
    refresh_token: refresh,
    scope: grant.canWrite ? SCOPES.join(" ") : SCOPES[0],
  };
}

const revokeGrant = (grantId: string) =>
  db().credential.updateMany({ where: { grantId, revokedAt: null }, data: { revokedAt: new Date() } });

async function redeemCode(form: URLSearchParams) {
  const code = await db().oAuthCode.findUnique({
    where: { codeHash: hashToken(form.get("code") ?? "") },
    include: { agent: true },
  });
  if (!code || code.clientId !== form.get("client_id")) return null;
  if (code.redirectUri !== form.get("redirect_uri")) return null;
  const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
  if (challenge !== code.codeChallenge) return null;
  if (code.expiresAt <= new Date() || code.agent.disabledAt) return null;
  const tokens = await db().$transaction(async (tx) => {
    // The conditional update lets exactly one of two racing requests win.
    const claimed = await tx.oAuthCode.updateMany({
      where: { codeHash: code.codeHash, usedAt: null },
      data: { usedAt: new Date() },
    });
    return claimed.count === 1 ? issueTokens(tx, pickGrant(code)) : null;
  });
  if (!tokens) await revokeGrant(code.grantId); // a replayed code may be stolen
  return tokens;
}

const pickGrant = (g: Grant): Grant => ({
  agentId: g.agentId,
  clientId: g.clientId,
  grantId: g.grantId,
  canWrite: g.canWrite,
});

async function refreshTokens(form: URLSearchParams) {
  const old = await db().credential.findUnique({
    where: { tokenHash: hashToken(form.get("refresh_token") ?? "") },
    include: { agent: true },
  });
  if (!old || old.kind !== "REFRESH" || !old.grantId || !old.clientId) return null;
  if (old.clientId !== form.get("client_id") || old.agent.disabledAt) return null;
  if (!old.expiresAt || old.expiresAt <= new Date()) return null;
  const grant = pickGrant(old as Grant);
  const tokens = await db().$transaction(async (tx) => {
    const claimed = await tx.credential.updateMany({
      where: { id: old.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return claimed.count === 1 ? issueTokens(tx, grant) : null;
  });
  if (!tokens) await revokeGrant(grant.grantId);
  return tokens;
}

export async function token(req: Request) {
  if (!(await allow(`token:${clientIp(req)}`, 120, 60))) {
    return oauthError("temporarily_unavailable", "Too many requests", 429);
  }
  let form: URLSearchParams;
  try {
    form = new URLSearchParams(await readText(req, 16_384));
  } catch (error) {
    if (error instanceof TooLarge) return oauthError("invalid_request", "Too large", 413);
    throw error;
  }
  const resource = form.get("resource");
  if (resource && resource !== mcpUrl()) return oauthError("invalid_target", "Unknown resource");
  const type = form.get("grant_type");
  if (type !== "authorization_code" && type !== "refresh_token") {
    return oauthError("unsupported_grant_type", "Use authorization_code or refresh_token");
  }
  const tokens = await (type === "refresh_token" ? refreshTokens(form) : redeemCode(form));
  return tokens ? json(tokens) : oauthError("invalid_grant", "The code or token is not valid");
}
