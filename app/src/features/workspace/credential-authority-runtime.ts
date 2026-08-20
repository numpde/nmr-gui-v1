import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import {
  rememberedSigningCredentialIdentity,
  type RememberedSigningCredential,
  type RememberedSigningCredentialIdentity
} from "../../auth/remembered-signing-credential";
import type {
  AdmittedSigningCredential,
  CredentialSessionChange,
  CredentialSessionController
} from "./credential-session-controller";

export type CredentialAuthorityRuntime = Readonly<{
  restore: (credential: ImportedSigningCredential) => boolean;
  selectRemembered: (
    credentialId: ImportedSigningCredential["credentialId"],
    publicKeyFingerprint: ImportedSigningCredential["publicKeyFingerprint"]
  ) => boolean;
  removeRemembered: (
    credentialId: ImportedSigningCredential["credentialId"],
    publicKeyFingerprint: ImportedSigningCredential["publicKeyFingerprint"]
  ) => void;
  remember: () => void;
  removeSavedCopy: (credential: AdmittedSigningCredential) => Promise<void>;
  forget: () => Promise<void>;
}>;

export type CredentialAuthorityRuntimePorts = Readonly<{
  controller: Pick<
    CredentialSessionController,
    | "read"
    | "installRestoredCredential"
    | "selectRememberedCredential"
    | "forgetCredential"
  >;
  persistence: Readonly<{
    remember: (credential: ImportedSigningCredential) => Promise<void>;
    removeSavedCopy: (
      credential: ImportedSigningCredential
    ) => Promise<void>;
    findRememberedCredential: (
      credentialId: ImportedSigningCredential["credentialId"],
      publicKeyFingerprint: ImportedSigningCredential["publicKeyFingerprint"]
    ) => RememberedSigningCredential | undefined;
    credentialSelected: (credential: ImportedSigningCredential) => void;
    removeRememberedCredential: (
      identity: RememberedSigningCredentialIdentity
    ) => Promise<void>;
    forget: () => Promise<boolean>;
  }>;
  credentialChangeIsLocked: () => boolean;
  applySessionChange: (change: CredentialSessionChange) => void;
  applyForgottenCredentialConsequences: () => void;
}>;

/** Sequence durable credential authority changes around the live session. */
export function createCredentialAuthorityRuntime(
  ports: CredentialAuthorityRuntimePorts
): CredentialAuthorityRuntime {
  function restore(credential: ImportedSigningCredential): boolean {
    if (ports.credentialChangeIsLocked()) return false;
    const change = ports.controller.installRestoredCredential(credential);
    if (change === undefined) return false;
    ports.applySessionChange(change);
    return true;
  }

  function selectRemembered(
    credentialId: ImportedSigningCredential["credentialId"],
    publicKeyFingerprint: ImportedSigningCredential["publicKeyFingerprint"]
  ): boolean {
    if (ports.credentialChangeIsLocked()) return false;
    const remembered = ports.persistence.findRememberedCredential(
      credentialId,
      publicKeyFingerprint
    );
    if (remembered === undefined) return false;
    const change = ports.controller.selectRememberedCredential(
      remembered.credential
    );
    if (change === undefined) return false;
    ports.applySessionChange(change);
    ports.persistence.credentialSelected(remembered.credential);
    return true;
  }

  function removeRemembered(
    credentialId: ImportedSigningCredential["credentialId"],
    publicKeyFingerprint: ImportedSigningCredential["publicKeyFingerprint"]
  ): void {
    if (ports.credentialChangeIsLocked()) return;
    const remembered = ports.persistence.findRememberedCredential(
      credentialId,
      publicKeyFingerprint
    );
    if (remembered === undefined) return;
    void ports.persistence.removeRememberedCredential(
      rememberedSigningCredentialIdentity(remembered)
    );
  }

  function remember(): void {
    const credential = ports.controller.read().credential;
    if (credential === null || ports.credentialChangeIsLocked()) return;
    void ports.persistence.remember(credential);
  }

  function removeSavedCopy(
    credential: AdmittedSigningCredential
  ): Promise<void> {
    if (
      ports.controller.read().credential !== credential ||
      ports.credentialChangeIsLocked()
    ) return Promise.resolve();
    return ports.persistence.removeSavedCopy(credential);
  }

  async function forget(): Promise<void> {
    if (ports.credentialChangeIsLocked()) return;
    const credential = ports.controller.read().credential;
    if (credential === null) return;

    // The live authority remains installed until durable removal succeeds.
    if (!await ports.persistence.forget()) return;
    if (ports.credentialChangeIsLocked()) return;
    const change = ports.controller.forgetCredential(credential);
    if (change === undefined) return;
    ports.applySessionChange(change);
    ports.applyForgottenCredentialConsequences();
  }

  return Object.freeze({
    restore,
    selectRemembered,
    removeRemembered,
    remember,
    removeSavedCopy,
    forget
  });
}
