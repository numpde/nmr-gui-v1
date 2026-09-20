import type { SignedJsonMutationFailure } from "../../api/signed-json-mutation-failure";
import { redactText } from "../../diagnostics/redaction";

/** UI-owned remedies for failures before the browser takes over file delivery. */
export function uploadDownloadFailure(stage: "blocked" | "open" | "prepare" | "authorize" | "handoff") {
  const messages = {
    blocked: "The download tab was blocked. Allow pop-ups for this site, then try Download file again.",
    open: "The download tab could not open. Try Download file again.",
    prepare: "Could not prepare download access. No request was sent. Try Download file again.",
    authorize: "Download access could not be confirmed. Try Download file again to request fresh access.",
    handoff: "The download could not be handed to your browser. Try Download file again."
  };
  return { status: "failed" as const, message: messages[stage] };
}

/** Preserve the API's specific remedy; add a fresh-access retry only for a locally explained failure. */
export function uploadDownloadAccessFailure(failure: SignedJsonMutationFailure, secrets: readonly string[]) {
  const explanation = redactText(failure.message, secrets);
  return { status: "failed" as const, message: failure.evidence === undefined || failure.evidence.problemSource === "fallback"
    ? `${explanation} Try Download file again to request fresh access.` : explanation };
}
