import { userSigningContract } from "../generated/nmr-api/user-signing-contract";

const USER_PRINCIPAL_PREFIX = "principal:user:";
const USER_CREDENTIAL_PREFIX = "credential:user:";
const INITIAL_CREDENTIAL_SUFFIX = ":initial";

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

const credentialRef = stringContract<CredentialRef>(userSigningContract.credentialRef);
const principalRef = stringContract<string>(userSigningContract.principalRef);

export const USER_SIGNING_IMPORT_CONTRACT: UserSigningImportContract =
  Object.freeze({
    algorithm: userSigningContract.algorithm,
    credentialRef,
    consumedDocumentKeys: Object.freeze([
      ...userSigningContract.consumedDocumentKeys
    ]),
    matchesIdentity: (
      candidate: UserSigningIdentityCandidate
    ): candidate is UserSigningIdentity =>
      credentialRef.matches(candidate.credentialRef) &&
      principalRef.matches(candidate.principalRef) &&
      candidate.principalRef === principalRefForCredentialRef(
        candidate.credentialRef
      ),
    principalRef,
    schemaId: userSigningContract.schemaId,
    validateDocument: userSigningContract.validateDocument
  });

export function matchesUserSigningIdentity(
  candidate: UserSigningIdentityCandidate
): candidate is UserSigningIdentity {
  return USER_SIGNING_IMPORT_CONTRACT.matchesIdentity(candidate);
}

export function principalRefForCredentialRef(
  credentialRef: CredentialRef
): string {
  return USER_PRINCIPAL_PREFIX + credentialRef.slice(
    USER_CREDENTIAL_PREFIX.length,
    -INITIAL_CREDENTIAL_SUFFIX.length
  );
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
