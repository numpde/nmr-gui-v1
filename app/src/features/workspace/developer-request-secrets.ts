/**
 * Centralized construction of diagnostic secret arrays used for request redaction.
 *
 * These utilities are intentionally pure and side‑effect free.  They return
 * *detached* and *frozen* arrays to guarantee immutability throughout the
 * request‑creation lifecycle.
 */

import type { PreparedJobCreateAttempt } from "./job-create-workflow";
import { encodeQueryComponent } from "../../protocol/query-component";

/**
 * Determines whether a string value qualifies as a “high‑signal” identifier
 * that should be retained for diagnostic redaction.  The same predicate was
 * historically defined in `developer-request-evidence.ts`; it has been
 * extracted here to keep the request‑preparation modules free of diagnostic
 * logic.
 */
export function isHighSignalIdentifierSecret(value: string): boolean {
  // A value is considered high‑signal if it is long enough or if it resembles
  // a qualified identifier of the form `<type>:<id>`.
  return value.length >= 8 || /^[A-Za-z][A-Za-z0-9_-]*:.+$/.test(value);
}

/**
 * Build the redaction secret array for a Job‑create request.  The array
 * always starts with the supplied signing secrets, followed by the
 * high‑signal identifiers from the request attempt.
 */
export function jobCreateRenderSecrets(
  credentialId: string,
  attempt: PreparedJobCreateAttempt
): readonly string[] {
  const highSignal = [
    attempt.draft.identity.jobRef,
    attempt.draft.identity.operationRef,
    attempt.projectRef,
    attempt.draft.analysisKindRef
  ].filter(isHighSignalIdentifierSecret);
  return Object.freeze([
    credentialId,
    attempt.body,
    ...highSignal
  ]);
}

/**
 * Build the redaction secret array for a generic Job‑list request.
 */
export function jobListRenderSecrets(projectRef: string): readonly string[] {
  if (!isHighSignalIdentifierSecret(projectRef)) {
    return Object.freeze([]);
  }
  return Object.freeze([projectRef, encodeQueryComponent(projectRef)]);
}

/**
 * Build the redaction secret array for pagination cursors.
 */
export function paginationRenderSecrets(
  secrets: readonly string[],
  cursor: string | undefined
): readonly string[] {
  const result = cursor === undefined ? [...secrets] : [...secrets, cursor];
  return Object.freeze(result);
}

/**
 * Build the redaction secret array for a bodyless request.  The credential
 * identifier is placed first, followed by any supplied scope secrets.
 */
export function bodylessRequestRenderSecrets(
  credentialId: string,
  secrets: readonly string[]
): readonly string[] {
  return Object.freeze([credentialId, ...secrets]);
}

/**
 * Build the redaction secret array for a JSON request.  The credential
 * identifier is placed first, followed by any supplied scope secrets and the
 * exact request body.
 */
export function jsonRequestRenderSecrets(
  credentialId: string,
  secrets: readonly string[],
  body: string
): readonly string[] {
  return Object.freeze([credentialId, ...secrets, body]);
}
