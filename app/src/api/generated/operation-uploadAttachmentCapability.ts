import { validateUploadAttachmentCapabilityResponseV1, validateProblem400_bb64a557a54535b8, validateProblem401_cd46d655ab7225d4, validateProblem403_8c21dd94abccdf3d, validateProblem404_7c6354a531c9a8f2, validateProblem408_3c6eb86fd9746d46, validateProblem409_96983e8ce1a1b9ed, validateProblem414_7234bc6fcdede067, validateProblem431_649afa51af388dbc, validateProblem500_4bbb8adc8d7e3641, validateProblem503_839ec606fb5db671 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "uploadAttachmentCapability",
  routeName: "upload_attachment_capability",
  method: "POST",
  pathTemplate: "/v1/uploads/{upload_ref}/attachment-capability",
  requiresNmrHttpSignatures: true,
  responseSchemaId: "nmr.upload.attachment_capability.response.v1",
  requestSchema: Object.freeze({"schemaId":"nmr.upload.attachment_capability.request.v1","schemaName":"UploadAttachmentCapabilityRequestV1"}),
  request: Object.freeze({ kind: "empty" }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 0,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.upload.read_capability.issue"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,404,408,409,414,431],"otherwise":"unconfirmed"}),
  topology: Object.freeze({ headerName: "Nmr-Api-Topology", values: Object.freeze(["dev-local","dev","web"]), requiredStatuses: Object.freeze([200,400,401,403,404,408,409,414,431,500,503]) }),
  problems: Object.freeze([
    Object.freeze({ status: 400, validate: validateProblem400_bb64a557a54535b8 }),
    Object.freeze({ status: 401, validate: validateProblem401_cd46d655ab7225d4 }),
    Object.freeze({ status: 403, validate: validateProblem403_8c21dd94abccdf3d }),
    Object.freeze({ status: 404, validate: validateProblem404_7c6354a531c9a8f2 }),
    Object.freeze({ status: 408, validate: validateProblem408_3c6eb86fd9746d46 }),
    Object.freeze({ status: 409, validate: validateProblem409_96983e8ce1a1b9ed }),
    Object.freeze({ status: 414, validate: validateProblem414_7234bc6fcdede067 }),
    Object.freeze({ status: 431, validate: validateProblem431_649afa51af388dbc }),
    Object.freeze({ status: 500, validate: validateProblem500_4bbb8adc8d7e3641 }),
    Object.freeze({ status: 503, validate: validateProblem503_839ec606fb5db671 })
  ]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "UploadAttachmentCapabilityResponseV1", validate: validateUploadAttachmentCapabilityResponseV1 })
  ])
});
