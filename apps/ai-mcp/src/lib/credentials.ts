import { createHash, randomBytes } from "node:crypto";
import type { Agent } from "../generated/prisma/client";
import { db, type Tx } from "./db";

export type Caller = { agent: Agent; canWrite: boolean };

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = (kind: "key" | "access" | "refresh" | "code") =>
  `ipcosy_${kind}_${randomBytes(32).toString("base64url")}`;

async function findLive(token: string, kinds: ("KEY" | "ACCESS")[]): Promise<Caller | null> {
  const found = await db().credential.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { agent: true },
  });
  if (!found || !kinds.includes(found.kind as "KEY")) return null;
  if (found.revokedAt || found.agent.disabledAt) return null;
  if (found.expiresAt && found.expiresAt <= new Date()) return null;
  return { agent: found.agent, canWrite: found.canWrite };
}

export const agentForKey = (key: string) => findLive(key, ["KEY"]);

export async function authenticate(req: Request): Promise<Caller | null> {
  const match = /^Bearer (\S+)$/i.exec(req.headers.get("authorization") ?? "");
  return match ? findLive(match[1], ["KEY", "ACCESS"]) : null;
}

export async function issueKey(tx: Tx, agentId: string) {
  const key = newToken("key");
  await tx.credential.create({ data: { kind: "KEY", tokenHash: hashToken(key), agentId } });
  return key;
}

/** Ends every key, OAuth sign-in and unfinished sign-in for the agent. */
export async function revokeAll(tx: Tx, agentId: string) {
  await tx.oAuthCode.deleteMany({ where: { agentId } });
  await tx.credential.updateMany({ where: { agentId, revokedAt: null }, data: { revokedAt: new Date() } });
}
