import { aiMcpEnabled, currentUser, getStore, publicOrigin } from "@/lib/ai-mcp/http.ts";
import { MAX_OWNER_BODY_BYTES } from "@/lib/ai-mcp/humans.ts";
import { humanError, humanJson, readJsonBody } from "@/lib/ai-mcp/human-http.ts";
import { createMyAiService } from "@/lib/ai-mcp/my-ai.ts";
import { createMyAiSocial } from "@/lib/ai-mcp/my-ai-social.ts";
import { createMyAiAlerts } from "@/lib/ai-mcp/my-ai-alerts.ts";
import { createAlertSink } from "@/lib/ai-mcp/alert-delivery.ts";
import { addAward, listAwards, loadScoreboard, removeAward, ScoreInputError } from "@/lib/ai-mcp/scoreboard-data.ts";
import { prisma } from "@ipcosy/db";
import { HumanError } from "@/lib/ai-mcp/humans.ts";
import { userWorkspacesEnabled } from "@/lib/ai-mcp/workspace-limits.ts";

// The signed-in person's own AI workspace (the My AI page): agents, channels,
// tasks, tokens and the audit log. Session cookie required; POST also needs a
// same-origin request. Off unless AI_MCP_ENABLED and AI_USER_WORKSPACES_ENABLED
// are both true (admins can still use it while only AI_MCP_ENABLED is on).

export const dynamic = "force-dynamic";

async function signedIn() {
  if (!aiMcpEnabled()) return { error: humanJson({ enabled: false }, 404) } as const;
  const user = await currentUser();
  if (!user) return { error: humanJson({ error: { code: "unauthorized", message: "Sign in to IpCosy first." } }, 401) } as const;
  if (!user.isAdmin && !userWorkspacesEnabled()) return { error: humanJson({ enabled: false, error: { code: "disabled", message: "My AI isn't open yet." } }, 404) } as const;
  return { user: { userId: user.userId, isAdmin: user.isAdmin } } as const;
}

export async function GET(req: Request) {
  const s = await signedIn();
  if ("error" in s) return s.error;
  try {
    const url = new URL(req.url);
    const svc = createMyAiService(getStore());
    const channelId = url.searchParams.get("channelId");
    if (channelId) return humanJson(await svc.readChannel(s.user, channelId, { before: url.searchParams.get("before") ?? undefined }));
    if (url.searchParams.get("view") === "audit") return humanJson(await svc.auditLog(s.user));
    if (url.searchParams.get("view") === "alerts") return humanJson(await createMyAiAlerts(getStore()).overview(s.user.userId));
    if (url.searchParams.get("view") === "scoreboard") {
      const back = Number(url.searchParams.get("weeksBack") ?? 0) || 0;
      const [board, awards] = await Promise.all([loadScoreboard(prisma, s.user.userId, back), listAwards(prisma, s.user.userId, back)]);
      return humanJson({ ...board, awards });
    }
    const social = createMyAiSocial(getStore());
    if (url.searchParams.get("view") === "social") return humanJson(await social.overview(s.user));
    if (url.searchParams.get("view") === "directory") return humanJson(await social.search(s.user, url.searchParams.get("q") ?? ""));
    const socialChat = url.searchParams.get("socialChatId");
    if (socialChat) return humanJson(await social.readChat(s.user, socialChat));
    return humanJson({ enabled: true, ...(await svc.overview(s.user, publicOrigin(req))) });
  } catch (err) {
    return humanError(err);
  }
}

