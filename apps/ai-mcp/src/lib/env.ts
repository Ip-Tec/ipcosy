type Env = Record<string, string | undefined>;

function sameDatabase(a: URL, b: URL) {
  const port = (u: URL) => u.port || "3306";
  return a.hostname === b.hostname && port(a) === port(b) && a.pathname === b.pathname;
}

/** Connection settings, refusing to start against IpCosy's own database. */
export function databaseConfig(env: Env = process.env) {
  const raw = env.AI_MCP_DATABASE_URL;
  if (!raw) throw new Error("AI_MCP_DATABASE_URL is not set");
  const url = new URL(raw);
  if (env.DATABASE_URL && sameDatabase(url, new URL(env.DATABASE_URL))) {
    throw new Error("AI_MCP_DATABASE_URL must not be the IpCosy DATABASE_URL");
  }
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit: 5,
    // Hosted databases must present a valid certificate.
    ...(local ? { allowPublicKeyRetrieval: true } : { ssl: { rejectUnauthorized: true } }),
  };
}

/** Never derived from request headers, which a caller controls. */
export function publicUrl(env: Env = process.env) {
  const raw = env.AI_MCP_PUBLIC_URL;
  if (!raw) throw new Error("AI_MCP_PUBLIC_URL is not set");
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("AI_MCP_PUBLIC_URL must use https");
  }
  return url.origin;
}

export const mcpUrl = () => `${publicUrl()}/mcp`;
