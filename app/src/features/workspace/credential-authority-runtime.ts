import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import type {
  AdmittedSigningCredential,
  CredentialSessionChange,
  CredentialSessionController
} from "./credential-session-controller";

export type CredentialAuthorityRuntime = Readonly<{
  restore: (credential: ImportedSigningCredential) => boolean;
  remember: () => void;
  keepSessionOnly: (credential: AdmittedSigningCredential) => Promise<void>;
  forget: () => Promise<void>;
}>;

export type CredentialAuthorityRuntimePorts = Readonly<{
  controller: Pick<
    CredentialSessionController,
    "read" | "installRestoredCredential" | "forgetCredential"
  >;
  persistence: Readonly<{
    remember: (credential: ImportedSigningCredential) => Promise<void>;
    keepSessionOnly: (
      credential: ImportedSigningCredential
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

  function remember(): void {
    const credential = ports.controller.read().credential;
    if (credential === null || ports.credentialChangeIsLocked()) return;
    void ports.persistence.remember(credential);
  }

  function keepSessionOnly(
    credential: AdmittedSigningCredential
  ): Promise<void> {
    if (
      ports.controller.read().credential !== credential ||
      ports.credentialChangeIsLocked()
    ) return Promise.resolve();
    return ports.persistence.keepSessionOnly(credential);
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

  return Object.freeze({ restore, remember, keepSessionOnly, forget });
}
