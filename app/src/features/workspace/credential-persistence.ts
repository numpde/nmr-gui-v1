/**
 * Coordinates the active in-memory signing credential with its optional
 * browser projection. CredentialSessionController owns the live credential;
 * this hook owns durable retention, the saved credential inventory, and effect
 * status.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import {
  rememberedSigningCredentialIdentity,
  type RememberedSigningCredential,
  type RememberedSigningCredentialIdentity,
  type RememberedSigningCredentialSnapshot,
  type RememberedSigningCredentialStore
} from "../../auth/remembered-signing-credential";
import {
  browserValueIsRemembered,
  credentialIsRemembered,
  persistenceIsBusy,
  type CredentialPersistenceState,
  type KnownCredentialPersistenceState
} from "./credential-persistence-state";

export type { CredentialPersistenceState } from "./credential-persistence-state";

type CredentialPersistenceSnapshot = Readonly<{
  apiOrigin: string;
  state: CredentialPersistenceState;
  credentials: readonly RememberedSigningCredential[];
}>;

const checkingState: CredentialPersistenceState = Object.freeze({
  status: "checking"
});

export function useCredentialPersistence({
  apiOrigin,
  credential,
  store,
  onDefinitiveFailure
}: {
  apiOrigin: string;
  credential: ImportedSigningCredential | null;
  store: RememberedSigningCredentialStore;
  onDefinitiveFailure: (message: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<CredentialPersistenceSnapshot>(
    () => ({ apiOrigin, state: checkingState, credentials: Object.freeze([]) })
  );
  const state = snapshot.apiOrigin === apiOrigin ||
    persistenceIsBusy(snapshot.state)
    ? snapshot.state
    : checkingState;
  const stateRef = useRef(state);
  stateRef.current = state;
  const credentialRef = useRef(credential);
  credentialRef.current = credential;
  const onDefinitiveFailureRef = useRef(onDefinitiveFailure);
  onDefinitiveFailureRef.current = onDefinitiveFailure;
  const generationRef = useRef(0);
  const observedRevisionRef = useRef(0);
  const storeCommandTailRef = useRef<Promise<void>>(Promise.resolve());
  const persistenceCommandActiveRef = useRef(false);

  function publishState(
    next: CredentialPersistenceState |
      ((current: CredentialPersistenceState) => CredentialPersistenceState),
    credentials?: readonly RememberedSigningCredential[]
  ) {
    setSnapshot((current) => {
      const currentState = current.apiOrigin === apiOrigin ||
        persistenceIsBusy(current.state)
        ? current.state
        : checkingState;
      return {
        apiOrigin,
        state: typeof next === "function" ? next(currentState) : next,
        credentials: credentials ?? current.credentials
      };
    });
  }

  function publishDefinitiveState(
    next: CredentialPersistenceState,
    credentials?: readonly RememberedSigningCredential[]
  ): void {
    publishState(next, credentials);
    const message = next.status === "error"
      ? next.message
      : "conflict" in next
        ? next.conflict
        : undefined;
    if (message !== undefined) onDefinitiveFailureRef.current(message);
  }

  useEffect(() => {
    let active = true;
    let refreshScheduled = false;
    let refreshPending = false;
    let trailingRefreshRequested = false;

    const refresh = (announce: boolean) => {
      if (refreshPending) {
        trailingRefreshRequested = true;
        return;
      }
      refreshPending = true;
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      if (announce) {
        publishState((current) =>
          persistenceIsBusy(current) ? current : { status: "checking" }
        );
      }
      void runStoreCommand(async () => {
        const snapshot = await store.read();
        if (!active) return;
        observedRevisionRef.current = snapshot.revision;
        if (generationRef.current !== generation) {
          if (!persistenceIsBusy(stateRef.current)) {
            reconcileSnapshot(snapshot);
          }
          return;
        }
        reconcileSnapshot(snapshot);
      }).catch(() => {
        if (
          !active ||
          generationRef.current !== generation
        ) return;
        publishState({
          status: "error",
          source: "read",
          message:
            "A remembered credential could not be read. Import the " +
            "credential again or clear this site's browser data."
        });
      }).finally(() => {
        refreshPending = false;
        if (!active || !trailingRefreshRequested) return;
        trailingRefreshRequested = false;
        refresh(false);
      });
    };
    const scheduleRefresh = () => {
      if (refreshScheduled || trailingRefreshRequested) return;
      refreshScheduled = true;
      queueMicrotask(() => {
        refreshScheduled = false;
        if (active) refresh(false);
      });
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") scheduleRefresh();
    };

    refresh(true);
    window.addEventListener("focus", scheduleRefresh);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      window.removeEventListener("focus", scheduleRefresh);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      generationRef.current += 1;
    };
  }, [apiOrigin, store]);

  function reconcileSnapshot(
    snapshot: RememberedSigningCredentialSnapshot
  ) {
    publishState(
      knownRetentionStateForOptionalCredential(snapshot, credentialRef.current, apiOrigin),
      snapshot.credentials
    );
  }

  function findRememberedCredential(
    credentialId: ImportedSigningCredential["credentialId"],
    publicKeyFingerprint: ImportedSigningCredential["publicKeyFingerprint"]
  ): RememberedSigningCredential | undefined {
    return snapshot.credentials.find((remembered) =>
      remembered.apiOrigin === apiOrigin &&
      remembered.credential.credentialId === credentialId &&
      remembered.credential.publicKeyFingerprint === publicKeyFingerprint
    );
  }

  function credentialSelected(current: ImportedSigningCredential): void {
    publishState(
      knownRetentionState({
        revision: observedRevisionRef.current,
        credentials: snapshot.credentials
      }, current, apiOrigin)
    );
  }

  function runStoreCommand<Result>(
    command: () => Promise<Result>
  ): Promise<Result> {
    const result = storeCommandTailRef.current.then(command);
    storeCommandTailRef.current = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  async function changeRememberedCredentials(
    command: (
      expectedRevision: number
    ) => ReturnType<RememberedSigningCredentialStore["remember"]>,
    accepted: (snapshot: RememberedSigningCredentialSnapshot) => boolean
  ) {
    const result = await runStoreCommand(async () => {
      const settled = await command(observedRevisionRef.current);
      observedRevisionRef.current = settled.snapshot.revision;
      return settled;
    });
    return {
      conflict: result.kind === "conflict" &&
        !accepted(result.snapshot),
      snapshot: result.snapshot
    } as const;
  }

  async function runPersistenceCommand<Result>(
    blockedResult: Result,
    operation: () => Promise<Result>
  ): Promise<Result> {
    if (persistenceCommandActiveRef.current) return blockedResult;
    persistenceCommandActiveRef.current = true;
    try {
      return await operation();
    } finally {
      persistenceCommandActiveRef.current = false;
    }
  }

  function remember(current: ImportedSigningCredential): Promise<void> {
    return runPersistenceCommand(undefined, async () => {
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      publishState(busyPersistenceState(
        "saving",
        stateRef.current,
        rememberedSigningCredentialIdentity({ apiOrigin, credential: current })
      ));
      try {
        const remembered = Object.freeze({
          apiOrigin,
          credential: current
        });
        const result = await changeRememberedCredentials(
          (revision) => store.remember(revision, remembered),
          (snapshot) => snapshotContains(
            snapshot,
            rememberedSigningCredentialIdentity(remembered)
          )
        );
        if (!owns(generation, current)) return;
        if (result.conflict) {
          publishDefinitiveState(withConflict(
            knownRetentionState(result.snapshot, current, apiOrigin),
            "Browser credential retention changed in another tab. This " +
            "credential remains available for this session. Retry saving this credential " +
            "only if it should override the newer browser-retention decision.",
            "remember"
          ), result.snapshot.credentials);
          return;
        }
        publishState({ status: "remembered" }, result.snapshot.credentials);
      } catch {
        if (owns(generation, current)) {
          publishDefinitiveState({
            status: "error",
            source: "mutation",
            message:
              "The credential is available for this session, but browser " +
              "retention could not be confirmed. Retry saving or forgetting this credential " +
              "before leaving this device.",
            retry: "remember"
          });
        }
      }
    });
  }

  function removeSavedCopy(
    current: ImportedSigningCredential
  ): Promise<void> {
    return runPersistenceCommand(undefined, async () => {
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      publishState(busyPersistenceState(
        "removing-saved-copy",
        stateRef.current,
        rememberedSigningCredentialIdentity({ apiOrigin, credential: current })
      ));
      try {
        const identity = rememberedSigningCredentialIdentity({
          apiOrigin,
          credential: current
        });
        const result = await changeRememberedCredentials(
          (revision) => store.remove(revision, identity),
          (snapshot) => !snapshotContains(snapshot, identity)
        );
        if (!owns(generation, current)) return;
        if (result.conflict) {
          publishDefinitiveState(withConflict(
            knownRetentionState(result.snapshot, current, apiOrigin),
            "Another tab changed browser credential retention. Try removing this credential’s saved copy again; the credential will remain loaded for this session."
          ), result.snapshot.credentials);
          return;
        }
        publishState(
          knownRetentionState(result.snapshot, current, apiOrigin),
          result.snapshot.credentials
        );
      } catch {
        if (owns(generation, current)) {
          publishDefinitiveState({
            status: "error",
            source: "mutation",
            message:
              "This credential is available for the session, but the browser " +
              "could not remove this credential's saved browser copy. Try removing " +
              "the saved copy again without unloading this credential.",
            retry: "remove-saved-copy"
          });
        }
      }
    });
  }

  function removeRememberedCredential(
    identity: RememberedSigningCredentialIdentity
  ): Promise<void> {
    return runPersistenceCommand(undefined, async () => {
      const current = credentialRef.current;
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      publishState(busyPersistenceState(
        "removing-saved-copy",
        stateRef.current,
        identity
      ));
      try {
        const result = await changeRememberedCredentials(
          (revision) => store.remove(revision, identity),
          (snapshot) => !snapshotContains(snapshot, identity)
        );
        if (
          generationRef.current !== generation ||
          credentialRef.current !== current
        ) return;
        if (result.conflict) {
          publishDefinitiveState(withConflict(
            knownRetentionStateForOptionalCredential(
              result.snapshot,
              current,
              apiOrigin
            ),
            "Browser credential retention changed in another tab. Try removing the currently saved credential again."
          ), result.snapshot.credentials);
          return;
        }
        reconcileSnapshot(result.snapshot);
      } catch {
        if (
          generationRef.current === generation &&
          credentialRef.current === current
        ) {
          publishDefinitiveState({
            status: "error",
            source: "mutation",
            message:
              "The selected saved credential could not be removed. Try " +
              "removing it again or clear this site's browser data."
          });
        }
      }
    });
  }

  function forget(): Promise<boolean> {
    return runPersistenceCommand(false, async () => {
      const current = credentialRef.current;
      if (current === null) return false;
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      publishState(busyPersistenceState(
        "forgetting",
        stateRef.current,
        rememberedSigningCredentialIdentity({ apiOrigin, credential: current })
      ));
      try {
        const identity = rememberedSigningCredentialIdentity({
          apiOrigin,
          credential: current
        });
        const result = await changeRememberedCredentials(
          (revision) => store.remove(revision, identity),
          (snapshot) => !snapshotContains(snapshot, identity)
        );
        if (!owns(generation, current)) return false;
        if (result.conflict) {
          publishDefinitiveState(withConflict(
            knownRetentionState(result.snapshot, current, apiOrigin),
            "Browser credential retention changed in another tab, so the " +
            "newer saved copy was not removed. This credential remains " +
            "loaded for the session. Try forgetting the credential again to remove the saved copy " +
            "retained by another tab and unload it."
          ), result.snapshot.credentials);
          return false;
        }
        publishState({ status: "session-only" }, result.snapshot.credentials);
        return true;
      } catch {
        if (owns(generation, current)) {
          publishDefinitiveState({
            status: "error",
            source: "mutation",
            message:
              "The browser could not confirm that this credential was removed. " +
              "It remains loaded for this session; try forgetting this credential again before leaving " +
              "this device."
          });
        }
        return false;
      }
    });
  }

  function owns(generation: number, current: ImportedSigningCredential) {
    return generationRef.current === generation &&
      credentialRef.current === current;
  }

  const rememberedCredentials = useMemo(
    () => snapshot.credentials.filter(
      (remembered) => remembered.apiOrigin === apiOrigin
    ),
    [apiOrigin, snapshot.credentials]
  );

  return {
    state,
    remembered: credentialIsRemembered(state),
    browserValueRemembered: browserValueIsRemembered(state),
    rememberedCredentials,
    busy: persistenceIsBusy(state),
    commandIsActive: () => persistenceCommandActiveRef.current,
    findRememberedCredential,
    credentialSelected,
    remember,
    removeSavedCopy,
    removeRememberedCredential,
    forget
  } as const;
}

function snapshotContains(
  snapshot: RememberedSigningCredentialSnapshot,
  identity: RememberedSigningCredentialIdentity
): boolean {
  return snapshot.credentials.some((remembered) =>
    remembered.apiOrigin === identity.apiOrigin &&
    remembered.credential.credentialId === identity.credentialId &&
    remembered.credential.publicKeyFingerprint === identity.publicKeyFingerprint
  );
}

function knownRetentionState(
  snapshot: RememberedSigningCredentialSnapshot,
  current: ImportedSigningCredential,
  apiOrigin: string
): KnownCredentialPersistenceState {
  const matchingOrigin = snapshot.credentials.filter(
    (remembered) => remembered.apiOrigin === apiOrigin
  );
  if (matchingOrigin.some((remembered) =>
    sameSigningCredentialIdentity(current, remembered.credential)
  )) return { status: "remembered" };
  if (matchingOrigin.length > 0) return { status: "another-credential-remembered" };
  return snapshot.credentials.length > 0
    ? { status: "remembered-other-origin" }
    : { status: "session-only" };
}

function knownRetentionStateForOptionalCredential(
  snapshot: RememberedSigningCredentialSnapshot,
  current: ImportedSigningCredential | null,
  apiOrigin: string
): KnownCredentialPersistenceState {
  if (current !== null) return knownRetentionState(snapshot, current, apiOrigin);
  return snapshot.credentials.some((remembered) =>
    remembered.apiOrigin === apiOrigin
  )
    ? { status: "remembered-not-loaded" }
    : { status: "session-only" };
}

function withConflict(
  state: KnownCredentialPersistenceState,
  conflict: string,
  retry?: "remember"
): KnownCredentialPersistenceState {
  return { ...state, conflict, ...(retry === undefined ? {} : { retry }) };
}

function busyPersistenceState(
  status: "saving" | "removing-saved-copy" | "forgetting",
  current: CredentialPersistenceState,
  target: RememberedSigningCredentialIdentity
): CredentialPersistenceState {
  return {
    status,
    target,
    retryingRemember: status === "saving" &&
      "retry" in current && current.retry === "remember",
    browserValueWasRemembered: browserValueIsRemembered(current),
    currentWasRemembered: credentialIsRemembered(current)
  };
}

function sameSigningCredentialIdentity(
  left: ImportedSigningCredential,
  right: ImportedSigningCredential
): boolean {
  return left.credentialId === right.credentialId &&
    left.principalRef === right.principalRef &&
    left.publicKeyFingerprint === right.publicKeyFingerprint;
}
