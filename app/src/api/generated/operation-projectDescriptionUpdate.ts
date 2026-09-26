import { validateProjectDescriptionUpdateResponseV1, validateProjectDescriptionUpdateRequestV1 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "projectDescriptionUpdate",
  method: "PATCH",
  pathTemplate: "/v1/projects/{project_ref}",
  responseSchemaId: "nmr.project.description_update.response.v1",
  request: Object.freeze({ kind: "json", schemaName: "ProjectDescriptionUpdateRequestV1", validate: validateProjectDescriptionUpdateRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 32768,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.project.description.update"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,408,413,414,431],"otherwise":"unconfirmed"}),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "ProjectDescriptionUpdateResponseV1", validate: validateProjectDescriptionUpdateResponseV1 })
  ])
});
