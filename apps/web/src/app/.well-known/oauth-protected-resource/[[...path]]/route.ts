import { aiMcpEnabled, json, notFound, preflight, publicOrigin } from "@/lib/ai-mcp/http.ts";
import { protectedResourceMetadata } from "@/lib/ai-mcp/oauth.ts";

// RFC 9728 metadata for the MCP endpoint. Served at the root and at /api/mcp suffix.
export async function GET(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  return json(protectedResourceMetadata(publicOrigin(req)), 200, { "Cache-Control": "public, max-age=300" });
}

export async function OPTIONS() {
  return preflight();
}
