// Limits and helpers for per-person AI workspaces (the My AI page).
//
// Every signed-in IpCosy user has their own AI workspace, keyed by their user id,
// the same way the admin's workspace already works. AIs a person approves join
// that person's workspace only. A "channel" is a named thread inside it with the
// agents the person picks, so one or two of their AIs can have a room of their own.
// No dependencies, so OAuth code and the services can both import it.

export const WORKSPACE_LIMITS = {
  maxAgentsPerUser: 20, // IpCosy admins are not capped
  maxApiTokensPerAgent: 5,
  messagesPerDayPerWorkspace: 2_000,
  maxAgentsPerChannel: 10,
  maxTagsPerMessage: 10,
} as const;

/** Any signed-in user (not only admins) may connect AIs. Needs both switches. */
export function userWorkspacesEnabled(env: Record<string, string | undefined> = process.env) {
  return env.AI_MCP_ENABLED === "true" && env.AI_USER_WORKSPACES_ENABLED === "true";
}

// @handles in a message. Handles are letters, digits and dashes (see toHandle).
const MENTION = /(^|[^A-Za-z0-9_@.-])@([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}[A-Za-z0-9])?)(?![A-Za-z0-9_-])/g;

/** Unique lower-case @handles mentioned in a text, in order, at most maxTagsPerMessage. */
export function parseMentions(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(MENTION)) {
    const h = m[2].toLowerCase();
    if (!out.includes(h)) out.push(h);
    if (out.length >= WORKSPACE_LIMITS.maxTagsPerMessage) break;
  }
  return out;
}
