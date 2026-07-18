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

export type JobSnapshot = Readonly<{
  actorRef: PrincipalRef;
  analysisKindRef: AnalysisKindRef;
  createdAt: string;
  description: JobDescription;
  jobRef: JobRef;
  operationRef: OperationRef;
  projectRef: ProjectRef;
  requestFingerprint: Sha256Fingerprint;
  specificationFingerprint: Sha256Fingerprint;
  state: "submitted" | "cancelled";
}>;

export function parseJobSnapshot(value: unknown): JobSnapshot | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_SNAPSHOT_KEYS) ||
    (value.state !== "submitted" && value.state !== "cancelled") ||
    !isPrincipalRef(value.actor_ref) ||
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
    actorRef: value.actor_ref,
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
  return job.state === "cancelled"
    ? job
    : Object.freeze({ ...job, state: "cancelled" });
}

export function sameJobSnapshotIdentity(
  left: JobSnapshot,
  right: JobSnapshot
): boolean {
  return left.actorRef === right.actorRef &&
    left.analysisKindRef === right.analysisKindRef &&
    left.createdAt === right.createdAt &&
    left.jobRef === right.jobRef &&
    left.operationRef === right.operationRef &&
    left.projectRef === right.projectRef &&
    left.requestFingerprint === right.requestFingerprint &&
    left.specificationFingerprint === right.specificationFingerprint;
}

/** Reconcile a fresh observation without permitting identity or lifecycle drift. */
export function reconcileJobSnapshot(
  known: JobSnapshot,
  observed: JobSnapshot
): JobSnapshot | undefined {
  if (!sameJobSnapshotIdentity(known, observed)) return undefined;
  return known.state === "cancelled" || observed.state === "cancelled"
    ? cancelledJobSnapshot(observed)
    : observed;
}
