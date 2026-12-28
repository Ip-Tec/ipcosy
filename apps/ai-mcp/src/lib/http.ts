import { db } from "./db";

export class TooLarge extends Error {}

/** Reads a body without trusting Content-Length. */
export async function readText(req: Request, maxBytes: number): Promise<string> {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new TooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Vercel overwrites x-real-ip, so a caller cannot forge it there. */
export const clientIp = (req: Request) => req.headers.get("x-real-ip") ?? "unknown";

/** Fixed-window limiter in the database, because serverless instances share no memory. */
export async function allow(name: string, limit: number, windowSeconds: number) {
  const now = Date.now();
  const window = Math.floor(now / (windowSeconds * 1000));
  const key = `${name}:${window}`.slice(0, 191);
  const expiresAt = new Date((window + 1) * windowSeconds * 1000);
  await db().$executeRaw`INSERT INTO RateBucket (\`key\`, \`count\`, expiresAt) VALUES (${key}, 1, ${expiresAt})
    ON DUPLICATE KEY UPDATE \`count\` = \`count\` + 1`;
  const bucket = await db().rateBucket.findUnique({ where: { key } });
  if (Math.random() < 0.01) {
    await db().rateBucket.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });
  }
  return (bucket?.count ?? 1) <= limit;
}
