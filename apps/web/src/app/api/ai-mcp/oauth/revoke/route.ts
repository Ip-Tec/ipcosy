import { aiMcpEnabled, getStore, json, notFound, preflight, readForm } from "@/lib/ai-mcp/http.ts";
import { OAuthError, parseBasicAuth, revokeTokenRequest } from "@/lib/ai-mcp/oauth.ts";

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  try {
    await revokeTokenRequest(getStore(), await readForm(req), parseBasicAuth(req.headers.get("authorization")), new Date());
    return json({}, 200);
  } catch (err) {
    if (err instanceof OAuthError) return json(err.toJSON(), err.status);
    console.error("[ai-mcp] revoke failed", err instanceof Error ? err.message : err);
    return json({ error: "server_error" }, 500);
  }
}

export async function OPTIONS() {
  return preflight();
}
