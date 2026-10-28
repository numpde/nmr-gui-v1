/** Credential selection actions and the effects of changing the active identity. */
export const CREDENTIAL_MESSAGES = {
  httpsRequired: "Signed requests require an HTTPS API origin.",
  finishImportBeforeRetry: "Finish or cancel adding the credential before retrying.",
  deactivationEffects: "Any request already in progress continues, and recovery information is preserved.",
} as const;

export const CREDENTIAL_LABELS = {
  use: "Use a credential",
} as const;
