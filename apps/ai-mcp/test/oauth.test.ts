import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { after, beforeEach, test } from "node:test";
import { revokeAll } from "../src/lib/credentials";
import { db } from "../src/lib/db";
import { databaseConfig, publicUrl } from "../src/lib/env";
import * as oauth from "../src/lib/oauth";
import { connect, createAgent, reset } from "./helpers";

beforeEach(reset);
after(() => db().$disconnect());

const BASE = "http://localhost:3001";
const REDIRECT = "https://chatgpt.com/connector/oauth/abc";

const register = (redirect_uris: string[], client_name = "ChatGPT") =>
  oauth.register(new Request(`${BASE}/oauth/register`, { method: "POST", body: JSON.stringify({ client_name, redirect_uris }) }));
const form = (path: string, values: Record<string, string>) =>
  new Request(`${BASE}${path}`, { method: "POST", body: new URLSearchParams(values) });
const redeem = (values: Record<string, string>) => oauth.token(form("/oauth/token", values));

async function begin(scope = "agent:read agent:write", name?: string) {
  const { client_id } = await (await register([REDIRECT], name)).json();
  const verifier = randomBytes(32).toString("base64url");
  const params = {
    response_type: "code",
    client_id,
    redirect_uri: REDIRECT,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    state: "st&ate",
    scope,
    resource: `${BASE}/mcp`,
  };
  return { client_id, verifier, params };
}

async function signIn(key: string, scope?: string) {
  const { client_id, verifier, params } = await begin(scope);
  const res = await oauth.authorizeSubmit(form("/oauth/authorize", { ...params, agent_key: key }));
  assert.equal(res.status, 303);
  const target = new URL(res.headers.get("location")!);
  assert.equal(target.origin + target.pathname, REDIRECT);
  assert.equal(target.searchParams.get("state"), "st&ate");
  const code = target.searchParams.get("code")!;
  return { grant_type: "authorization_code", client_id, redirect_uri: REDIRECT, code, code_verifier: verifier };
}

test("only approved AI apps and this computer can receive sign-in codes", async () => {
  for (const ok of [REDIRECT, "https://claude.ai/api/mcp/auth_callback", "http://localhost:4567/callback"]) {
    assert.equal((await register([ok])).status, 201, ok);
  }
  for (const bad of [
    "https://evil.com/cb",
    "https://chatgpt.com.evil.com/cb",
    "https://chatgpt.com@evil.com/cb",
    "http://chatgpt.com/cb",
    "javascript:alert(1)",
    "http://localhost.evil.com/cb",
  ]) {
    assert.equal((await register([bad])).status, 400, bad);
  }
});

test("full sign-in gives a token that acts as that agent", async () => {
  const { key } = await createAgent("chatgpt");
  const tokens = await (await redeem(await signIn(key))).json();
  const session = await connect(tokens.access_token);
  assert.equal((await session.call("list_agents")).data.you, "chatgpt");
});

test("a read-only sign-in has no tools that change anything, even after refresh", async () => {
  const { key } = await createAgent("chatgpt");
  const grant = await signIn(key, "agent:read");
  const first = await (await redeem(grant)).json();
  const next = await (
    await redeem({ grant_type: "refresh_token", client_id: grant.client_id, refresh_token: first.refresh_token })
  ).json();
  const session = await connect(next.access_token);
  const { tools } = await session.client.listTools();
  assert.ok(tools.length > 0 && tools.every((t) => t.annotations?.readOnlyHint));
  assert.equal((await session.call("create_project", { name: "x", members: ["chatgpt"] })).failed, true);
});

test("codes need the right verifier, client and address, and work once", async () => {
  const { key } = await createAgent("chatgpt");
  const grant = await signIn(key);
  for (const wrong of [{ code_verifier: "x" }, { client_id: "x" }, { redirect_uri: "https://claude.ai/x" }]) {
    assert.equal((await redeem({ ...grant, ...wrong })).status, 400);
  }
  const { access_token } = await (await redeem(grant)).json();
  await connect(access_token);
  assert.equal((await redeem(grant)).status, 400);
  await assert.rejects(connect(access_token), "replaying a code ends the sign-in");
});

test("refresh tokens rotate, and reusing one ends the sign-in", async () => {
  const { key } = await createAgent("chatgpt");
  const grant = await signIn(key);
  const first = await (await redeem(grant)).json();
  const refresh = (refresh_token: string) =>
    redeem({ grant_type: "refresh_token", client_id: grant.client_id, refresh_token });
  const second = await (await refresh(first.refresh_token)).json();
  await connect(second.access_token);
  assert.equal((await refresh(first.refresh_token)).status, 400);
  await assert.rejects(connect(second.access_token));
  assert.equal((await refresh(second.refresh_token)).status, 400);
});

test("rotating a key ends sign-ins, including unfinished ones; expired tokens fail", async () => {
  const { agent, key } = await createAgent("chatgpt");
  const expired = await (await redeem(await signIn(key))).json();
  await db().credential.updateMany({ where: { kind: "ACCESS" }, data: { expiresAt: new Date(0) } });
  await assert.rejects(connect(expired.access_token));
  const live = await (await redeem(await signIn(key))).json();
  const pending = await signIn(key);
  await revokeAll(db(), agent.id);
  await assert.rejects(connect(live.access_token));
  assert.equal((await redeem(pending)).status, 400);
});

test("the sign-in page escapes input, refuses framing and limits guesses", async () => {
  const { params } = await begin(undefined, "<script>x</script>");
  const get = (p: Record<string, string>) =>
    oauth.authorizeForm(new Request(`${BASE}/oauth/authorize?${new URLSearchParams(p)}`));
  const res = await get({ ...params, state: '"><img src=x>' });
  const html = await res.text();
  assert.ok(!html.includes("<script>") && !html.includes("<img"));
  assert.match(res.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
  assert.equal((await get({ ...params, redirect_uri: "https://claude.ai/x" })).status, 400);
  assert.equal((await get({ ...params, resource: "https://other.example/mcp" })).status, 400);
  const guess = () => oauth.authorizeSubmit(form("/oauth/authorize", { ...params, agent_key: "wrong" }));
  assert.equal((await guess()).status, 401);
  const window = Math.floor(Date.now() / 600_000);
  for (const w of [window, window + 1]) {
    const row = { key: `authorize:unknown:${w}`, count: 10, expiresAt: new Date() };
    await db().rateBucket.upsert({ where: { key: row.key }, create: row, update: { count: 10 } });
  }
  assert.equal((await guess()).status, 429);
});

test("configuration refuses the IpCosy database and plain http", () => {
  const url = "mysql://a:b@db.example:4000/ipcosy";
  assert.throws(() => databaseConfig({ AI_MCP_DATABASE_URL: url, DATABASE_URL: "mysql://c:d@db.example:4000/ipcosy?x=1" }));
  const config = databaseConfig({ AI_MCP_DATABASE_URL: "mysql://a:p%40ss@db.example:4000/ai", DATABASE_URL: url });
  assert.equal(config.password, "p@ss");
  assert.deepEqual("ssl" in config && config.ssl, { rejectUnauthorized: true });
  assert.throws(() => publicUrl({ AI_MCP_PUBLIC_URL: "http://example.com" }));
});
