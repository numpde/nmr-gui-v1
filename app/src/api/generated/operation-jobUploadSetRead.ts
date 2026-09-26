import { validateJobUploadSetResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobUploadSetRead",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}/uploads",
  responseSchemaId: "nmr.job.upload_set.response.v1",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.read"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobUploadSetResponseV1", validate: validateJobUploadSetResponseV1 })
  ])
});
