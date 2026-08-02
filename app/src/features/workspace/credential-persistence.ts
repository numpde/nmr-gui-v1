/**
 * Coordinates the active in-memory signing credential with its optional
 * browser projection. CredentialSessionController owns the live credential;
 * this hook owns durable replacement, origin-correlated restore, and effect
 * status.
 */
import { useEffect, useRef, useState } from "react";

import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import type {
  RememberedSigningCredential,
  RememberedSigningCredentialSnapshot,
  RememberedSigningCredentialStore
} from "../../auth/remembered-signing-credential";

type KnownCredentialRetentionStatus =
  | "session-only"
  | "remembered"
  | "remembered-not-loaded"
  | "remembered-other-origin"
  | "another-credential-remembered";

type KnownCredentialPersistenceState = Readonly<{
  status: KnownCredentialRetentionStatus;
  conflict?: string;
}>;

type CredentialPersistenceBusyState = Readonly<{
  status: "saving" | "keeping-session-only" | "forgetting";
  browserValueWasRemembered: boolean;
  currentWasRemembered: boolean;
}>;

export type CredentialPersistenceState =
  | {
      status: "checking";
    }
  | CredentialPersistenceBusyState
  | KnownCredentialPersistenceState
  | {
      status: "error";
      message: string;
      retry?: "keep-session-only";
    };

type CredentialPersistenceSnapshot = Readonly<{
  apiOrigin: string;
  state: CredentialPersistenceState;
}>;

const checkingState: CredentialPersistenceState = Object.freeze({
  status: "checking"
});

