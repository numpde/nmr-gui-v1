import {
  PUBLIC_CONTRACT_SOURCE,
  requireBoundedPublicStringExclusionContract,
  requirePublicComponentSchemaId
} from "./public-contract-source";
import {
  sha256Fingerprint,
  type Sha256Fingerprint
} from "./sha256-fingerprint";
import { utf8ByteLength } from "../protocol/unicode";

const SCHEMA_NAME = "JobSpecificationV1";
const CONTRACT = requireBoundedPublicStringExclusionContract(SCHEMA_NAME);
const maxUtf8Bytes = PUBLIC_CONTRACT_SOURCE.getSchema(SCHEMA_NAME)?.[
  "x-nmr-max-utf8-bytes"
];

if (
  CONTRACT.minLength !== 1 ||
  !Number.isSafeInteger(maxUtf8Bytes) ||
  (maxUtf8Bytes as number) <= 0
) {
  throw new Error(
    "API contract JobSpecificationV1 must be nonempty and publish a positive UTF-8 byte limit."
  );
}

const JOB_SPECIFICATION_MAX_UNICODE_SCALARS = CONTRACT.maxLength;
const JOB_SPECIFICATION_MAX_UTF8_BYTES = maxUtf8Bytes as number;
export const JOB_SPECIFICATION_SCHEMA_ID =
  requirePublicComponentSchemaId(SCHEMA_NAME);

declare const jobSpecificationBrand: unique symbol;
export type JobSpecification = string & {
  readonly [jobSpecificationBrand]: true;
};

export type JobSpecificationErrorKind =
  | "empty"
  | "invalid-unicode"
  | "invalid-text"
  | "too-many-scalars"
  | "too-many-bytes";

export function jobSpecificationErrorMessage(
  kind: JobSpecificationErrorKind
): string {
  if (kind === "empty") return "Enter analysis input.";
  if (kind === "invalid-unicode") {
    return "Analysis input contains an invalid Unicode character. Remove it and try again.";
  }
  if (kind === "too-many-scalars") {
    return `Analysis input is too long. Shorten it to ${JOB_SPECIFICATION_MAX_UNICODE_SCALARS.toLocaleString("en-US")} characters or fewer.`;
  }
  if (kind === "too-many-bytes") {
    return `Analysis input is too large. Reduce it to ${JOB_SPECIFICATION_MAX_UTF8_BYTES.toLocaleString("en-US")} UTF-8 bytes or fewer.`;
  }
  return "Analysis input must be text.";
}

export function jobSpecificationErrorKind(
  value: unknown
): JobSpecificationErrorKind | null {
  if (typeof value !== "string") return "invalid-text";
  if (value.length === 0) return "empty";
  if ([...value].length > JOB_SPECIFICATION_MAX_UNICODE_SCALARS) {
    return "too-many-scalars";
  }
  if (CONTRACT.excludes(value)) return "invalid-unicode";
  if (!CONTRACT.matches(value)) return "invalid-text";
  return utf8ByteLength(value) > JOB_SPECIFICATION_MAX_UTF8_BYTES
    ? "too-many-bytes"
    : null;
}

export function isJobSpecification(
  value: unknown
): value is JobSpecification {
  return jobSpecificationErrorKind(value) === null;
}

/** Fingerprint the exact UTF-8 provider input owned by JobSpecificationV1. */
export function jobSpecificationFingerprint(
  specification: JobSpecification
): Promise<Sha256Fingerprint> {
  return sha256Fingerprint(specification);
}
