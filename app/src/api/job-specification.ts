import { schema as jobSpecificationSchema } from "../generated/nmr-api/schema-JobSpecificationV1";
import { validateJobSpecificationV1 } from "../generated/nmr-api/validator-validateJobSpecificationV1.js";
import {
  sha256Fingerprint,
  type Sha256Fingerprint
} from "./sha256-fingerprint";
import { utf8ByteLength } from "../protocol/unicode";

const JOB_SPECIFICATION_MAX_UNICODE_SCALARS = jobSpecificationSchema.maxLength;
const JOB_SPECIFICATION_MAX_UTF8_BYTES = jobSpecificationSchema.maxUtf8Bytes;
const INVALID_JOB_SPECIFICATION_UNICODE = new RegExp(
  jobSpecificationSchema.excludedPattern,
  "u"
);
export const JOB_SPECIFICATION_SCHEMA_ID = jobSpecificationSchema.schemaId;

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
  if (INVALID_JOB_SPECIFICATION_UNICODE.test(value)) {
    return "invalid-unicode";
  }
  if (utf8ByteLength(value) > JOB_SPECIFICATION_MAX_UTF8_BYTES) {
    return "too-many-bytes";
  }
  if (!validateJobSpecificationV1(value)) return "invalid-text";
  return null;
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
