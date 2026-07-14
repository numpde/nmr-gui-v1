import {
  JOB_CREATE_ACTION,
  JOB_CREATE_REQUEST_SCHEMA_ID,
  JOB_SPECIFICATION_SCHEMA_ID,
  type JobCreateRequestBody,
  type JsonIntegerTree
} from "./contract";
import { sha256Fingerprint } from "./sha256-fingerprint";

export type JobCreateFingerprints = {
  requestFingerprint: string;
  specificationFingerprint: string;
};

export async function jobCreateFingerprints(
  request: JobCreateRequestBody
): Promise<JobCreateFingerprints> {
  const specificationFingerprint = await sha256Fingerprint(
    canonicalJson({
      schema_id: JOB_SPECIFICATION_SCHEMA_ID,
      specification: request.specification
    })
  );
  const requestFingerprint = await sha256Fingerprint(
    canonicalJson({
      action: JOB_CREATE_ACTION,
      analysis_kind_ref: request.analysisKindRef,
      job_ref: request.jobRef,
      operation_ref: request.operationRef,
      project_ref: request.projectRef,
      schema_id: JOB_CREATE_REQUEST_SCHEMA_ID,
      specification_fingerprint: specificationFingerprint
    })
  );
  return { requestFingerprint, specificationFingerprint };
}

function canonicalJson(value: JsonIntegerTree): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  return `{${Object.keys(value)
    .sort(compareUnicodeCodePoints)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key]!)}`)
    .join(",")}}`;
}

function compareUnicodeCodePoints(left: string, right: string): number {
  const leftPoints = Array.from(
    left,
    (character) => character.codePointAt(0)!
  );
  const rightPoints = Array.from(
    right,
    (character) => character.codePointAt(0)!
  );
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    const difference = leftPoints[index]! - rightPoints[index]!;
    if (difference !== 0) return difference;
  }
  return leftPoints.length - rightPoints.length;
}
