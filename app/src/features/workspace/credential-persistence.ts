/**
 * Coordinates the active in-memory signing credential with its optional
 * browser projection. The workspace remains the credential authority; this
 * hook owns durable replacement, origin-correlated restore, and effect status.
 */
import { useEffect, useRef, useState } from "react";

import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import type { RememberedSigningCredentialStore } from "../../auth/remembered-signing-credential";

export type CredentialPersistenceState =
  | {
      status:
        | "checking"
        | "session-only"
        | "saving"
        | "remembered"
        | "remembered-other-origin"
        | "forgetting";
    }
  | {
      status: "error";
      message: string;
    };

export function useCredentialPersistence({
  apiOrigin,
  credential,
  store,
  onRestore
}: {
  apiOrigin: string;
  credential: ImportedSigningCredential | null;
  store: RememberedSigningCredentialStore;
  onRestore: (credential: ImportedSigningCredential) => void;
}) {
  const [state, setState] = useState<CredentialPersistenceState>({
    status: "checking"
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const credentialRef = useRef(credential);
  credentialRef.current = credential;
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;
  const generationRef = useRef(0);
  const storeCommandTailRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setState((current) =>
      persistenceIsBusy(current) ? current : { status: "checking" }
    );
    void runStoreCommand(() => store.read())
      .then((remembered) => {
        if (generationRef.current !== generation) return;
        const current = credentialRef.current;
        if (current !== null) {
          const sameCredential = remembered !== null &&
            sameSigningCredentialIdentity(current, remembered.credential);
          setState({
            status: sameCredential
              ? remembered.apiOrigin === apiOrigin
                ? "remembered"
                : "remembered-other-origin"
              : "session-only"
          });
          return;
        }
        if (remembered === null || remembered.apiOrigin !== apiOrigin) {
          setState({ status: "session-only" });
          return;
        }
        onRestoreRef.current(remembered.credential);
        setState({ status: "remembered" });
      })
      .catch(() => {
        if (generationRef.current !== generation) return;
        setState({
          status: "error",
          message:
            "A remembered credential could not be read. Import the " +
            "credential again or clear this site's browser data."
        });
      });
    return () => {
      if (generationRef.current === generation) generationRef.current += 1;
    };
  }, [apiOrigin, store]);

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

  async function remember(current: ImportedSigningCredential) {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setState({ status: "saving" });
    try {
      await runStoreCommand(() => store.remember(apiOrigin, current));
      if (owns(generation, current)) {
        setState({ status: "remembered" });
      }
    } catch {
      if (owns(generation, current)) {
        setState({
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
    setState({ status: "forgetting" });
    try {
      await runStoreCommand(() => store.forget());
      if (owns(generation, current)) {
        setState({ status: "session-only" });
      }
    } catch {
      if (owns(generation, current)) {
        setState({
          status: "error",
          message:
            "This credential is available for the session, but the browser " +
            "could not remove a previously remembered credential. Retry " +
            "Forget before leaving this device."
        });
      }
    }
  }

  async function forget(): Promise<boolean> {
    const current = credentialRef.current;
    if (current === null || persistenceIsBusy(stateRef.current)) return false;
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setState({ status: "forgetting" });
    try {
      await runStoreCommand(() => store.forget());
      if (!owns(generation, current)) return false;
      setState({ status: "session-only" });
      return true;
    } catch {
      if (owns(generation, current)) {
        setState({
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
    busy: persistenceIsBusy(state),
    supersedeRestore,
    remember,
    keepSessionOnly,
    forget
  } as const;
}

function persistenceIsBusy(state: CredentialPersistenceState): boolean {
  return state.status === "saving" || state.status === "forgetting";
}

function credentialIsRemembered(state: CredentialPersistenceState): boolean {
  return state.status === "remembered";
}

function sameSigningCredentialIdentity(
  left: ImportedSigningCredential,
  right: ImportedSigningCredential
): boolean {
  return left.credentialId === right.credentialId &&
    left.principalRef === right.principalRef &&
    left.publicKeyFingerprint === right.publicKeyFingerprint;
}
