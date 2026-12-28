import { aiMcpEnabled, getStore, json, notFound, preflight } from "@/lib/ai-mcp/http.ts";
import { OAuthError, registerClient } from "@/lib/ai-mcp/oauth.ts";

// Dynamic client registration (RFC 7591). Registering grants nothing:
// an IpCosy admin still has to approve each connection.
export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  try {
    const body = await req.json().catch(() => null);
    return json(await registerClient(getStore(), body, new Date()), 201);
  } catch (err) {
    if (err instanceof OAuthError) return json(err.toJSON(), err.status);
    console.error("[ai-mcp] register failed", err instanceof Error ? err.message : err);
    return json({ error: "server_error" }, 500);
  }
}

export async function OPTIONS() {
  return preflight();
}
