import { validateProjectReadResponseV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "projectRead",
  method: "GET",
  pathTemplate: "/v1/projects/{project_ref}",
  responseSchemaId: "nmr.project.read.response.v1",
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.project.read"]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "ProjectReadResponseV1", validate: validateProjectReadResponseV1 })
  ])
});
