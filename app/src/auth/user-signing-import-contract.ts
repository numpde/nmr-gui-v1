import { userSigningContract } from "../generated/nmr-api/user-signing-contract";

import { userSigningContract as legacyUserSigningContract } from "../generated/nmr-api/user-signing-v1-contract";

type UserSigningImportContract = Readonly<{
  algorithm: string;
  credentialRef: StringContract<CredentialRef>;
  consumedDocumentKeys: readonly string[];
  matchesIdentity: (
    candidate: UserSigningIdentityCandidate
  ) => candidate is UserSigningIdentity;
  principalRef: StringContract<string>;
  schemaId: string;
  validateDocument: (value: unknown) => value is Record<string, unknown>;
}>;

type StringContract<Value extends string> = Readonly<{
  maxLength: number;
  pattern: string;
  matches: (value: unknown) => value is Value;
}>;

declare const CREDENTIAL_REF_TYPE: unique symbol;

export type CredentialRef = string & {
  readonly [CREDENTIAL_REF_TYPE]: true;
};

export type UserSigningIdentityCandidate = Readonly<{
  credentialRef: unknown;
  principalRef: unknown;
}>;

export type UserSigningIdentity = Readonly<{
  credentialRef: CredentialRef;
  principalRef: string;
}>;

export const USER_SIGNING_IMPORT_CONTRACT = importContract(userSigningContract);
export const LEGACY_USER_SIGNING_IMPORT_CONTRACT = importContract(legacyUserSigningContract);

export function userSigningImportContract(schemaId: unknown): UserSigningImportContract | undefined {
  return [USER_SIGNING_IMPORT_CONTRACT, LEGACY_USER_SIGNING_IMPORT_CONTRACT]
    .find(contract => contract.schemaId === schemaId);
}

export function isLegacySigningCredentialRef(value: unknown): value is CredentialRef {
  return LEGACY_USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(value);
}

export function matchesSigningCredentialRef(value: unknown): value is CredentialRef {
  return USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(value) || isLegacySigningCredentialRef(value);
}

function importContract(facts: typeof userSigningContract | typeof legacyUserSigningContract): UserSigningImportContract {
  const credentialRef = stringContract<CredentialRef>(facts.credentialRef);
  const principalRef = stringContract<string>(facts.principalRef);
  return Object.freeze({
    ...facts,
    credentialRef,
    principalRef,
    matchesIdentity: (candidate: UserSigningIdentityCandidate): candidate is UserSigningIdentity =>
      credentialRef.matches(candidate.credentialRef) &&
      principalRef.matches(candidate.principalRef) &&
      (facts.schemaId !== legacyUserSigningContract.schemaId ||
        candidate.credentialRef === `credential:user:${candidate.principalRef.slice("principal:user:".length)}:initial`)
  });
}

export function matchesUserSigningIdentity(
  candidate: UserSigningIdentityCandidate
): candidate is UserSigningIdentity {
  return USER_SIGNING_IMPORT_CONTRACT.matchesIdentity(candidate) ||
    LEGACY_USER_SIGNING_IMPORT_CONTRACT.matchesIdentity(candidate);
}

function stringContract<Value extends string>(
  facts: Readonly<{ maxLength: number; pattern: string }>
): StringContract<Value> {
  const regexp = new RegExp(facts.pattern, "u");
  return Object.freeze({
    ...facts,
    matches: (candidate: unknown): candidate is Value =>
      typeof candidate === "string" &&
      [...candidate].length <= facts.maxLength &&
      regexp.test(candidate)
  });
}
