/** Submission controls shared by the two Job creation layouts. */
export const JOB_CREATE_LABELS = {
  create: "Create job",
  retry: "Retry same submission",
  tryAgain: "Try same submission again",
} as const;

/**
 * @displayWhen An unconfirmed Job submission displays retry guidance.
 * @evidence Retry preserves the original body and operation reference with a fresh signature; only a successful response establishes creation or recovery of the original creation receipt.
 */
export const JOB_CREATE_RETRY_MESSAGE = "Retrying preserves the original request details and identifier. A successful response confirms the same Job’s creation, including when the earlier submission already created it.";
