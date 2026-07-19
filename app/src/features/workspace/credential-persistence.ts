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
        | "forgetting";
    }
  | {
      status: "error";
      retention: "session-only" | "remembered";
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

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setState({ status: "checking" });
    void store.read(apiOrigin)
      .then((remembered) => {
        if (generationRef.current !== generation) return;
        const current = credentialRef.current;
        if (current !== null) {
          setState({
            status: remembered !== null &&
                sameSigningCredentialIdentity(current, remembered)
              ? "remembered"
              : "session-only"
          });
          return;
        }
        if (remembered === null) {
          setState({ status: "session-only" });
          return;
        }
        onRestoreRef.current(remembered);
        setState({ status: "remembered" });
      })
      .catch(() => {
        if (generationRef.current !== generation) return;
        setState({
          status: "error",
          retention: "session-only",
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

  async function remember(current: ImportedSigningCredential) {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setState({ status: "saving" });
    try {
      await store.remember(apiOrigin, current);
      if (owns(generation, current)) setState({ status: "remembered" });
    } catch {
      if (owns(generation, current)) {
        setState({
          status: "error",
          retention: "session-only",
          message:
            "The credential is available for this session but could not be " +
            "remembered by this browser."
        });
      }
    }
  }

  async function keepSessionOnly(current: ImportedSigningCredential) {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    if (stateRef.current.status === "session-only") {
      setState({ status: "session-only" });
      return;
    }
    setState({ status: "forgetting" });
    try {
      await store.forget();
      if (owns(generation, current)) setState({ status: "session-only" });
    } catch {
      if (owns(generation, current)) {
        setState({
          status: "error",
          retention: "session-only",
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
    const wasRemembered = credentialIsRemembered(stateRef.current);
    setState({ status: "forgetting" });
    try {
      await store.forget();
      if (!owns(generation, current)) return false;
      setState({ status: "session-only" });
      return true;
    } catch {
      if (owns(generation, current)) {
        setState({
          status: "error",
          retention: wasRemembered ? "remembered" : "session-only",
          message:
            "The browser could not forget this credential. It remains " +
            "loaded; retry before leaving this device."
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
  return state.status === "remembered" ||
    (state.status === "error" && state.retention === "remembered");
}

function sameSigningCredentialIdentity(
  left: ImportedSigningCredential,
  right: ImportedSigningCredential
): boolean {
  return left.credentialId === right.credentialId &&
    left.principalRef === right.principalRef &&
    left.publicKeyFingerprint === right.publicKeyFingerprint;
}
