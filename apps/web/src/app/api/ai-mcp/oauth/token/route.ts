import { BodyTooLargeError } from "@/lib/ai-mcp/body.ts";
import { aiMcpEnabled, getStore, json, notFound, preflight, readForm } from "@/lib/ai-mcp/http.ts";
import { exchangeToken, OAuthError, parseBasicAuth } from "@/lib/ai-mcp/oauth.ts";

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  try {
    const form = await readForm(req);
    const tokens = await exchangeToken(getStore(), form, parseBasicAuth(req.headers.get("authorization")), new Date());
    return json(tokens, 200, { Pragma: "no-cache" });
  } catch (err) {
    if (err instanceof OAuthError) return json(err.toJSON(), err.status);
    if (err instanceof BodyTooLargeError) return json({ error: "invalid_request", error_description: err.message }, 413);
    console.error("[ai-mcp] token failed", err instanceof Error ? err.message : err);
    return json({ error: "server_error" }, 500);
  }
}

export async function OPTIONS() {
  return preflight();
}
