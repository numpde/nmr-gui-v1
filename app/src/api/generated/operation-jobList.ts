import { validateJobListResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobList",
  method: "GET",
  pathTemplate: "/v1/jobs",
  responseSchemaId: "nmr.job.list.response.v1",
  pagination: Object.freeze({"defaultLimit":50,"maximumLimit":100}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 2048,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 262144,
  authorizationActions: Object.freeze(["nmr.job.list"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobListResponseV1", validate: validateJobListResponseV1 })
  ])
});
