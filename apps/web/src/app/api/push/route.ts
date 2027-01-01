import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@ipcosy/db";
import { vapidFromEnv } from "@/lib/ai-mcp/webpush";
import { pushToOwner } from "@/lib/ai-mcp/alert-delivery";
import { cleanPrefs, DEFAULT_CHAT_PUSH_PREFS } from "@/lib/chat-push";
import { PushInputError, PUSH_TABLES_MISSING, subscribeDevice, unsubscribeDevice } from "@/lib/push-devices";

// Phone alerts for a person's own chats and groups (Settings > Notifications).
// Signed-in people only; guests have no settings page.

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

async function signedInUser() {
  const session = await getServerSession(authOptions);
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) return null;
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, isBanned: true } });
  return user && !user.isBanned ? user : null;
}

export async function GET() {
  const user = await signedInUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  const vapid = vapidFromEnv();
  const [row, devices] = await Promise.all([
    prisma.userChatPushPrefs.findUnique({ where: { userId: user.id } }).catch(() => undefined),
    prisma.aiPushSubscription.count({ where: { ownerUserId: user.id } }).catch(() => null),
  ]);
  return json({
    configured: !!vapid,
    publicKey: vapid?.publicKey ?? null,
    devices: devices ?? 0,
    // undefined means the chat-push table isn't there yet (SQL not run).
    ready: row !== undefined && devices !== null,
    prefs: row ? cleanPrefs(row) : DEFAULT_CHAT_PUSH_PREFS,
  });
}

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin) return json({ error: "Forbidden" }, 403);
  const user = await signedInUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    switch (body?.action) {
      case "subscribe":
        return json(await subscribeDevice(prisma, user.id, body.subscription, req.headers.get("user-agent")));
      case "unsubscribe":
        return json(await unsubscribeDevice(prisma, user.id, body.endpoint));
      case "set_prefs": {
        const current = await prisma.userChatPushPrefs.findUnique({ where: { userId: user.id } }).catch(() => undefined);
        if (current === undefined) return json({ error: PUSH_TABLES_MISSING }, 503);
        const input = (body.prefs && typeof body.prefs === "object" ? body.prefs : {}) as Record<string, unknown>;
        const next = cleanPrefs({ ...(current ? cleanPrefs(current) : DEFAULT_CHAT_PUSH_PREFS), ...pickKnown(input) });
        await prisma.userChatPushPrefs.upsert({ where: { userId: user.id }, create: { userId: user.id, ...next }, update: next });
        return json({ prefs: next });
      }
      case "test": {
        if (!vapidFromEnv()) return json({ error: "Phone alerts aren't set up on the server yet." }, 503);
        const sent = await pushToOwner(prisma, user.id, { title: "IpCosy chat alerts work", body: "You'll get alerts like this for new messages.", url: "/", tag: "chat-test", urgency: "normal" });
        return json({ sent });
      }
      default:
        return json({ error: "Unknown action." }, 400);
    }
  } catch (err) {
    if (err instanceof PushInputError) return json({ error: err.message }, err.status);
    console.error("[chat-push] settings", err instanceof Error ? err.message : err);
    return json({ error: "That didn't save. Try again." }, 500);
  }
}

// Only the four known settings are taken from the request.
function pickKnown(input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const k of ["enabled", "dms", "groupMode", "preview"] as const) if (k in input) out[k] = input[k];
  return out;
}
