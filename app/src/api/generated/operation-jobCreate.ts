import { validateJobCreateResponseV1, validateJobCreateRequestV1, validateProblem400_49dd7ce47bdbb6f9, validateProblem401_cd46d655ab7225d4, validateProblem403_8c21dd94abccdf3d, validateProblem408_3c6eb86fd9746d46, validateProblem409_96983e8ce1a1b9ed, validateProblem413_08bc5e105aff5837, validateProblem414_7234bc6fcdede067, validateProblem431_649afa51af388dbc, validateProblem500_4bbb8adc8d7e3641, validateProblem503_839ec606fb5db671 } from "./validators.js";

export const operation = Object.freeze({
  operationId: "jobCreate",
  routeName: "job_create",
  method: "POST",
  pathTemplate: "/v1/jobs",
  requiresNmrHttpSignatures: true,
  responseSchemaId: "nmr.job.create.response.v1",
  requestSchema: Object.freeze({"schemaId":"nmr.job.create.request.v1","schemaName":"JobCreateRequestV1"}),
  specificationSchema: Object.freeze({"schemaId":"nmr.job.specification.text.v1","schemaName":"JobSpecificationV1"}),
  request: Object.freeze({ kind: "json", schemaName: "JobCreateRequestV1", validate: validateJobCreateRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 524288,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.analysis.request","nmr.job.create"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200,201],"rejectedStatuses":[400,401,403,408,409,413,414,431],"otherwise":"unconfirmed"}),
  topology: Object.freeze({ headerName: "Nmr-Api-Topology", values: Object.freeze(["dev-local","dev","web"]), requiredStatuses: Object.freeze([200,201,400,401,403,408,409,413,414,431,500,503]) }),
  problems: Object.freeze([
    Object.freeze({ status: 400, validate: validateProblem400_49dd7ce47bdbb6f9 }),
    Object.freeze({ status: 401, validate: validateProblem401_cd46d655ab7225d4 }),
    Object.freeze({ status: 403, validate: validateProblem403_8c21dd94abccdf3d }),
    Object.freeze({ status: 408, validate: validateProblem408_3c6eb86fd9746d46 }),
    Object.freeze({ status: 409, validate: validateProblem409_96983e8ce1a1b9ed }),
    Object.freeze({ status: 413, validate: validateProblem413_08bc5e105aff5837 }),
    Object.freeze({ status: 414, validate: validateProblem414_7234bc6fcdede067 }),
    Object.freeze({ status: 431, validate: validateProblem431_649afa51af388dbc }),
    Object.freeze({ status: 500, validate: validateProblem500_4bbb8adc8d7e3641 }),
    Object.freeze({ status: 503, validate: validateProblem503_839ec606fb5db671 })
  ]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobCreateResponseV1", validate: validateJobCreateResponseV1 }),
    Object.freeze({ status: 201, kind: "json", schemaName: "JobCreateResponseV1", validate: validateJobCreateResponseV1 })
  ])
});
