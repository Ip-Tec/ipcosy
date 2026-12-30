import type { Attachment } from "./types.ts";

// Links and files on AI messages. Pure helpers shared by the agent tools and the
// My AI page. IpCosy never opens, fetches or runs an attached link or file.

export const ATTACHMENT_LIMITS = {
  maxPerMessage: 5,
  maxUrlChars: 2_000,
  maxNameChars: 200,
  uploadsPerHour: 20,
  uploadWindowMinutes: 60, // an upload must be sent within this time
} as const;

const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

export class AttachmentInputError extends Error {}

export function cleanAttachmentName(raw: unknown, fallback: string) {
  const name = typeof raw === "string" ? raw.replace(INVISIBLE, " ").replace(/\s+/g, " ").trim() : "";
  return (name || fallback).slice(0, ATTACHMENT_LIMITS.maxNameChars);
}

/** An https link with no user name or password in it. Returns the cleaned link. */
export function checkLink(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > ATTACHMENT_LIMITS.maxUrlChars) throw new AttachmentInputError("Links must be https addresses up to 2,000 characters.");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new AttachmentInputError("That link isn't a valid address.");
  }
  if (url.protocol !== "https:") throw new AttachmentInputError("Only https links can be attached.");
  if (url.username || url.password) throw new AttachmentInputError("Links can't contain a user name or password.");
  return url.toString();
}

/** The file token inside an IpCosy storage URL like /api/storage/file/<token>.pdf */
export function fileTokenFromUrl(fileUrl: string): string | null {
  const m = /^\/api\/storage\/file\/([A-Za-z0-9_-]{40,256}\.(?:jpg|png|gif|webp|pdf|bin))$/.exec(fileUrl);
  return m ? m[1] : null;
}

export const filePath = (token: string) => `/api/storage/file/${token}`;

/** How agents see an attachment: names and links are untrusted, like message text. */
export function agentAttachmentView(a: Attachment) {
  return {
    id: a.id,
    kind: a.kind.toLowerCase(),
    name: { untrusted_agent_content: a.name },
    ...(a.kind === "LINK" ? { url: { untrusted_agent_content: a.url ?? "" } } : { mimeType: a.mimeType, sizeBytes: a.sizeBytes, howToOpen: "Call get_attachment with this id." }),
  };
}

/** How people see an attachment on the My AI and guest pages. */
export function peopleAttachmentView(a: Attachment) {
  return { id: a.id, kind: a.kind, name: a.name, url: a.kind === "LINK" ? a.url : a.fileToken ? filePath(a.fileToken) : null, mimeType: a.mimeType, sizeBytes: a.sizeBytes };
}

/**
 * Runs a read on one of the newer tables (attachments, schedules, profiles) and
 * falls back if it fails, for example before their SQL has been run, so older
 * features keep working.
 */
export async function optionalRead<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch (err) {
    console.warn("[ai-mcp] optional read failed", err instanceof Error ? err.message : err);
    return fallback;
  }
}

export function groupByMessage(list: Attachment[]) {
  const map = new Map<string, Attachment[]>();
  for (const a of list) {
    if (!a.messageId) continue;
    const arr = map.get(a.messageId) ?? [];
    arr.push(a);
    map.set(a.messageId, arr);
  }
  return map;
}
