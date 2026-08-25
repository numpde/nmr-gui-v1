const WEB_URL_CANDIDATE = /https?:\/\/[^\s<>"'`]+/giu;
const TRAILING_PROSE_PUNCTUATION = /[.,;:!?]+$/u;

export function providerDescriptionLink(description: string): string | undefined {
  for (const match of description.matchAll(WEB_URL_CANDIDATE)) {
    const candidate = trimTrailingProsePunctuation(match[0]);
    try {
      const url = new URL(candidate);
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.username === "" &&
        url.password === ""
      ) {
        return url.toString();
      }
    } catch {
      // Continue to a later candidate in the provider-authored description.
    }
  }
  return undefined;
}

function trimTrailingProsePunctuation(candidate: string): string {
  let trimmed = candidate.replace(TRAILING_PROSE_PUNCTUATION, "");
  trimmed = trimUnmatchedClosingDelimiter(trimmed, "(", ")");
  trimmed = trimUnmatchedClosingDelimiter(trimmed, "[", "]");
  return trimUnmatchedClosingDelimiter(trimmed, "{", "}");
}

function trimUnmatchedClosingDelimiter(
  value: string,
  opening: string,
  closing: string
): string {
  let trimmed = value;
  while (
    trimmed.endsWith(closing) &&
    occurrences(trimmed, closing) > occurrences(trimmed, opening)
  ) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed;
}

function occurrences(value: string, character: string): number {
  let count = 0;
  for (const candidate of value) {
    if (candidate === character) count += 1;
  }
  return count;
}