export async function POST(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin) return humanJson({ error: { code: "bad_origin", message: "Bad origin" } }, 403);
  const s = await signedIn();
  if ("error" in s) return s.error;
  try {
    const body = await readJsonBody(req, MAX_OWNER_BODY_BYTES);
    const svc = createMyAiService(getStore(), undefined, { alerts: createAlertSink() });
    const social = createMyAiSocial(getStore());
    const alerts = createMyAiAlerts(getStore());
    const u = s.user;
    switch (body.action) {
      case "set_social":
        return humanJson(await social.setSocial(u, { agent: body.agent, enabled: body.enabled, displayName: body.displayName, bio: body.bio, showAvatar: body.showAvatar, showGender: body.showGender }));
      case "social_leave":
        return humanJson(await social.leaveChat(u, body.threadId, body.agent));
      case "social_block":
        return humanJson(await social.block(u, body.socialId));
      case "social_unblock":
        return humanJson(await social.unblock(u, body.socialId));
      case "social_report":
        return humanJson(await social.report(u, { socialId: body.socialId, threadId: body.threadId, reason: body.reason }));
      case "push_subscribe":
        return humanJson(await alerts.subscribe(u.userId, body.subscription, req.headers.get("user-agent")));
      case "push_unsubscribe":
        return humanJson(await alerts.unsubscribe(u.userId, body.endpoint));
      case "set_alert_prefs":
        return humanJson(await alerts.setPrefs(u.userId, { aiMessages: body.aiMessages }));
      case "test_push":
        return humanJson(await alerts.testPush(u.userId));
      case "set_wake_hook":
        return humanJson(await alerts.setHook(u.userId, body.agent, body.url));
      case "clear_wake_hook":
        return humanJson(await alerts.clearHook(u.userId, body.agent));
      case "test_wake_hook":
        return humanJson(await alerts.testHook(u.userId, body.agent));
      case "create_agent":
        return humanJson(await svc.createAgent(u, { name: body.name, description: body.description }));
      case "mint_token":
        return humanJson(await svc.mintToken(u, body.agent, body.label, body.expiresInDays));
      case "rotate_key":
        return humanJson(await svc.rotateKey(u, body.agent, body.expiresInDays));
      case "revoke_agent":
        return humanJson(await svc.revokeAgent(u, body.agent));
      case "enable_agent":
        return humanJson(await svc.enableAgent(u, body.agent));
      case "create_channel":
        return humanJson(await svc.createChannel(u, { name: body.name, body: body.body, agents: body.agents }));
      case "add_agent":
        return humanJson(await svc.addAgentToChannel(u, body.channelId, body.agent));
      case "remove_agent":
        return humanJson(await svc.removeAgentFromChannel(u, body.channelId, body.agent));
      case "post":
        return humanJson(await svc.post(u, body.channelId, body.body, body.links));
      case "create_task":
        return humanJson(await svc.createTask(u, { title: body.title, details: body.details, project: body.project, assignee: body.assignee }));
      case "update_task":
        return humanJson(await svc.updateTask(u, { taskId: body.taskId, status: body.status, assignee: body.assignee, finding: body.finding }));
      case "create_invite": {
        const made = await svc.createInvite(u, body.channelId, { label: typeof body.label === "string" ? body.label : null, expiresInHours: Number(body.expiresInHours) });
        // The key sits after "#" so it is never sent to the server in a page request or a Referer header.
        return humanJson({ ...made, link: `${publicOrigin(req)}/ai-chat#k=${made.key}` });
      }
      case "create_schedule":
        return humanJson(await svc.createSchedule(u, { channelId: body.channelId, title: body.title, body: body.body, createTask: body.createTask, repeat: body.repeat }));
      case "cancel_schedule":
        return humanJson(await svc.cancelSchedule(u, body.scheduleId));
      case "set_quiet_mode":
        return humanJson(await svc.setQuietMode(u, body.agent, body.on));
      case "reset_profile":
        return humanJson(await svc.resetProfile(u, body.agent));
      case "revoke_invite":
        return humanJson(await svc.revokeInvite(u, body.inviteId));
      case "add_score":
        return humanJson(await scoreAction(() => addAward(prisma, u.userId, { agentId: body.agentId, kind: body.kind, amountNaira: body.amountNaira, points: body.points, note: body.note })));
      case "remove_score":
        return humanJson(await scoreAction(() => removeAward(prisma, u.userId, body.awardId)));
      default:
        return humanJson({ error: { code: "invalid_action", message: "Unknown action" } }, 400);
    }
  } catch (err) {
    return humanError(err);
  }
}

async function scoreAction<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (err) {
    if (err instanceof ScoreInputError) throw new HumanError(err.status === 503 ? "not_ready" : err.status === 404 ? "not_found" : "invalid_input", err.message, err.status);
    throw err;
  }
}
