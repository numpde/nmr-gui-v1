import {
  JOB_CREATE_ACTION,
  JOB_CREATE_REQUEST_SCHEMA_ID,
  JOB_SPECIFICATION_SCHEMA_ID,
  type JobCreateRequestBody
} from "./contract";
import { serializeJsonIntegerTreeInCanonicalOrder } from "./json-integer-tree";
import {
  sha256Fingerprint,
  type Sha256Fingerprint
} from "./sha256-fingerprint";

export type JobCreateFingerprints = {
  requestFingerprint: Sha256Fingerprint;
  specificationFingerprint: Sha256Fingerprint;
};

export async function jobCreateFingerprints(
  request: JobCreateRequestBody
): Promise<JobCreateFingerprints> {
  const specificationFingerprint = await sha256Fingerprint(
    serializeJsonIntegerTreeInCanonicalOrder({
      schema_id: JOB_SPECIFICATION_SCHEMA_ID,
      specification: request.specification
    })
  );
  const requestFingerprint = await sha256Fingerprint(
    serializeJsonIntegerTreeInCanonicalOrder({
      action: JOB_CREATE_ACTION,
      analysis_kind_ref: request.analysisKindRef,
      description: request.description,
      job_ref: request.jobRef,
      operation_ref: request.operationRef,
      project_ref: request.projectRef,
      schema_id: JOB_CREATE_REQUEST_SCHEMA_ID,
      specification_fingerprint: specificationFingerprint
    })
  );
  return { requestFingerprint, specificationFingerprint };
}
