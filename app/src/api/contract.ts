import apiContract from "../../../api-contract/nmr_api_public.v1.json";

type PublicApiContract = {
  paths: Record<string, unknown>;
};

type PublicApiOperation = {
  security?: unknown;
  "x-nmr-requires-content-digest"?: unknown;
  "x-nmr-max-body-bytes"?: unknown;
};

const publicApiContract = apiContract as PublicApiContract;
const JOB_READ_PATH_TEMPLATE = "/v1/jobs/{job_ref}";
const UNSAFE_PATH_SEGMENT_RE = /[/?#%\\\s]/;

export type ApiOperation = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  pathTemplate: string;
};

export function getAuthProbeOperation(): ApiOperation {
  const pathItem = publicApiContract.paths[JOB_READ_PATH_TEMPLATE];
  if (!isRecord(pathItem)) {
    throw new Error("API contract does not expose the job-read probe route.");
  }
  const getOperation = pathItem.get;
  if (!isRecord(getOperation)) {
    throw new Error("API contract does not expose the job-read GET operation.");
  }
  const operation = getOperation as PublicApiOperation;
  if (
    !requiresNmrHttpSignatures(operation.security) ||
    operation["x-nmr-requires-content-digest"] !== false ||
    operation["x-nmr-max-body-bytes"] !== 0
  ) {
    throw new Error(
      "API contract job-read probe operation must be signed and bodyless."
    );
  }
  return {
    method: "GET",
    pathTemplate: JOB_READ_PATH_TEMPLATE
  };
}

export function buildJobReadPath(jobRef: string): `/${string}` {
  if (jobRef === "" || UNSAFE_PATH_SEGMENT_RE.test(jobRef)) {
    throw new Error("Job reference is not safe for a route path segment.");
  }
  return JOB_READ_PATH_TEMPLATE.replace("{job_ref}", jobRef) as `/${string}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiresNmrHttpSignatures(security: unknown): boolean {
  if (!Array.isArray(security)) {
    return false;
  }
  return security.some(
    (requirement) =>
      isRecord(requirement) &&
      Array.isArray(requirement.NmrSignature) &&
      Array.isArray(requirement.NmrSignatureInput)
  );
}
