// Shared limits for support questions, used by the form and the API.
export const SUPPORT_SUBJECT_MAX = 120;
export const SUPPORT_MESSAGE_MAX = 5000;

/** Trims the text and checks its length. Returns the clean text, or an error message. */
export function cleanSupportText(value: unknown, max: number, label: string): { text: string } | { error: string } {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return { error: `${label} is required` };
  if (text.length > max) return { error: `${label} must be ${max.toLocaleString()} characters or fewer` };
  return { text };
}
