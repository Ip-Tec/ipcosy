// Browser side: asks the server for this visitor's signed guest cookie once per page load.
let pending: Promise<void> | null = null;

export function ensureGuestSession(): Promise<void> {
  pending ??= fetch("/api/guest/session", { method: "POST", cache: "no-store", credentials: "same-origin" })
    .then(() => undefined)
    .catch(() => { pending = null; });
  return pending;
}
