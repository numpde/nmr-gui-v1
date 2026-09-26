import { validateJobExecutionAttemptListResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobExecutionAttemptList",
  method: "GET",
  pathTemplate: "/v1/jobs/{job_ref}/execution-attempts",
  responseSchemaId: "nmr.job.execution_attempt.list.response.v1",
  pagination: Object.freeze({"defaultLimit":50,"maximumLimit":100}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 2048,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 1048576,
  authorizationActions: Object.freeze(["nmr.job.execution_attempt.list"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobExecutionAttemptListResponseV1", validate: validateJobExecutionAttemptListResponseV1 })
  ])
});
