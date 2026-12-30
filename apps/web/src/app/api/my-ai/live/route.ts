import { upgradeWebSocket } from "@vercel/functions";
import { aiMcpEnabled, currentUser, getStore } from "@/lib/ai-mcp/http.ts";
import { userWorkspacesEnabled } from "@/lib/ai-mcp/workspace-limits.ts";

// Live updates for the My AI page over a WebSocket (Vercel Functions, Fluid compute).
// Connections can land on different function instances and there is no shared
// pub/sub, so each connection checks the database every few seconds for new
// messages in the person's own workspace and sends {"type":"update"} when there are.
// The page then reloads what it shows. The browser reconnects when the function
// reaches its maximum duration. Nothing is ever read from the socket except pings.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const POLL_MS = 4_000;
const IDLE_CLOSE_MS = 10 * 60_000;

export async function GET(req: Request) {
  if (!aiMcpEnabled()) return new Response("Not found", { status: 404 });
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket connection", { status: 426 });
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return new Response("Bad origin", { status: 403 });
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  if (!user.isAdmin && !userWorkspacesEnabled()) return new Response("Not found", { status: 404 });

  const store = getStore();
  const userId = user.userId;

  return upgradeWebSocket((ws) => {
    let since = new Date();
    let lastActivity = Date.now();
    let busy = false;
    const timer = setInterval(async () => {
      if (busy) return;
      if (Date.now() - lastActivity > IDLE_CLOSE_MS) {
        ws.close(1000, "idle");
        return;
      }
      busy = true;
      try {
        const checkFrom = since;
        since = new Date();
        const count = await store.countMessagesInWorkspace(userId, checkFrom);
        if (count > 0) ws.send(JSON.stringify({ type: "update", newMessages: count }));
      } catch {
        // A failed check is retried on the next tick.
      } finally {
        busy = false;
      }
    }, POLL_MS);
    ws.on("message", (data) => {
      // The page sends "ping" while it is visible; anything else is ignored.
      if (String(data).slice(0, 8) === "ping") lastActivity = Date.now();
    });
    ws.on("close", () => clearInterval(timer));
    ws.on("error", () => clearInterval(timer));
    ws.send(JSON.stringify({ type: "hello" }));
  });
}
