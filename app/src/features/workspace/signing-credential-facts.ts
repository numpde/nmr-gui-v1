import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import type { PrincipalRef } from "../../api/principal-ref";
import type { AdmittedSigningCredential } from "./credential-session-controller";

export type SigningCredentialFacts = Readonly<{
  credentialId: ImportedSigningCredential["credentialId"];
  principalRef: PrincipalRef;
  publicKeyFingerprint: ImportedSigningCredential["publicKeyFingerprint"];
  ignoredDocumentKeys: readonly string[];
}>;

export function signingCredentialFacts(
  credential: AdmittedSigningCredential | null
): SigningCredentialFacts | null {
  if (credential === null) return null;
  return Object.freeze({
    credentialId: credential.credentialId,
    principalRef: credential.principalRef,
    publicKeyFingerprint: credential.publicKeyFingerprint,
    ignoredDocumentKeys: Object.freeze([...credential.ignoredDocumentKeys])
  });
}
