

export const operation = Object.freeze({
  operationId: "uploadDelete",
  method: "DELETE",
  pathTemplate: "/v1/uploads/{upload_ref}",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 4096,
  authorizationActions: Object.freeze(["nmr.upload.delete"]),
  successes: Object.freeze([
    Object.freeze({ status: 204, kind: "empty" })
  ])
});
