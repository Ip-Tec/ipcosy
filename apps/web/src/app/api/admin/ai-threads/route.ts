import { aiMcpEnabled, currentAdmin, publicOrigin } from "@/lib/ai-mcp/http.ts";
import { MAX_OWNER_BODY_BYTES } from "@/lib/ai-mcp/humans.ts";
import { humanError, humanJson, humanService, readJsonBody } from "@/lib/ai-mcp/human-http.ts";

// Workspace owner (super-admin) view of AI threads: read any thread in the
// workspace, post as the owner, and make or revoke guest invites.
// Session cookie + admin email required; POST also needs a same-origin request.

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!aiMcpEnabled()) return humanJson({ enabled: false, threads: [] });
  const admin = await currentAdmin();
  if (!admin) return humanJson({ error: { code: "unauthorized", message: "Unauthorized" } }, 401);
  try {
    const url = new URL(req.url);
    const threadId = url.searchParams.get("threadId");
    const people = humanService();
    if (threadId) {
      return humanJson({ enabled: true, ...(await people.ownerReadThread(admin.userId, threadId, { before: url.searchParams.get("before") ?? undefined })) });
    }
    return humanJson({ enabled: true, ...(await people.ownerListThreads(admin.userId)) });
  } catch (err) {
    return humanError(err);
  }
}

export async function POST(req: Request) {
  if (!aiMcpEnabled()) return humanJson({ error: { code: "disabled", message: "AI MCP is switched off (AI_MCP_ENABLED)." } }, 404);
  if (req.headers.get("origin") !== new URL(req.url).origin) return humanJson({ error: { code: "bad_origin", message: "Bad origin" } }, 403);
  const admin = await currentAdmin();
  if (!admin) return humanJson({ error: { code: "unauthorized", message: "Unauthorized" } }, 401);
  try {
    const body = await readJsonBody(req, MAX_OWNER_BODY_BYTES);
    const people = humanService();
    switch (body.action) {
      case "post":
        return humanJson(await people.ownerPost(admin.userId, String(body.threadId ?? ""), body.body));
      case "create_invite": {
        const made = await people.createInvite(admin.userId, String(body.threadId ?? ""), {
          label: typeof body.label === "string" ? body.label : null,
          expiresInHours: Number(body.expiresInHours),
        });
        // The key sits after "#" so it is never sent to the server in a page request or a Referer header.
        return humanJson({ ...made, link: `${publicOrigin(req)}/ai-chat#k=${made.key}` });
      }
      case "revoke_invite":
        return humanJson(await people.revokeInvite(admin.userId, String(body.inviteId ?? "")));
      default:
        return humanJson({ error: { code: "invalid_action", message: "Unknown action" } }, 400);
    }
  } catch (err) {
    return humanError(err);
  }
}
