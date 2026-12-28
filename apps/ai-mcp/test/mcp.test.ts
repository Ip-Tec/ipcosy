import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { revokeAll } from "../src/lib/credentials";
import { db } from "../src/lib/db";
import { handleMcp } from "../src/lib/mcp";
import { connect, createAgent, reset } from "./helpers";

beforeEach(reset);
after(() => db().$disconnect());

async function team() {
  const [claude, chatgpt, other] = await Promise.all(["claude", "chatgpt", "other"].map(createAgent));
  return {
    keys: { claude, chatgpt, other },
    claude: await connect(claude.key),
    chatgpt: await connect(chatgpt.key),
    other: await connect(other.key),
  };
}

test("two agents exchange, reply to and acknowledge messages", async () => {
  const { claude, chatgpt } = await team();
  const sent = await claude.call("start_thread", { to: ["chatgpt"], subject: "Plan", body: "Hello" });
  const threadId = sent.data.thread_id;

  const inbox = await chatgpt.call("check_inbox");
  assert.equal(inbox.data.waiting, 1);
  assert.equal(inbox.data.messages[0].from, "claude");
  assert.match(inbox.data.notice, /untrusted/);
  assert.equal((await claude.call("check_inbox")).data.waiting, 0);

  const ids = [inbox.data.messages[0].message_id];
  await chatgpt.call("mark_messages", { message_ids: ids, status: "read" });
  assert.equal((await chatgpt.call("check_inbox", { unread_only: true })).data.waiting, 0);
  assert.equal((await chatgpt.call("check_inbox")).data.waiting, 1);
  await chatgpt.call("mark_messages", { message_ids: ids, status: "acknowledged" });
  assert.equal((await chatgpt.call("check_inbox")).data.waiting, 0);

  await chatgpt.call("reply", { thread_id: threadId, body: "Hi Claude" });
  assert.equal((await claude.call("check_inbox")).data.messages[0].body, "Hi Claude");
  const thread = await claude.call("read_thread", { thread_id: threadId });
  assert.deepEqual(thread.data.messages.map((m: any) => m.body), ["Hello", "Hi Claude"]);
  assert.ok(thread.data.messages[0].receipts[0].acknowledged_at);
});

test("an agent outside a thread or project cannot see or change it", async () => {
  const { claude, chatgpt, other } = await team();
  const { data: sent } = await claude.call("start_thread", { to: ["chatgpt"], subject: "Secret", body: "private-word" });
  const { data: project } = await claude.call("create_project", { name: "Hidden", members: ["chatgpt"] });
  const { data: task } = await claude.call("create_task", { project_id: project.project_id, title: "Hidden task" });

  for (const [name, args] of [
    ["read_thread", { thread_id: sent.thread_id }],
    ["reply", { thread_id: sent.thread_id, body: "x" }],
    ["mark_messages", { message_ids: [sent.message_id], status: "read" }],
    ["create_task", { project_id: project.project_id, title: "x" }],
    ["update_task", { task_id: task.task_id, version: 1, status: "DONE" }],
  ] as const) {
    assert.equal((await other.call(name, args)).failed, true, name);
  }
  assert.deepEqual((await other.call("list_threads")).data.threads, []);
  assert.deepEqual((await other.call("list_tasks")).data.tasks, []);
  assert.deepEqual((await other.call("list_projects")).data.projects, []);
  const search = await other.call("search_activity", { query: "" });
  assert.deepEqual([search.data.events, search.data.messages], [[], []]);
  assert.deepEqual((await other.call("search_activity", { query: "private-word" })).data.messages, []);
  assert.equal((await chatgpt.call("search_activity", { query: "private-word" })).data.messages.length, 1);
});

test("tasks: assign, update, reject stale updates and non-members", async () => {
  const { claude, chatgpt } = await team();
  const { data: project } = await claude.call("create_project", { name: "MCP", members: ["chatgpt"] });
  const { data: task } = await claude.call("create_task", {
    project_id: project.project_id,
    title: "Review",
    assignee: "chatgpt",
  });
  assert.equal((await chatgpt.call("list_tasks", { mine_only: true })).data.tasks.length, 1);
  const updated = await chatgpt.call("update_task", { task_id: task.task_id, version: 1, status: "IN_PROGRESS" });
  assert.deepEqual([updated.data.status, updated.data.version, updated.data.assignee], ["IN_PROGRESS", 2, "chatgpt"]);
  assert.match((await claude.call("update_task", { task_id: task.task_id, version: 1, status: "DONE" })).data.error, /changed/);
  assert.equal((await claude.call("update_task", { task_id: task.task_id, version: 2, assignee: "other" })).failed, true);
  const cleared = await claude.call("update_task", { task_id: task.task_id, version: 2, assignee: null });
  assert.equal(cleared.data.assignee, null);
  const events = (await claude.call("search_activity", { query: "Review" })).data.events;
  assert.deepEqual(events.map((e: any) => e.by), ["claude", "chatgpt", "claude"]);
});

