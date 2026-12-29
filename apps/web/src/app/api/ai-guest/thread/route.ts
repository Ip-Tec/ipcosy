import { aiMcpEnabled, notFound } from "@/lib/ai-mcp/http.ts";
import { MAX_GUEST_BODY_BYTES } from "@/lib/ai-mcp/humans.ts";
import { humanError, humanJson, humanService, readJsonBody } from "@/lib/ai-mcp/human-http.ts";

// The one thread a guest was invited to. Needs "Authorization: Bearer <guest token>".
// There is no thread id in the request: the token decides which thread, so a guest
// can't ask for any other.

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  try {
    const url = new URL(req.url);
    const before = url.searchParams.get("before") ?? undefined;
    return humanJson(await humanService().guestRead(req.headers.get("authorization"), { before }));
  } catch (err) {
    return humanError(err);
  }
}

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  try {
    const people = humanService();
    // Check the token before reading the body, so strangers can't make the server read large bodies.
    if (!(await people.guestSession(req.headers.get("authorization")))) {
      return humanJson({ error: { code: "unauthorized", message: "Your invite has expired or was revoked." } }, 401);
    }
    const body = await readJsonBody(req, MAX_GUEST_BODY_BYTES);
    return humanJson(await people.guestPost(req.headers.get("authorization"), body.body));
  } catch (err) {
    return humanError(err);
  }
}
