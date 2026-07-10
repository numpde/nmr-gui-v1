export const JOB_LIST_CURSOR_PATTERN = "^[A-Za-z0-9_-]+$";

const JOB_LIST_CURSOR_RE = new RegExp(JOB_LIST_CURSOR_PATTERN);
const PUBLIC_NON_EMPTY_TEXT_RE =
  /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]/u;

export function isPublicNonEmptyText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.trim() === value &&
    !PUBLIC_NON_EMPTY_TEXT_RE.test(value)
  );
}

export function isSha256Fingerprint(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

export function isJobListCursorToken(value: unknown): value is string {
  return typeof value === "string" && JOB_LIST_CURSOR_RE.test(value);
}

export function isJobListCursorTokenOrNull(
  value: unknown
): value is string | null {
  return value === null || isJobListCursorToken(value);
}
