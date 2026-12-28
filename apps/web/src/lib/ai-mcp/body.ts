// Request body reading with a hard size cap, counted in bytes (not characters),
// enforced while streaming so an oversized body is never fully buffered.

export const MAX_MCP_BODY_BYTES = 256 * 1024;
export const MAX_OAUTH_BODY_BYTES = 16 * 1024;

export class BodyTooLargeError extends Error {
  maxBytes: number;
  constructor(maxBytes: number) {
    super(`Request body is larger than ${maxBytes} bytes.`);
    this.maxBytes = maxBytes;
  }
}

export async function readLimitedText(req: Request, maxBytes: number): Promise<string> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError(maxBytes);
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BodyTooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(all);
}

/** Token-endpoint style body: form-encoded (standard) or JSON, string values only. */
export function parseFormBody(text: string, contentType: string): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  if (contentType.includes("application/json")) {
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      return out;
    }
    if (body && typeof body === "object" && !Array.isArray(body)) {
      for (const [k, v] of Object.entries(body)) if (typeof v === "string") out[k] = v;
    }
    return out;
  }
  for (const [k, v] of new URLSearchParams(text)) out[k] = v;
  return out;
}
