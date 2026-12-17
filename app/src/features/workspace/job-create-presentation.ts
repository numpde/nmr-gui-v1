/** Submission controls shared by the two Job creation layouts. */
export const JOB_CREATE_LABELS = {
  create: "Create job",
  retry: "Retry same submission",
  tryAgain: "Try same submission again",
} as const;

// A retry signs the original body and operation reference again so the API can return the original receipt.
export const JOB_CREATE_RETRY_MESSAGE = "Retrying preserves the original request details and identifier. A successful response confirms the same Job’s creation, including when the earlier submission already created it.";
