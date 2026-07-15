import { isWellFormedUnicode } from "../protocol/unicode";

export const RESOURCE_REF_PATTERN =
  "^[a-z][a-z0-9_]*:[A-Za-z0-9_.-]+(?![\\s\\S])";

const RESOURCE_REF_RE = new RegExp(RESOURCE_REF_PATTERN);
const PUBLIC_NON_EMPTY_TEXT_RE =
  /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]/u;

export function isPublicNonEmptyText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    isWellFormedUnicode(value) &&
    value.length > 0 &&
    value.trim() === value &&
    !PUBLIC_NON_EMPTY_TEXT_RE.test(value)
  );
}

export function isResourceRef(value: unknown): value is string {
  return typeof value === "string" && RESOURCE_REF_RE.test(value);
}

export function isSafeIntegerInRange(
  value: unknown,
  minimum: number,
  maximum: number
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}
