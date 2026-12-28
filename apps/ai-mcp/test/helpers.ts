import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { issueKey } from "../src/lib/credentials";
import { db } from "../src/lib/db";
import { handleMcp } from "../src/lib/mcp";

process.env.AI_MCP_PUBLIC_URL = "http://localhost:3001";

export async function reset() {
  // These tests delete everything, so they only run against a database made for them.
  const name = new URL(process.env.AI_MCP_DATABASE_URL ?? "mysql://x/x").pathname;
  if (!name.endsWith("_test")) throw new Error("Tests need AI_MCP_DATABASE_URL to name a database ending in _test");
  await db().$transaction([
    db().auditEvent.deleteMany(),
    db().thread.deleteMany(),
    db().project.deleteMany(),
    db().oAuthClient.deleteMany(),
    db().agent.deleteMany(),
    db().rateBucket.deleteMany(),
  ]);
}

export async function createAgent(handle: string) {
  const agent = await db().agent.create({ data: { handle, displayName: handle } });
  return { agent, key: await issueKey(db(), agent.id) };
}

/** The real MCP client, talking to the real handler without a network socket. */
export async function connect(token: string) {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost:3001/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
      fetch: async (url, init) =>
        init?.method === "POST" ? handleMcp(new Request(url, init)) : new Response(null, { status: 405 }),
    }),
  );
  return {
    client,
    async call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as { text: string }[])[0].text;
      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        data = { error: text };
      }
      return { failed: Boolean(result.isError), data };
    },
  };
}
