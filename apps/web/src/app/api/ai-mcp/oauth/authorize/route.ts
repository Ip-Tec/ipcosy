import { NextResponse } from "next/server";
import { aiMcpEnabled, currentUser, getStore, notFound, publicOrigin, readForm } from "@/lib/ai-mcp/http.ts";
import { userWorkspacesEnabled, WORKSPACE_LIMITS } from "@/lib/ai-mcp/workspace-limits.ts";
import { BodyTooLargeError } from "@/lib/ai-mcp/body.ts";
import { approveAuthorization, OAuthError, readAuthorizeParams, redirectWith, validateAuthorizeRequest } from "@/lib/ai-mcp/oauth.ts";

// Receives the signed-in person's Approve or Deny from /ai-mcp/authorize. The AI
// joins that person's own workspace. Only admins can approve unless
// AI_USER_WORKSPACES_ENABLED is true.
export async function POST(req: Request) {
  if (!aiMcpEnabled()) return notFound();
  const origin = publicOrigin(req);
  // The form must come from IpCosy itself (the session cookie is SameSite=Lax as well).
  const from = req.headers.get("origin");
  if (from !== new URL(req.url).origin && from !== origin) {
    return new NextResponse("Request blocked: it did not come from the IpCosy approval page.", { status: 403 });
  }
  const user = await currentUser();
  if (!user || (!user.isAdmin && !userWorkspacesEnabled())) {
    return new NextResponse(user ? "Connecting your own AIs isn't open yet." : "Sign in to IpCosy first.", { status: 403 });
  }

  let form: Record<string, string | undefined>;
  try {
    form = await readForm(req);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return new NextResponse("Request too large.", { status: 413 });
    throw err;
  }
  const field = (k: string) => form[k] ?? null;
  const params = readAuthorizeParams(field);
  const store = getStore();
  const check = await validateAuthorizeRequest(store, params, origin);
  if ("pageError" in check) return new NextResponse(check.pageError, { status: 400 });
  if ("redirectError" in check) {
    return NextResponse.redirect(redirectWith(params.redirect_uri, { error: check.redirectError, state: params.state, iss: origin }), 303);
  }
  if (field("decision") !== "approve") {
    return NextResponse.redirect(redirectWith(params.redirect_uri, { error: "access_denied", state: params.state, iss: origin }), 303);
  }
  try {
    const agentId = field("agentId");
    const { redirect } = await approveAuthorization(store, {
      ownerUserId: user.userId,
      params,
      agentId: agentId && agentId !== "new" ? agentId : null,
      newAgentName: field("newAgentName"),
      issuer: origin,
      now: new Date(),
      maxAgents: user.isAdmin ? null : WORKSPACE_LIMITS.maxAgentsPerUser,
    });
    return NextResponse.redirect(redirect, 303);
  } catch (err) {
    if (err instanceof OAuthError) return new NextResponse(err.message, { status: 400 });
    console.error("[ai-mcp] approve failed", err instanceof Error ? err.message : err);
    return new NextResponse("Something went wrong.", { status: 500 });
  }
}
