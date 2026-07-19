import {
  requirePublicStringExclusionContract
} from "./public-contract-source";

const JOB_DESCRIPTION_CONTRACT =
  requirePublicStringExclusionContract("JobDescription");
const JOB_DESCRIPTION_EXCLUDED_RE = new RegExp(
  JOB_DESCRIPTION_CONTRACT.excludedPattern,
  "u"
);

declare const jobDescriptionBrand: unique symbol;
export type JobDescription = string & {
  readonly [jobDescriptionBrand]: true;
};

export const JOB_DESCRIPTION_MAX_LENGTH = 65_536;
export const JOB_DESCRIPTION_REQUIREMENTS =
  "Enter at least one Unicode character; null and invalid Unicode characters are not allowed.";

export function isJobDescription(value: unknown): value is JobDescription {
  if (typeof value !== "string") return false;
  const length = [...value].length;
  return length > 0 &&
    length <= JOB_DESCRIPTION_MAX_LENGTH &&
    !JOB_DESCRIPTION_EXCLUDED_RE.test(value);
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
