import {
  requireBoundedPublicStringExclusionContract
} from "./public-contract-source";

const JOB_DESCRIPTION_CONTRACT =
  requireBoundedPublicStringExclusionContract("JobDescription");

declare const jobDescriptionBrand: unique symbol;
export type JobDescription = string & {
  readonly [jobDescriptionBrand]: true;
};

export const JOB_DESCRIPTION_MAX_LENGTH =
  JOB_DESCRIPTION_CONTRACT.maxLength;
export const JOB_DESCRIPTION_REQUIREMENTS =
  `Use 1–${JOB_DESCRIPTION_MAX_LENGTH} Unicode characters; null and invalid Unicode characters are not allowed.`;

export function isJobDescription(value: unknown): value is JobDescription {
  return JOB_DESCRIPTION_CONTRACT.matches(value);
}

export function requireJobDescription(
  description: string,
  value: unknown
): JobDescription {
  if (!isJobDescription(value)) {
    throw new Error(`${description} is invalid. ${JOB_DESCRIPTION_REQUIREMENTS}`);
  }
  return value;
}
