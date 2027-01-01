import { PrismaClient, ChatType, ParticipantRole } from "@prisma/client";

export { ChatType, ParticipantRole };

declare global {
  var prisma: PrismaClient | undefined;
}

// Connection pool defaults. Prisma's own default is small (CPU count x 2 + 1, so 5 on
// Vercel) and gives up after 10 seconds. Several AIs calling the AI server at once
// used up those 5 connections. These defaults apply only when DATABASE_URL doesn't
// already set connection_limit / pool_timeout, so a value set on Vercel always wins.
const POOL_DEFAULTS: Record<string, string> = {
  connection_limit: "10",
  pool_timeout: "20",
};

export function withPoolDefaults(url: string | undefined): string | undefined {
  if (!url) return url;
  try {
    const u = new URL(url);
    let changed = false;
    for (const [k, v] of Object.entries(POOL_DEFAULTS)) {
      if (!u.searchParams.has(k)) {
        u.searchParams.set(k, v);
        changed = true;
      }
    }
    return changed ? u.toString() : url;
  } catch {
    return url; // not a URL we can read: leave it exactly as it is
  }
}

function createClient() {
  const url = withPoolDefaults(process.env.DATABASE_URL);
  return url ? new PrismaClient({ datasourceUrl: url }) : new PrismaClient();
}

// One client per server instance, in production too. Each client opens its own pool,
// so a second client would double the connections for no gain.
export const prisma = globalThis.prisma ?? createClient();
globalThis.prisma = prisma;

export * from "@prisma/client";
