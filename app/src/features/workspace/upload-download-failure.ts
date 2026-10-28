import type { SignedJsonMutationFailure } from "../../api/signed-json-mutation-failure";
import { redactText } from "../../diagnostics/redaction";

/** UI-owned remedies for failures before the browser takes over file delivery. */
export function uploadDownloadFailure(stage: "blocked" | "open" | "prepare" | "authorize" | "handoff") {
  const messages = {
    blocked: "The download tab was blocked. Allow pop-ups for this site, then try “Download file” again.",
    open: "The download tab could not open. Try “Download file” again.",
    prepare: "The request for download access was not sent. Choose “Download file” to try again.",
    authorize: "We couldn’t confirm download access. Choose “Download file” to request access again.",
    handoff: "We couldn’t confirm that the browser received the download request. Check your browser’s downloads before trying “Download file” again."
  };
  return { status: "failed" as const, message: messages[stage] };
}

/** Preserve the API's specific remedy; add a fresh-access retry only for a locally explained failure. */
export function uploadDownloadAccessFailure(failure: SignedJsonMutationFailure, secrets: readonly string[]) {
  const explanation = redactText(failure.message, secrets);
  return { status: "failed" as const, message: failure.evidence === undefined || failure.evidence.problemSource === "fallback"
    ? `${explanation} Try “Download file” again to request fresh access.` : explanation };
}
