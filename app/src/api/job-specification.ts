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

export const JOB_SPECIFICATION_MAX_UNICODE_SCALARS = CONTRACT.maxLength;
export const JOB_SPECIFICATION_MAX_UTF8_BYTES = maxUtf8Bytes as number;
export const JOB_SPECIFICATION_SCHEMA_ID =
  requirePublicComponentSchemaId(SCHEMA_NAME);
export const JOB_SPECIFICATION_REQUIREMENTS =
  `Enter at least one Unicode character and no more than ` +
  `${JOB_SPECIFICATION_MAX_UTF8_BYTES.toLocaleString("en-US")} UTF-8 bytes; ` +
  "invalid Unicode characters are not allowed.";

declare const jobSpecificationBrand: unique symbol;
export type JobSpecification = string & {
  readonly [jobSpecificationBrand]: true;
};

export type JobSpecificationErrorKind =
  | "invalid-text"
  | "too-many-scalars"
  | "too-many-bytes";

export class JobSpecificationError extends Error {
  readonly kind: JobSpecificationErrorKind;

  constructor(description: string, kind: JobSpecificationErrorKind) {
    super(jobSpecificationErrorMessage(description, kind));
    this.name = "JobSpecificationError";
    this.kind = kind;
  }
}

export function jobSpecificationErrorMessage(
  description: string,
  kind: JobSpecificationErrorKind
): string {
  if (kind === "too-many-scalars") {
    return `${description} exceeds ${JOB_SPECIFICATION_MAX_UNICODE_SCALARS.toLocaleString("en-US")} Unicode characters.`;
  }
  if (kind === "too-many-bytes") {
    return `${description} exceeds ${JOB_SPECIFICATION_MAX_UTF8_BYTES.toLocaleString("en-US")} UTF-8 bytes.`;
  }
  return `${description} is invalid. ${JOB_SPECIFICATION_REQUIREMENTS}`;
}

export function jobSpecificationErrorKind(
  value: unknown
): JobSpecificationErrorKind | null {
  if (typeof value !== "string") return "invalid-text";
  if ([...value].length > JOB_SPECIFICATION_MAX_UNICODE_SCALARS) {
    return "too-many-scalars";
  }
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

export function requireJobSpecification(
  description: string,
  value: unknown
): JobSpecification {
  const kind = jobSpecificationErrorKind(value);
  if (kind !== null) throw new JobSpecificationError(description, kind);
  return value as JobSpecification;
}

/** Fingerprint the exact UTF-8 provider input owned by JobSpecificationV1. */
export function jobSpecificationFingerprint(
  specification: JobSpecification
): Promise<Sha256Fingerprint> {
  return sha256Fingerprint(specification);
}
