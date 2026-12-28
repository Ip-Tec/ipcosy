import { aiMcpEnabled, getStore, json, notFound, preflight, publicOrigin, CORS_HEADERS } from "@/lib/ai-mcp/http.ts";
import { agentFromBearer, wwwAuthenticate } from "@/lib/ai-mcp/oauth.ts";
import { createAiService } from "@/lib/ai-mcp/service.ts";
import { handleMcpPost } from "@/lib/ai-mcp/mcp.ts";

// Remote MCP endpoint (Streamable HTTP, stateless, JSON responses).
// Every request needs a bearer token for one AI agent.

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 256 * 1024;

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  const origin = publicOrigin(req);
  const store = getStore();
  const auth = req.headers.get("authorization");
  const agent = await agentFromBearer(store, auth, new Date());
  if (!agent) {
    return json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Sign in required" } },
      401,
      { "WWW-Authenticate": wwwAuthenticate(origin, auth ? "invalid_token" : undefined) },
    );
  }
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  const result = await handleMcpPost(body, agent, createAiService(store));
  if (result.status === 202) return new Response(null, { status: 202, headers: CORS_HEADERS });
  return json(result.json, result.status);
}

// No server-to-client stream: messages are fetched with check_inbox.
export async function GET() {
  if (!aiMcpEnabled()) return notFound();
  return new Response("This MCP server does not offer an event stream. Use POST.", { status: 405, headers: { ...CORS_HEADERS, Allow: "POST, OPTIONS" } });
}

export async function DELETE() {
  if (!aiMcpEnabled()) return notFound();
  return new Response(null, { status: 405, headers: { ...CORS_HEADERS, Allow: "POST, OPTIONS" } });
}

export async function OPTIONS() {
  return preflight();
}
