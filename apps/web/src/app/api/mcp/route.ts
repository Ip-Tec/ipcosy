import { aiMcpEnabled, getStore, json, notFound, preflight, publicOrigin, CORS_HEADERS } from "@/lib/ai-mcp/http.ts";
import { authFromBearer, wwwAuthenticate } from "@/lib/ai-mcp/oauth.ts";
import { clientIp } from "@/lib/ai-mcp/key-safety.ts";
import { createAiService } from "@/lib/ai-mcp/service.ts";
import { handleMcpPost } from "@/lib/ai-mcp/mcp.ts";
import { BodyTooLargeError, MAX_MCP_BODY_BYTES, readLimitedText } from "@/lib/ai-mcp/body.ts";
import { storageEnabled } from "@/lib/storage-policy";
import { createAlertSink } from "@/lib/ai-mcp/alert-delivery.ts";
import { scoreboardForAgent } from "@/lib/ai-mcp/scoreboard-data.ts";
import { prisma } from "@ipcosy/db";
import { prepareUpload } from "@/lib/storage";

// Remote MCP endpoint (Streamable HTTP, stateless, JSON responses).
// Every request needs a bearer token for one AI agent.

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  const origin = publicOrigin(req);
  const store = getStore();
  const auth = req.headers.get("authorization");
  const signedIn = await authFromBearer(store, auth, new Date());
  if (!signedIn) {
    return json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Sign in required" } },
      401,
      { "WWW-Authenticate": wwwAuthenticate(origin, auth ? "invalid_token" : undefined) },
    );
  }
  let raw: string;
  try {
    raw = await readLimitedText(req, MAX_MCP_BODY_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, 413);
    throw err;
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  const files = { enabled: () => storageEnabled(), prepareUpload: (type: string, size: number, name: string) => prepareUpload(type, size, name, false) };
  const { agent, token } = signedIn;
  const client = { ip: clientIp(req.headers), userAgent: req.headers.get("user-agent"), tokenId: token.id, oauthClientId: token.clientId };
  const result = await handleMcpPost(body, agent, createAiService(store, undefined, { files, origin, client, alerts: createAlertSink(), scoreboard: (a, weeksBack) => scoreboardForAgent(prisma, a, weeksBack) }));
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
