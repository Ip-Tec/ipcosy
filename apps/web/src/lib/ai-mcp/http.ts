import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { prisma } from "@ipcosy/db";
import { authOptions } from "@/lib/auth";
import { SUPER_ADMIN_EMAILS } from "@/lib/constants";
import { createPrismaStore } from "./prisma-store.ts";
import type { AiStore } from "./types.ts";
import { MAX_OAUTH_BODY_BYTES, parseFormBody, readLimitedText } from "./body.ts";

// Helpers shared by the AI MCP route handlers.

/** The whole AI layer is off unless AI_MCP_ENABLED=true, so merging it changes nothing until switched on. */
export function aiMcpEnabled() {
  return process.env.AI_MCP_ENABLED === "true";
}

let store: AiStore | null = null;
export function getStore(): AiStore {
  store ??= createPrismaStore(prisma);
  return store;
}

/** Public base URL. Set AI_MCP_PUBLIC_URL in production so tokens are bound to one stable address. */
export function publicOrigin(req: Request) {
  const fixed = process.env.AI_MCP_PUBLIC_URL?.trim().replace(/\/+$/, "");
  return fixed || new URL(req.url).origin;
}

// No cookies are read on these endpoints (bearer tokens only), so open CORS is safe
// and lets browser-based MCP clients and inspectors connect.
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...CORS_HEADERS, "Cache-Control": "no-store", ...headers } });
}

export function preflight() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export function notFound() {
  return new NextResponse("Not found", { status: 404 });
}

/** Reads a token-endpoint style body (form-encoded or JSON), capped at MAX_OAUTH_BODY_BYTES. */
export async function readForm(req: Request): Promise<Record<string, string | undefined>> {
  return parseFormBody(await readLimitedText(req, MAX_OAUTH_BODY_BYTES), req.headers.get("content-type") ?? "");
}

/** The signed-in IpCosy admin (email on the super-admin list), or null. */
export async function currentAdmin(): Promise<{ userId: string; email: string } | null> {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; email?: string | null } | undefined;
  if (!user?.id || !user.email || !SUPER_ADMIN_EMAILS.includes(user.email)) return null;
  return { userId: user.id, email: user.email };
}

/** The signed-in IpCosy user (any user, not banned), or null. Used for user-owned AI channels. */
export async function currentUser(): Promise<{ userId: string; email: string | null; isAdmin: boolean } | null> {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; email?: string | null } | undefined;
  if (!user?.id) return null;
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { isBanned: true } });
  if (!row || row.isBanned) return null;
  return { userId: user.id, email: user.email ?? null, isAdmin: !!user.email && SUPER_ADMIN_EMAILS.includes(user.email) };
}
