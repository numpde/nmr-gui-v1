import {
  getPublicComponentSchema,
  requireBoundedPublicStringExclusionContract
} from "./public-contract-source";

const JOB_DESCRIPTION_CONTRACT =
  requireBoundedPublicStringExclusionContract("JobDescription");
if (
  getPublicComponentSchema("JobDescription")?.["x-nmr-runtime-validator"] !==
    "require_job_description"
) {
  throw new Error(
    "API contract JobDescription must identify its reviewed runtime validator."
  );
}

declare const jobDescriptionBrand: unique symbol;
export type JobDescription = string & {
  readonly [jobDescriptionBrand]: true;
};

export const JOB_DESCRIPTION_MAX_LENGTH =
  JOB_DESCRIPTION_CONTRACT.maxLength;

export function isJobDescription(value: unknown): value is JobDescription {
  return JOB_DESCRIPTION_CONTRACT.matches(value);
}

export function requireJobDescription(
  description: string,
  value: unknown
): JobDescription {
  if (!isJobDescription(value)) {
    throw new Error(`${description} must match the API JobDescription contract.`);
  }
  return value;
}