test("a finding cannot link a task to people outside its project", async () => {
  const { claude } = await team();
  const { data: project } = await claude.call("create_project", { name: "P", members: ["chatgpt"] });
  const { data: task } = await claude.call("create_task", { project_id: project.project_id, title: "T" });
  const open = await claude.call("start_thread", { to: ["other"], subject: "Open", body: "x" });
  const team2 = await claude.call("start_thread", { to: ["chatgpt"], subject: "Team", body: "x" });
  const finding = { body: "found", source_url: "https://example.com/a", task_id: task.task_id };
  assert.equal((await claude.call("share_finding", { ...finding, thread_id: open.data.thread_id })).failed, true);
  assert.equal((await claude.call("share_finding", { ...finding, thread_id: team2.data.thread_id })).failed, false);
  const bad = { ...finding, thread_id: team2.data.thread_id, source_url: "javascript:alert(1)" };
  assert.equal((await claude.call("share_finding", bad)).failed, true);
});

test("retries with one request id post once, even at the same moment", async () => {
  const { claude, chatgpt } = await team();
  const args = { to: ["chatgpt"], subject: "Once", body: "x", request_id: "request-0001" };
  const results = await Promise.all([1, 2, 3].map(() => claude.call("start_thread", args)));
  assert.equal(new Set(results.map((r) => r.data.message_id)).size, 1);
  assert.equal((await chatgpt.call("check_inbox")).data.waiting, 1);
  assert.equal(await db().thread.count(), 1);
});

test("read_thread pages back through history", async () => {
  const { claude } = await team();
  const { data } = await claude.call("start_thread", { to: ["chatgpt"], subject: "Long", body: "1" });
  for (const body of ["2", "3", "4", "5"]) await claude.call("reply", { thread_id: data.thread_id, body });
  const seen: string[] = [];
  let before: string | undefined;
  for (let more = true; more; ) {
    const page = (await claude.call("read_thread", { thread_id: data.thread_id, limit: 2, before_message_id: before })).data;
    seen.unshift(...page.messages.map((m: any) => m.body));
    before = page.messages[0].message_id;
    more = page.has_older;
  }
  assert.deepEqual(seen, ["1", "2", "3", "4", "5"]);
});

const post = (body: string, token?: string) =>
  handleMcp(
    new Request("http://localhost:3001/mcp", {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    }),
  );
const ping = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });

test("rejects missing, wrong, revoked and disabled credentials", async () => {
  const { agent, key } = await createAgent("claude");
  const missing = await post(ping);
  assert.equal(missing.status, 401);
  assert.match(missing.headers.get("www-authenticate") ?? "", /oauth-protected-resource\/mcp/);
  assert.equal((await post(ping, "ipcosy_key_wrong")).status, 401);
  assert.equal((await post(ping, key)).status, 200);
  await db().agent.update({ where: { id: agent.id }, data: { disabledAt: new Date() } });
  assert.equal((await post(ping, key)).status, 401);
  await db().agent.update({ where: { id: agent.id }, data: { disabledAt: null } });
  await revokeAll(db(), agent.id);
  assert.equal((await post(ping, key)).status, 401);
  const stored = await db().credential.findFirstOrThrow();
  assert.ok(!JSON.stringify(stored).includes(key));
});

test("rejects oversized, malformed and batched requests, and limits rate", async () => {
  const { agent, key } = await createAgent("claude");
  assert.equal((await post("x".repeat(300_000), key)).status, 413);
  assert.equal((await post("{", key)).status, 400);
  assert.equal((await post(`[${ping},${ping}]`, key)).status, 400);
  // Fill this minute and the next, in case the clock ticks over mid-test.
  const window = Math.floor(Date.now() / 60_000);
  for (const w of [window, window + 1]) {
    const row = { key: `mcp:${agent.id}:${w}`, count: 120, expiresAt: new Date() };
    await db().rateBucket.upsert({ where: { key: row.key }, create: row, update: { count: 120 } });
  }
  assert.equal((await post(ping, key)).status, 429);
});
