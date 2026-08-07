import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import type { JobSnapshot } from "../../../src/api/job-snapshot";
import { analysisKindRef, principalRef, projectRef } from "./public-api-refs";

const REQUEST_FINGERPRINT = requireSha256Fingerprint(
  "test request fingerprint",
  `sha256:${"1".repeat(64)}`
);
const SPECIFICATION_FINGERPRINT = requireSha256Fingerprint(
  "test specification fingerprint",
  `sha256:${"2".repeat(64)}`
);

const DEFAULT_JOB_SNAPSHOT: JobSnapshot = Object.freeze({
  submitterRef: principalRef("principal:submitter"),
  analysisKindRef: analysisKindRef("nmr"),
  createdAt: "2026-08-01T10:00:00Z",
  description: requireJobDescription("test Job description", "Test Job"),
  jobRef: requireJobRef("test Job reference", "job:one"),
  operationRef: requireOperationRef("test operation reference", "operation:one"),
  projectRef: projectRef("project:alpha"),
  requestFingerprint: REQUEST_FINGERPRINT,
  specificationFingerprint: SPECIFICATION_FINGERPRINT,
  state: "open"
});

export function jobSnapshot(
  overrides: Partial<JobSnapshot> = {}
): JobSnapshot {
  return Object.freeze({ ...DEFAULT_JOB_SNAPSHOT, ...overrides });
}
