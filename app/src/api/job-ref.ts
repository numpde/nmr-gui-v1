import { secureRandomBytes } from "../browser/secure-random";
import { validateJobRef } from "../generated/nmr-api/validator-validateJobRef.js";

const JOB_REF_RANDOM_BYTES = 16;
const JOB_REF_PREFIX = "job:";
declare const JOB_REF_TYPE: unique symbol;

export type JobRef = string & { readonly [JOB_REF_TYPE]: true };

export function isJobRef(value: unknown): value is JobRef {
  return validateJobRef(value);
}

export function requireJobRef(name: string, value: unknown): JobRef {
  if (!isJobRef(value)) {
    throw new Error(`${name} must match the API JobRef contract.`);
  }
  return value;
}

/** Create an opaque browser-local Job identity that remains publicly navigable. */
export function createJobRef(): JobRef {
  const randomBytes = secureRandomBytes(JOB_REF_RANDOM_BYTES);
  const randomId = Array.from(randomBytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return requireJobRef("Generated Job reference", `${JOB_REF_PREFIX}${randomId}`);
}
