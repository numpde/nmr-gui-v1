export type CredentialRequestScope = Readonly<{
  apiOrigin: string;
  credentialRevision: number;
  principalRef: string;
}>;

export function credentialRequestScope(
  apiOrigin: string,
  credentialRevision: number,
  principalRef: string | undefined
): CredentialRequestScope | undefined {
  return principalRef === undefined
    ? undefined
    : { apiOrigin, credentialRevision, principalRef };
}

export function sameCredentialRequestScope(
  left: CredentialRequestScope,
  right: CredentialRequestScope
): boolean {
  return left.apiOrigin === right.apiOrigin &&
    left.credentialRevision === right.credentialRevision &&
    left.principalRef === right.principalRef;
}
