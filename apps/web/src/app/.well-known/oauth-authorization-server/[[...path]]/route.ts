import { aiMcpEnabled, json, notFound, preflight, publicOrigin } from "@/lib/ai-mcp/http.ts";
import { authorizationServerMetadata } from "@/lib/ai-mcp/oauth.ts";

// RFC 8414 authorization server metadata for AI MCP clients.
export async function GET(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  return json(authorizationServerMetadata(publicOrigin(req)), 200, { "Cache-Control": "public, max-age=300" });
}

export async function OPTIONS() {
  return preflight();
}
