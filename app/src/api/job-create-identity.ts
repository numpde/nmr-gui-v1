/** Derives replay-safe Job-create identities from one synchronous request snapshot. */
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

export type JobCreateFingerprints = Readonly<{
  requestFingerprint: Sha256Fingerprint;
  specificationFingerprint: Sha256Fingerprint;
}>;

/** Hash one coherent request snapshot even when digest computation yields. */
export async function jobCreateFingerprints(
  request: JobCreateRequestBody
): Promise<JobCreateFingerprints> {
  const analysisKindRef = request.analysisKindRef;
  const description = request.description;
  const jobRef = request.jobRef;
  const operationRef = request.operationRef;
  const projectRef = request.projectRef;
  const specificationEnvelope = serializeJsonIntegerTreeInCanonicalOrder({
    schema_id: JOB_SPECIFICATION_SCHEMA_ID,
    specification: request.specification
  });
  const specificationFingerprint = await sha256Fingerprint(
    specificationEnvelope
  );
  const requestFingerprint = await sha256Fingerprint(
    serializeJsonIntegerTreeInCanonicalOrder({
      action: JOB_CREATE_ACTION,
      analysis_kind_ref: analysisKindRef,
      description,
      job_ref: jobRef,
      operation_ref: operationRef,
      project_ref: projectRef,
      schema_id: JOB_CREATE_REQUEST_SCHEMA_ID,
      specification_fingerprint: specificationFingerprint
    })
  );
  return Object.freeze({ requestFingerprint, specificationFingerprint });
}