export function useCredentialPersistence({
  apiOrigin,
  credential,
  store,
  onRestore
}: {
  apiOrigin: string;
  credential: ImportedSigningCredential | null;
  store: RememberedSigningCredentialStore;
  onRestore: (credential: ImportedSigningCredential) => boolean;
}) {
  const [snapshot, setSnapshot] = useState<CredentialPersistenceSnapshot>(
    () => ({ apiOrigin, state: checkingState })
  );
  const state = snapshot.apiOrigin === apiOrigin ||
    persistenceIsBusy(snapshot.state)
    ? snapshot.state
    : checkingState;
  const stateRef = useRef(state);
  stateRef.current = state;
  const credentialRef = useRef(credential);
  credentialRef.current = credential;
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;
  const generationRef = useRef(0);
  const observedRevisionRef = useRef(0);
  const storeCommandTailRef = useRef<Promise<void>>(Promise.resolve());

  function publishState(
    next: CredentialPersistenceState |
      ((current: CredentialPersistenceState) => CredentialPersistenceState)
  ) {
    setSnapshot((current) => {
      const currentState = current.apiOrigin === apiOrigin ||
        persistenceIsBusy(current.state)
        ? current.state
        : checkingState;
      return {
        apiOrigin,
        state: typeof next === "function" ? next(currentState) : next
      };
    });
  }

  useEffect(() => {
    let active = true;
    let refreshScheduled = false;

    const refresh = (announce: boolean) => {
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
            reconcileSnapshot(snapshot, false);
          }
          return;
        }
        reconcileSnapshot(snapshot, true);
      }).catch(() => {
        if (
          !active ||
          generationRef.current !== generation
        ) return;
        publishState({
          status: "error",
          message:
            "A remembered credential could not be read. Import the " +
            "credential again or clear this site's browser data."
        });
      });
    };
    const scheduleRefresh = () => {
      if (refreshScheduled) return;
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
    snapshot: RememberedSigningCredentialSnapshot,
    allowRestore: boolean
  ) {
    const remembered = snapshot.remembered;
    const current = credentialRef.current;
    if (current !== null) {
      publishState(knownRetentionState(snapshot, current, apiOrigin));
      return;
    }
    if (remembered === null || remembered.apiOrigin !== apiOrigin) {
      publishState({ status: "session-only" });
      return;
    }
    if (!allowRestore) {
      publishState({ status: "remembered-not-loaded" });
      return;
    }
    const restored = onRestoreRef.current(remembered.credential);
    publishState({
      status: restored ? "remembered" : "remembered-not-loaded"
    });
  }

  function supersedeRestore() {
    generationRef.current += 1;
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

  async function replaceRememberedCredential(
    remembered: RememberedSigningCredential | null
  ) {
    const result = await runStoreCommand(async () => {
      const settled = await store.replace(
        observedRevisionRef.current,
        remembered
      );
      observedRevisionRef.current = settled.snapshot.revision;
      return settled;
    });
    return {
      conflict: result.kind === "conflict" &&
        !snapshotMatchesReplacement(result.snapshot, remembered),
      snapshot: result.snapshot
    } as const;
  }

  async function remember(current: ImportedSigningCredential) {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    publishState(busyPersistenceState("saving", stateRef.current));
    try {
      const result = await replaceRememberedCredential(Object.freeze({
        apiOrigin,
        credential: current
      }));
      if (!owns(generation, current)) return;
      if (result.conflict) {
        publishState(withConflict(
          knownRetentionState(result.snapshot, current, apiOrigin),
          "Browser credential retention changed in another tab. This " +
          "credential remains available for this session. Retry Remember " +
          "only if it should override the newer browser-retention decision."
        ));
        return;
      }
      publishState({ status: "remembered" });
    } catch {
      if (owns(generation, current)) {
        publishState({
          status: "error",
          message:
            "The credential is available for this session, but browser " +
            "retention could not be confirmed. Retry Remember or Forget " +
            "before leaving this device."
        });
      }
    }
  }

  async function keepSessionOnly(current: ImportedSigningCredential) {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    publishState(busyPersistenceState("keeping-session-only", stateRef.current));
    try {
      const result = await replaceRememberedCredential(null);
      if (!owns(generation, current)) return;
      if (result.conflict) {
        publishState(withConflict(
          knownRetentionState(result.snapshot, current, apiOrigin),
          "Another tab changed browser credential retention. Choose Keep " +
          "session-only to remove that newer browser value while keeping " +
          "this credential loaded."
        ));
        return;
      }
      publishState({ status: "session-only" });
    } catch {
      if (owns(generation, current)) {
        publishState({
          status: "error",
          message:
            "This credential is available for the session, but the browser " +
            "could not remove a previously remembered credential. Choose " +
            "Keep session-only to retry without unloading this credential.",
          retry: "keep-session-only"
        });
      }
    }
  }

  async function forget(): Promise<boolean> {
    const current = credentialRef.current;
    if (current === null || persistenceIsBusy(stateRef.current)) return false;
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    publishState(busyPersistenceState("forgetting", stateRef.current));
    try {
      const result = await replaceRememberedCredential(null);
      if (!owns(generation, current)) return false;
      if (result.conflict) {
        publishState(withConflict(
          knownRetentionState(result.snapshot, current, apiOrigin),
          "Browser credential retention changed in another tab, so the " +
          "newer browser value was not removed. This credential remains " +
          "loaded for the session. Retry Forget to remove the credential " +
          "currently retained by another tab and unload this credential."
        ));
        return false;
      }
      publishState({ status: "session-only" });
      return true;
    } catch {
      if (owns(generation, current)) {
        publishState({
          status: "error",
          message:
            "The browser could not confirm that this credential was removed. " +
            "It remains loaded for this session; retry Forget before leaving " +
            "this device."
        });
      }
      return false;
    }
  }

  function owns(generation: number, current: ImportedSigningCredential) {
    return generationRef.current === generation &&
      credentialRef.current === current;
  }

  return {
    state,
    remembered: credentialIsRemembered(state),
    browserValueRemembered: browserValueIsRemembered(state),
    busy: persistenceIsBusy(state),
    supersedeRestore,
    remember,
    keepSessionOnly,
    forget
  } as const;
}

function snapshotMatchesReplacement(
  snapshot: RememberedSigningCredentialSnapshot,
  replacement: RememberedSigningCredential | null
): boolean {
  if (snapshot.remembered === null || replacement === null) {
    return snapshot.remembered === replacement;
  }
  return snapshot.remembered.apiOrigin === replacement.apiOrigin &&
    sameSigningCredentialIdentity(
      snapshot.remembered.credential,
      replacement.credential
    );
}

function knownRetentionState(
  snapshot: RememberedSigningCredentialSnapshot,
  current: ImportedSigningCredential,
  apiOrigin: string
): KnownCredentialPersistenceState {
  const remembered = snapshot.remembered;
  if (remembered === null) return { status: "session-only" };
  if (!sameSigningCredentialIdentity(current, remembered.credential)) {
    return { status: "another-credential-remembered" };
  }
  return {
    status: remembered.apiOrigin === apiOrigin
      ? "remembered"
      : "remembered-other-origin"
  };
}

function withConflict(
  state: KnownCredentialPersistenceState,
  conflict: string
): KnownCredentialPersistenceState {
  return { ...state, conflict };
}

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

function busyPersistenceState(
  status: "saving" | "keeping-session-only" | "forgetting",
  current: CredentialPersistenceState
): CredentialPersistenceState {
  return {
    status,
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
