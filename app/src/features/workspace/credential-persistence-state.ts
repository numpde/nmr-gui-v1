import type {
  RememberedSigningCredentialIdentity
} from "../../auth/remembered-signing-credential";

export type KnownCredentialRetentionStatus =
  | "session-only"
  | "remembered"
  | "remembered-not-loaded"
  | "remembered-other-origin"
  | "another-credential-remembered";

export type KnownCredentialPersistenceState = Readonly<{
  status: KnownCredentialRetentionStatus;
  conflict?: string;
  retry?: "remember";
}>;

export type CredentialPersistenceBusyState = Readonly<{
  status: "saving" | "removing-saved-copy" | "forgetting";
  target: RememberedSigningCredentialIdentity;
  retryingRemember: boolean;
  browserValueWasRemembered: boolean;
  currentWasRemembered: boolean;
}>;

export type CredentialPersistenceState =
  | Readonly<{ status: "checking" }>
  | CredentialPersistenceBusyState
  | KnownCredentialPersistenceState
  | Readonly<{
      status: "error";
      source: "read" | "mutation";
      message: string;
      retry?: "remember" | "remove-saved-copy";
    }>;

export function persistenceIsBusy(
  state: CredentialPersistenceState
): state is CredentialPersistenceBusyState {
  return state.status === "saving" ||
    state.status === "removing-saved-copy" ||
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
