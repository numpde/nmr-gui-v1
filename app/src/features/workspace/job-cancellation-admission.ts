import type { JobRef } from "../../api/job-ref";
import {
  beginJobCancellationConfirmation,
  jobCancellationAttempt,
  jobCancellationCanBeginConfirmation,
  jobCancellationProjectScope,
  prepareJobCancellation,
  type JobCancellationObservation,
  type JobCancellationPreparing,
  type JobCancellationState
} from "./job-cancellation-workflow";
import type { SelectedJobState } from "./selected-job-state";
import { isCurrentJobList, type JobListState } from "./job-list-state";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

export type JobCancellationTarget = Readonly<{
  kind: "job-cancellation";
  scope: ProjectRequestScope;
  jobRef: JobRef;
}>;

export type JobCancellationAuthority = Readonly<{
  scope: ProjectRequestScope | undefined;
  selectedJob: SelectedJobState;
  cancellation: JobCancellationState;
  credentialReady: boolean;
  credentialImportOpen: boolean;
}>;

export function currentJobCancellationObservation(
  jobList: JobListState,
  currentScope: ProjectRequestScope | undefined,
  cancellation: JobCancellationState
): JobCancellationObservation | undefined {
  const attempt = jobCancellationAttempt(cancellation);
  if (!isCurrentJobList(jobList, currentScope) || attempt === undefined) {
    return undefined;
  }
  const observed = jobList.response.jobs.find(
    (job) => job.jobRef === attempt.jobRef
  );
  return observed === undefined
    ? undefined
    : Object.freeze({
        apiOrigin: jobList.apiOrigin,
        projectRef: jobList.projectRef,
        jobRef: observed.jobRef,
        state: observed.state
      });
}

function submittedJobTarget(
  authority: JobCancellationAuthority
): JobCancellationTarget | undefined {
  if (
    authority.scope === undefined ||
    !authority.credentialReady ||
    authority.credentialImportOpen ||
    authority.selectedJob === undefined ||
    authority.selectedJob.observation !== "current" ||
    !sameProjectRequestScope(
      authority.selectedJob.target.scope,
      authority.scope
    )
  ) {
    return undefined;
  }
  const job = authority.selectedJob.snapshot;
  return job?.state === "submitted"
    ? Object.freeze({
        kind: "job-cancellation",
        scope: authority.scope,
        jobRef: job.jobRef
      })
    : undefined;
}

export function jobCancellationTarget(
  authority: JobCancellationAuthority
): JobCancellationTarget | undefined {
  const target = submittedJobTarget(authority);
  return target !== undefined &&
    jobCancellationCanBeginConfirmation(authority.cancellation)
    ? target
    : undefined;
}

export function admitJobCancellationTarget(
  authority: JobCancellationAuthority,
  candidate: JobCancellationTarget
): JobCancellationTarget | undefined {
  const current = jobCancellationTarget(authority);
  return current !== undefined &&
    candidate.kind === current.kind &&
    candidate.jobRef === current.jobRef &&
    sameProjectRequestScope(candidate.scope, current.scope)
    ? current
    : undefined;
}

export function beginAdmittedJobCancellation(
  authority: JobCancellationAuthority,
  candidate: JobCancellationTarget
): JobCancellationState | undefined {
  const target = admitJobCancellationTarget(authority, candidate);
  return target === undefined
    ? undefined
    : beginJobCancellationConfirmation(authority.cancellation, {
        scope: target.scope,
        jobRef: target.jobRef
      });
}

export function prepareCurrentJobCancellation(
  authority: JobCancellationAuthority
): JobCancellationPreparing | undefined {
  const target = submittedJobTarget(authority);
  const confirmation = authority.cancellation;
  return target !== undefined &&
    confirmation.status === "confirming" &&
    confirmation.intent.jobRef === target.jobRef &&
    sameProjectRequestScope(confirmation.intent.scope, target.scope)
    ? prepareJobCancellation(confirmation)
    : undefined;
}

export function admitPreparedJobCancellation(
  authority: JobCancellationAuthority,
  candidate: JobCancellationPreparing
): JobCancellationPreparing | undefined {
  if (
    authority.cancellation !== candidate ||
    authority.scope === undefined ||
    !authority.credentialReady ||
    authority.credentialImportOpen ||
    !sameProjectRequestScope(
      authority.scope,
      jobCancellationProjectScope(candidate)
    )
  ) return undefined;
  if (candidate.resume === "unconfirmed") return candidate;
  const target = submittedJobTarget(authority);
  return target !== undefined &&
      target.jobRef === candidate.jobRef &&
      sameProjectRequestScope(
        target.scope,
        jobCancellationProjectScope(candidate)
      )
    ? candidate
    : undefined;
}
