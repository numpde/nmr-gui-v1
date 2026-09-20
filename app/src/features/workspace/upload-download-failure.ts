import { redactText } from "../../diagnostics/redaction";

/** UI-owned remedies for failures before the browser takes over file delivery. */
export function uploadDownloadFailure(stage: "blocked" | "open" | "authorize" | "handoff") {
  const messages = {
    blocked: "The download tab was blocked. Allow pop-ups for this site, then try Download file again.",
    open: "The download tab could not open. Try Download file again.",
    authorize: "Download access could not be confirmed. Try Download file again to request fresh access.",
    handoff: "The download could not be handed to your browser. Try Download file again."
  };
  return { status: "failed" as const, message: messages[stage] };
}

export function uploadDownloadAccessFailure(message: string, secrets: readonly string[]) {
  return { status: "failed" as const,
    message: `${redactText(message, secrets)} Try Download file again to request fresh access.` };
}
