import { NextResponse } from "next/server";
import { BodyTooLargeError, readLimitedText } from "./body.ts";
import { HumanError, createHumanService } from "./humans.ts";
import { getStore } from "./http.ts";

// Helpers for the owner and guest endpoints. These are same-origin only (no CORS headers).

export const humanService = () => createHumanService(getStore());

export function humanJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" },
  });
}

/** Reads a JSON object body, capped in bytes. */
export async function readJsonBody(req: Request, maxBytes: number): Promise<Record<string, unknown>> {
  let raw: string;
  try {
    raw = await readLimitedText(req, maxBytes);
  } catch (err) {
    if (err instanceof BodyTooLargeError) throw new HumanError("too_large", "That message is too large.", 413);
    throw err;
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw new HumanError("invalid_json", "The request could not be read.");
  }
}

/** Turns a HumanError into a JSON error; anything else becomes a generic 500. */
export function humanError(err: unknown) {
  if (err instanceof HumanError) return humanJson({ error: { code: err.code, message: err.message } }, err.status);
  // A table or column the code needs isn't in the database yet: say which, so the owner knows to run its SQL.
  const db = err as { code?: unknown; meta?: { table?: unknown; modelName?: unknown; column?: unknown } };
  if (db?.code === "P2021" || db?.code === "P2022") {
    const table = String(db.meta?.table ?? db.meta?.modelName ?? "a table").replace(/[^A-Za-z0-9_.`]/g, "");
    const what = db.code === "P2021" ? `the ${table} table is missing` : `a column in ${table} is missing`;
    console.error("[ai-mcp] database not set up:", db.code, table);
    return humanJson({ error: { code: "setup_needed", message: `This part of IpCosy isn't set up yet: ${what} in the database. Run its SQL, then try again.` } }, 503);
  }
  console.error("[ai-mcp] people endpoint failed", err instanceof Error ? err.message : err);
  return humanJson({ error: { code: "internal_error", message: "Something went wrong on the server." } }, 500);
}
