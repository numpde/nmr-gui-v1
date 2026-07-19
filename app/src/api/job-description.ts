import {
  requirePublicStringExclusionContract
} from "./public-contract-source";

const JOB_DESCRIPTION_CONTRACT =
  requirePublicStringExclusionContract("JobDescription");

declare const jobDescriptionBrand: unique symbol;
export type JobDescription = string & {
  readonly [jobDescriptionBrand]: true;
};

export const JOB_DESCRIPTION_INPUT_MAX_LENGTH = 65_536;
export const JOB_DESCRIPTION_REQUIREMENTS =
  "Enter at least one Unicode character; null and invalid Unicode characters are not allowed.";

export type JobDescriptionErrorKind = "invalid-text" | "too-long";

export class JobDescriptionError extends Error {
  readonly kind: JobDescriptionErrorKind;

  constructor(description: string, kind: JobDescriptionErrorKind) {
    super(jobDescriptionErrorMessage(description, kind));
    this.name = "JobDescriptionError";
    this.kind = kind;
  }
}

export function jobDescriptionErrorMessage(
  description: string,
  kind: JobDescriptionErrorKind
): string {
  return kind === "too-long"
    ? `${description} exceeds the GUI safety limit of ${JOB_DESCRIPTION_INPUT_MAX_LENGTH.toLocaleString("en-US")} Unicode characters.`
    : `${description} is invalid. ${JOB_DESCRIPTION_REQUIREMENTS}`;
}

export function isJobDescription(value: unknown): value is JobDescription {
  return jobDescriptionErrorKind(value) === null;
}

export function jobDescriptionErrorKind(
  value: unknown
): JobDescriptionErrorKind | null {
  if (typeof value !== "string") return "invalid-text";
  const length = [...value].length;
  if (length > JOB_DESCRIPTION_INPUT_MAX_LENGTH) return "too-long";
  return length === 0 || JOB_DESCRIPTION_CONTRACT.excludes(value)
    ? "invalid-text"
    : null;
}

export function requireJobDescription(
  description: string,
  value: unknown
): JobDescription {
  const errorKind = jobDescriptionErrorKind(value);
  if (errorKind !== null) throw new JobDescriptionError(description, errorKind);
  return value as JobDescription;
}
