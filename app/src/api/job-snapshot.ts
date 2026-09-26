import type { AnalysisKindRef } from "./analysis-kind-ref";
import type { JobRef } from "./job-ref";
import type { JobDescription } from "./job-description";
import type { OperationRef } from "./operation-ref";
import type { PrincipalRef } from "./principal-ref";
import type { ProjectRef } from "./project-ref";
import type { Sha256Fingerprint } from "./sha256-fingerprint";
import { validateJobSnapshotV1 } from "../generated/nmr-api/validator-validateJobSnapshotV1.js";
import {
  CANCELLED_JOB_STATE,
  classifyJobStateObservation,
  jobStateIsCancelled,
  type JobState
} from "./job-state";

export type JobSnapshot = Readonly<{
  submitterRef: PrincipalRef;
  analysisKindRef: AnalysisKindRef;
  createdAt: string;
  description: JobDescription;
  jobRef: JobRef;
  operationRef: OperationRef;
  projectRef: ProjectRef;
  requestFingerprint: Sha256Fingerprint;
  specificationFingerprint: Sha256Fingerprint;
  state: JobState;
}>;

export function parseJobSnapshot(value: unknown): JobSnapshot | undefined {
  if (!validateJobSnapshotV1(value)) return undefined;
  return Object.freeze({
    submitterRef: value.submitter_ref as PrincipalRef,
    analysisKindRef: value.analysis_kind_ref as AnalysisKindRef,
    createdAt: value.created_at,
    description: value.description as JobDescription,
    jobRef: value.job_ref as JobRef,
    operationRef: value.operation_ref as OperationRef,
    projectRef: value.project_ref as ProjectRef,
    requestFingerprint: value.request_fingerprint as Sha256Fingerprint,
    specificationFingerprint: value.specification_fingerprint as Sha256Fingerprint,
    state: value.state
  });
}

/** Project a Job into its terminal state without weakening snapshot immutability. */
export function cancelledJobSnapshot(job: JobSnapshot): JobSnapshot {
  return jobStateIsCancelled(job.state)
    ? job
    : Object.freeze({ ...job, state: CANCELLED_JOB_STATE });
}

export function sameJobSnapshotIdentity(
  left: JobSnapshot,
  right: JobSnapshot
): boolean {
  return left.submitterRef === right.submitterRef &&
    left.analysisKindRef === right.analysisKindRef &&
    left.createdAt === right.createdAt &&
    left.jobRef === right.jobRef &&
    left.operationRef === right.operationRef &&
    left.projectRef === right.projectRef &&
    left.requestFingerprint === right.requestFingerprint &&
    left.specificationFingerprint === right.specificationFingerprint;
}

type JobSnapshotObservation = "current" | "identity-conflict" | "stale";

function classifyJobSnapshotObservation(
  known: JobSnapshot,
  observed: JobSnapshot
): JobSnapshotObservation {
  if (!sameJobSnapshotIdentity(known, observed)) return "identity-conflict";
  return classifyJobStateObservation(known.state, observed.state);
}

/** Admit a mutation receipt only when it proves a current Job snapshot. */
export function admitCurrentJobSnapshot(
  known: JobSnapshot,
  observed: JobSnapshot
): JobSnapshot | undefined {
  return classifyJobSnapshotObservation(known, observed) === "current"
    ? observed
    : undefined;
}

/** Reconcile collection observations while preserving known terminal state. */
export function reconcileJobSnapshot(
  known: JobSnapshot,
  observed: JobSnapshot
): JobSnapshot | undefined {
  const relation = classifyJobSnapshotObservation(known, observed);
  if (relation === "identity-conflict") return undefined;
  return relation === "stale" ? cancelledJobSnapshot(observed) : observed;
}
