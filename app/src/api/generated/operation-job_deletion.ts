

export const operation = Object.freeze({
  operationId: "job_deletion",
  method: "DELETE",
  pathTemplate: "/v1/jobs/{job_ref}",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 4096,
  authorizationActions: Object.freeze(["nmr.job.delete"]),
  successes: Object.freeze([
    Object.freeze({ status: 204, kind: "empty" })
  ])
});
