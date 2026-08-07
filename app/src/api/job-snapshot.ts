import {
  isAnalysisKindRef,
  type AnalysisKindRef
} from "./analysis-kind-ref";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { JOB_SNAPSHOT_KEYS } from "./contract";
import { isJobRef, type JobRef } from "./job-ref";
import {
  isJobDescription,
  type JobDescription
} from "./job-description";
import { isPublicDateTimeString } from "./public-date-time";
import { isOperationRef, type OperationRef } from "./operation-ref";
import { isPrincipalRef, type PrincipalRef } from "./principal-ref";
import { isProjectRef, type ProjectRef } from "./project-ref";
import {
  isSha256Fingerprint,
  type Sha256Fingerprint
} from "./sha256-fingerprint";
import {
  CANCELLED_JOB_STATE,
  classifyJobStateObservation,
  isJobState,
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
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_SNAPSHOT_KEYS) ||
    !isJobState(value.state) ||
    !isPrincipalRef(value.submitter_ref) ||
    !isAnalysisKindRef(value.analysis_kind_ref) ||
    !isJobDescription(value.description) ||
    !isJobRef(value.job_ref) ||
    !isOperationRef(value.operation_ref) ||
    !isProjectRef(value.project_ref) ||
    !isSha256Fingerprint(value.request_fingerprint) ||
    !isSha256Fingerprint(value.specification_fingerprint) ||
    !isPublicDateTimeString(value.created_at)
  ) {
    return undefined;
  }
  return Object.freeze({
    submitterRef: value.submitter_ref,
    analysisKindRef: value.analysis_kind_ref,
    createdAt: value.created_at,
    description: value.description,
    jobRef: value.job_ref,
    operationRef: value.operation_ref,
    projectRef: value.project_ref,
    requestFingerprint: value.request_fingerprint,
    specificationFingerprint: value.specification_fingerprint,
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
