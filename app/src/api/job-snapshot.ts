import {
  isPublicNonEmptyText
} from "./api-scalars";
import {
  isAnalysisKindRef,
  type AnalysisKindRef
} from "./analysis-kind-ref";
import { hasExactKeys, isRecord } from "../protocol/object-shape";
import { JOB_SNAPSHOT_KEYS } from "./contract";
import { isJobRef, type JobRef } from "./job-ref";
import { isPublicDateTimeString } from "./public-date-time";
import {
  isSha256Fingerprint,
  type Sha256Fingerprint
} from "./sha256-fingerprint";

export type JobSnapshot = {
  actorRef: string;
  analysisKindRef: AnalysisKindRef;
  createdAt: string;
  jobRef: JobRef;
  operationRef: string;
  projectRef: string;
  requestFingerprint: Sha256Fingerprint;
  specificationFingerprint: Sha256Fingerprint;
  state: "submitted" | "cancelled";
};

export function parseJobSnapshot(value: unknown): JobSnapshot | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_SNAPSHOT_KEYS) ||
    (value.state !== "submitted" && value.state !== "cancelled") ||
    !isPublicNonEmptyText(value.actor_ref) ||
    !isAnalysisKindRef(value.analysis_kind_ref) ||
    !isJobRef(value.job_ref) ||
    !isPublicNonEmptyText(value.operation_ref) ||
    !isPublicNonEmptyText(value.project_ref) ||
    !isSha256Fingerprint(value.request_fingerprint) ||
    !isSha256Fingerprint(value.specification_fingerprint) ||
    !isPublicDateTimeString(value.created_at)
  ) {
    return undefined;
  }
  return {
    actorRef: value.actor_ref,
    analysisKindRef: value.analysis_kind_ref,
    createdAt: value.created_at,
    jobRef: value.job_ref,
    operationRef: value.operation_ref,
    projectRef: value.project_ref,
    requestFingerprint: value.request_fingerprint,
    specificationFingerprint: value.specification_fingerprint,
    state: value.state
  };
}
