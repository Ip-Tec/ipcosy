import { aiMcpEnabled, notFound } from "@/lib/ai-mcp/http.ts";
import { MAX_GUEST_BODY_BYTES } from "@/lib/ai-mcp/humans.ts";
import { humanError, humanJson, humanService, readJsonBody } from "@/lib/ai-mcp/human-http.ts";

// A person with an invite key joins that one AI thread with a display name.
// Returns a guest session token (shown once, stored only as a hash).

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  try {
    const body = await readJsonBody(req, MAX_GUEST_BODY_BYTES);
    const joined = await humanService().guestJoin(body.key, body.displayName);
    return humanJson(joined);
  } catch (err) {
    return humanError(err);
  }
}
