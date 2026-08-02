export type KnownCredentialRetentionStatus =
  | "session-only"
  | "remembered"
  | "remembered-not-loaded"
  | "remembered-other-origin"
  | "another-credential-remembered";

export type KnownCredentialPersistenceState = Readonly<{
  status: KnownCredentialRetentionStatus;
  conflict?: string;
}>;

export type CredentialPersistenceBusyState = Readonly<{
  status: "saving" | "keeping-session-only" | "forgetting";
  browserValueWasRemembered: boolean;
  currentWasRemembered: boolean;
}>;

export type CredentialPersistenceState =
  | Readonly<{ status: "checking" }>
  | CredentialPersistenceBusyState
  | KnownCredentialPersistenceState
  | Readonly<{
      status: "error";
      message: string;
      retry?: "keep-session-only";
    }>;

export function persistenceIsBusy(
  state: CredentialPersistenceState
): state is CredentialPersistenceBusyState {
  return state.status === "saving" ||
    state.status === "keeping-session-only" ||
    state.status === "forgetting";
}

export function credentialIsRemembered(
  state: CredentialPersistenceState
): boolean {
  return state.status === "remembered" ||
    (persistenceIsBusy(state) && state.currentWasRemembered);
}

export function browserValueIsRemembered(
  state: CredentialPersistenceState
): boolean {
  return state.status === "remembered" ||
    state.status === "remembered-not-loaded" ||
    state.status === "remembered-other-origin" ||
    state.status === "another-credential-remembered" ||
    (persistenceIsBusy(state) && state.browserValueWasRemembered);
}
