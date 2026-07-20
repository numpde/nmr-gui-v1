import {
  jobDescriptionErrorMessage,
  JOB_DESCRIPTION_REQUIREMENTS,
  type JobDescriptionErrorKind
} from "./job-description";
import {
  jobSpecificationErrorMessage,
  type JobSpecificationErrorKind
} from "./job-specification";

type FixedRequestInputIssueCode =
  | "job-description-update-body-too-large"
  | "job-description-update-invalid"
  | "job-create-analysis-kind-invalid"
  | "job-create-analysis-kind-missing"
  | "job-create-body-too-large"
  | "job-create-identity-missing"
  | "job-create-job-ref-invalid"
  | "job-create-operation-ref-invalid"
  | "job-create-project-ref-invalid"
  | "job-list-project-ref-missing";

export type RequestInputIssue =
  | Readonly<{ code: FixedRequestInputIssueCode }>
  | Readonly<{
      code: "job-create-description-invalid";
      reason: JobDescriptionErrorKind;
    }>
  | Readonly<{
      code: "job-create-specification-invalid";
      reason: JobSpecificationErrorKind;
    }>;

const FIXED_MESSAGES = {
  "job-description-update-body-too-large":
    "Job-description update body exceeds the API contract body budget.",
  "job-description-update-invalid":
    `Job description is invalid. ${JOB_DESCRIPTION_REQUIREMENTS}`,
  "job-create-analysis-kind-invalid":
    "Job-create analysis_kind_ref must match the API AnalysisKindRef contract.",
  "job-create-analysis-kind-missing":
    "Job-create analysis kind is not selected.",
  "job-create-body-too-large":
    "Job-create body exceeds the API contract body budget.",
  "job-create-identity-missing": "Job-create identity is not ready.",
  "job-create-job-ref-invalid":
    "Job-create job_ref must match the API JobRef contract.",
  "job-create-operation-ref-invalid":
    "Job-create operation_ref must be public non-empty text.",
  "job-create-project-ref-invalid":
    "Job-create project_ref must be public non-empty text.",
  "job-list-project-ref-missing":
    "Project reference is required for the job-list query."
} as const satisfies Record<FixedRequestInputIssueCode, string>;

/** A finite, non-sensitive request-input failure that may be shown to the user. */
export class RequestInputError extends Error {
  readonly issue: RequestInputIssue;

  constructor(issue: RequestInputIssue) {
    super(requestInputMessage(issue));
    this.name = "RequestInputError";
    this.issue = issue;
  }
}

function requestInputMessage(issue: RequestInputIssue): string {
  if (issue.code === "job-create-description-invalid") {
    return jobDescriptionErrorMessage("Job description", issue.reason);
  }
  if (issue.code === "job-create-specification-invalid") {
    return jobSpecificationErrorMessage("Analysis input", issue.reason);
  }
  return FIXED_MESSAGES[issue.code];
}
