export const PROBLEM_REQUEST_ID_MIN_LENGTH = 1;
export const PROBLEM_REQUEST_ID_MAX_LENGTH = 128;
export const PROBLEM_REQUEST_ID_PATTERN =
  "^[\\u0021-\\u007e]+(?![\\s\\S])";

export function isProblemRequestId(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length < PROBLEM_REQUEST_ID_MIN_LENGTH ||
    value.length > PROBLEM_REQUEST_ID_MAX_LENGTH
  ) {
    return false;
  }
  return [...value].every((character) => {
    const codePoint = character.codePointAt(0);
    return codePoint !== undefined && codePoint >= 0x21 && codePoint <= 0x7e;
  });
}
