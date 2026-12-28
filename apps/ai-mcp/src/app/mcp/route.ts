import { handleMcp } from "@/lib/mcp";

export const dynamic = "force-dynamic";

// Stateless JSON responses only: there is no server-push stream to open or close.
const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });

export const POST = (req: Request) => handleMcp(req);
export const GET = notAllowed;
export const DELETE = notAllowed;
