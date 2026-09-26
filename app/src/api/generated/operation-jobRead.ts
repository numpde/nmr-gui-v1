import { validateJobReadResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobRead",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}",
  responseSchemaId: "nmr.job.read.response.v1",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 524288,
  authorizationActions: Object.freeze(["nmr.job.read"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobReadResponseV1", validate: validateJobReadResponseV1 })
  ])
});
