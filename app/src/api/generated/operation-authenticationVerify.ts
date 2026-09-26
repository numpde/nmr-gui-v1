

export const operation = Object.freeze({
  operationId: "authenticationVerify",
  method: "GET",
  pathTemplate: "/v1/authentication/verify",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 4096,
  authorizationActions: Object.freeze([]),
  successes: Object.freeze([
    Object.freeze({ status: 204, kind: "empty" })
  ])
});
