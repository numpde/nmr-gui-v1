import apiContract from "../../../api-contract/nmr_api_public.v1.json";

type PublicApiContract = {
  paths: Record<string, unknown>;
};

const publicApiContract = apiContract as PublicApiContract;
const JOB_READ_PATH_TEMPLATE = "/v1/jobs/{job_ref}";

export type ApiOperation = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  pathTemplate: string;
};

export function getAuthProbeOperation(): ApiOperation {
  if (!Object.hasOwn(publicApiContract.paths, JOB_READ_PATH_TEMPLATE)) {
    throw new Error("API contract does not expose the job-read probe route.");
  }
  return {
    method: "GET",
    pathTemplate: JOB_READ_PATH_TEMPLATE
  };
}

export function buildJobReadPath(jobRef: string): `/${string}` {
  if (jobRef === "" || jobRef.includes("/") || jobRef.includes("?")) {
    throw new Error("Job reference is not safe for a route path segment.");
  }
  return JOB_READ_PATH_TEMPLATE.replace("{job_ref}", jobRef) as `/${string}`;
}
