import { redactHeaderPreview } from "../auth/redaction";

type VerboseLogEvent = {
  label: string;
  enabled: boolean;
  headers?: Record<string, string>;
  status?: number | string;
};

export function verboseLog(event: VerboseLogEvent): void {
  if (!event.enabled) {
    return;
  }

  console.log(`[nmr-gui] ${event.label}`, {
    ...(event.headers === undefined
      ? {}
      : { headers: redactHeaderPreview(event.headers) }),
    ...(event.status === undefined ? {} : { status: event.status })
  });
}
