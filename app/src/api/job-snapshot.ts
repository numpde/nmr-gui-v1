import {
  isPublicNonEmptyText,
  isSha256Fingerprint
} from "./api-scalars";
import { hasExactKeys, isRecord } from "./api-response-shape";
import { JOB_SNAPSHOT_KEYS } from "./contract";
import { isPublicDateTimeString } from "./public-date-time";

export type JobSnapshot = {
  actorRef: string;
  analysisKindRef: string;
  createdAt: string;
  jobRef: string;
  operationRef: string;
  projectRef: string;
  requestFingerprint: string;
  specificationFingerprint: string;
  state: "submitted" | "cancelled";
};

export function parseJobSnapshot(value: unknown): JobSnapshot | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, JOB_SNAPSHOT_KEYS) ||
    (value.state !== "submitted" && value.state !== "cancelled") ||
    !isPublicNonEmptyText(value.actor_ref) ||
    !isPublicNonEmptyText(value.analysis_kind_ref) ||
    !isPublicNonEmptyText(value.job_ref) ||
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
