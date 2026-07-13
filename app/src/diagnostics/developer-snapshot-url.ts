import { redactText } from "../auth/redaction";

const ALWAYS_REDACTED_QUERY_PARAMS = ["cursor"] as const;

export function developerSnapshotUrl(
  url: string,
  secrets: readonly string[],
  additionalRedactedQueryParams: readonly string[] = []
): string {
  try {
    const parsedUrl = new URL(url);
    for (const paramName of [
      ...ALWAYS_REDACTED_QUERY_PARAMS,
      ...additionalRedactedQueryParams
    ]) {
      if (parsedUrl.searchParams.has(paramName)) {
        parsedUrl.searchParams.set(paramName, "[redacted]");
      }
    }
    return redactText(parsedUrl.toString(), secrets);
  } catch {
    return "[invalid URL]";
  }
}
