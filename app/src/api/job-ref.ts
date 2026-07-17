import { requireBoundedPublicStringSchemaContract } from "./public-contract-source";

const JOB_REF_RANDOM_BYTES = 16;
const JOB_REF_PREFIX = "job:";
declare const JOB_REF_TYPE: unique symbol;

const JOB_REF_CONTRACT = requireBoundedPublicStringSchemaContract("JobRef");
export const JOB_REF_MAX_LENGTH = JOB_REF_CONTRACT.maxLength;
export const JOB_REF_MIN_LENGTH = JOB_REF_CONTRACT.minLength;
export const JOB_REF_PATTERN = JOB_REF_CONTRACT.pattern;

const JOB_REF_RE = new RegExp(JOB_REF_PATTERN);

export type JobRef = string & { readonly [JOB_REF_TYPE]: true };

export function isJobRef(value: unknown): value is JobRef {
  return (
    typeof value === "string" &&
    value.length >= JOB_REF_MIN_LENGTH &&
    value.length <= JOB_REF_MAX_LENGTH &&
    JOB_REF_RE.test(value)
  );
}

export function requireJobRef(name: string, value: unknown): JobRef {
  if (!isJobRef(value)) {
    throw new Error(`${name} must match the API JobRef contract.`);
  }
  return value;
}

/** Create an opaque browser-local Job identity that remains publicly navigable. */
export function createJobRef(): JobRef {
  const crypto = globalThis.crypto;
  if (crypto === undefined) {
    throw new Error("Web Crypto random source is not available in this browser.");
  }
  const randomBytes = new Uint8Array(JOB_REF_RANDOM_BYTES);
  crypto.getRandomValues(randomBytes);
  const randomId = Array.from(randomBytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return requireJobRef("Generated Job reference", `${JOB_REF_PREFIX}${randomId}`);
}
