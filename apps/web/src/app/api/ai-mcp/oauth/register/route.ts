import { aiMcpEnabled, getStore, json, notFound, preflight } from "@/lib/ai-mcp/http.ts";
import { OAuthError, registerClient } from "@/lib/ai-mcp/oauth.ts";
import { BodyTooLargeError, MAX_OAUTH_BODY_BYTES, readLimitedText } from "@/lib/ai-mcp/body.ts";
import { sha256 } from "@/lib/ai-mcp/crypto.ts";
import { clientIp } from "@/lib/ai-mcp/key-safety.ts";

// Dynamic client registration (RFC 7591). Registering grants nothing:
// an IpCosy admin still has to approve each connection.
export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  try {
    let body: unknown = null;
    try {
      body = JSON.parse(await readLimitedText(req, MAX_OAUTH_BODY_BYTES));
    } catch (err) {
      if (err instanceof BodyTooLargeError) return json({ error: "invalid_client_metadata", error_description: err.message }, 413);
    }
    const ip = clientIp(req.headers);
    return json(await registerClient(getStore(), body, new Date(), { registrantIpHash: ip ? sha256("register:" + ip) : null }), 201);
  } catch (err) {
    if (err instanceof OAuthError) return json(err.toJSON(), err.status);
    console.error("[ai-mcp] register failed", err instanceof Error ? err.message : err);
    return json({ error: "server_error" }, 500);
  }
}

export async function OPTIONS() {
  return preflight();
}
