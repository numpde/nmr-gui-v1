import type { ImportedSigningCredential } from "../../auth/client-signing-credential";
import type { RememberedSigningCredential } from
  "../../auth/remembered-signing-credential";
import { requirePrincipalRef, type PrincipalRef } from "../../api/principal-ref";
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

export function rememberedSigningCredentialFacts(
  credentials: readonly RememberedSigningCredential[],
  active: AdmittedSigningCredential | null
): readonly SigningCredentialFacts[] {
  return Object.freeze(credentials.flatMap((remembered) => {
    const credential = remembered.credential;
    if (
      credential.credentialId === active?.credentialId &&
      credential.publicKeyFingerprint === active.publicKeyFingerprint
    ) return [];
    return [Object.freeze({
      credentialId: credential.credentialId,
      ignoredDocumentKeys: Object.freeze([]),
      principalRef: requirePrincipalRef(
        "Remembered credential principal reference",
        credential.principalRef
      ),
      publicKeyFingerprint: credential.publicKeyFingerprint
    })];
  }));
}
