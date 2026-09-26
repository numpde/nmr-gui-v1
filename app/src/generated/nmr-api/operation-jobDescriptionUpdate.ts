import { validateJobDescriptionUpdateResponseV1 } from "./validator-validateJobDescriptionUpdateResponseV1.js";
import { validateJobDescriptionUpdateRequestV1 } from "./validator-validateJobDescriptionUpdateRequestV1.js";
import { validateProblem400_23f3b6de145ebe4b5c1cad2eb771c5097a53c1353ce8021813bb80f2b3003733 } from "./validator-validateProblem400_23f3b6de145ebe4b5c1cad2eb771c5097a53c1353ce8021813bb80f2b3003733.js";
import { validateProblem401_cd46d655ab7225d42925c5278b08135ce7217c35798f36da01c39eb3f0311ffe } from "./validator-validateProblem401_cd46d655ab7225d42925c5278b08135ce7217c35798f36da01c39eb3f0311ffe.js";
import { validateProblem403_8c21dd94abccdf3da973de03cc11788d6ee05edb9151e098077d247f115336f1 } from "./validator-validateProblem403_8c21dd94abccdf3da973de03cc11788d6ee05edb9151e098077d247f115336f1.js";
import { validateProblem408_3c6eb86fd9746d462952fdd08e56280441e4d2d6a687142192ba02671d8af0ff } from "./validator-validateProblem408_3c6eb86fd9746d462952fdd08e56280441e4d2d6a687142192ba02671d8af0ff.js";
import { validateProblem409_96983e8ce1a1b9ed1dee80f895da6d2fe70e93518de44a0dc698343125ce24dc } from "./validator-validateProblem409_96983e8ce1a1b9ed1dee80f895da6d2fe70e93518de44a0dc698343125ce24dc.js";
import { validateProblem413_08bc5e105aff5837f4c49a28a525db88ae7533d7a197ddd6acd0a64430b930fb } from "./validator-validateProblem413_08bc5e105aff5837f4c49a28a525db88ae7533d7a197ddd6acd0a64430b930fb.js";
import { validateProblem414_7234bc6fcdede067a3c2bfd7f2498c6faf92a1cde3d5176d6c33af3a95fc296d } from "./validator-validateProblem414_7234bc6fcdede067a3c2bfd7f2498c6faf92a1cde3d5176d6c33af3a95fc296d.js";
import { validateProblem431_649afa51af388dbce547a426b10c55019bc8660f88d526dc105d533496aab2c2 } from "./validator-validateProblem431_649afa51af388dbce547a426b10c55019bc8660f88d526dc105d533496aab2c2.js";
import { validateProblem500_4bbb8adc8d7e36417750537a12d4b673dc9e9f14eba15a94a997b4735f091b13 } from "./validator-validateProblem500_4bbb8adc8d7e36417750537a12d4b673dc9e9f14eba15a94a997b4735f091b13.js";
import { validateProblem503_839ec606fb5db671c0cbee55006a32dd6bc139cbcbc8b540ef79018503c00bb8 } from "./validator-validateProblem503_839ec606fb5db671c0cbee55006a32dd6bc139cbcbc8b540ef79018503c00bb8.js";

export const operation = Object.freeze({
  operationId: "jobDescriptionUpdate",
  routeName: "job_description_update",
  method: "PATCH",
  pathTemplate: "/v1/jobs/{job_ref}",
  requiresNmrHttpSignatures: true,
  responseSchemaId: "nmr.job.description_update.response.v1",
  requestSchema: Object.freeze({"schemaId":"nmr.job.description_update.request.v1","schemaName":"JobDescriptionUpdateRequestV1"}),
  request: Object.freeze({ kind: "json", schemaName: "JobDescriptionUpdateRequestV1", validate: validateJobDescriptionUpdateRequestV1 }),
  maxQueryBytes: 0,
  maxRequestBodyBytes: 4096,
  maxResponseBytes: 65536,
  authorizationActions: Object.freeze(["nmr.job.description.update"]),
  outcomeCertainty: Object.freeze({"committedStatuses":[200],"rejectedStatuses":[400,401,403,408,413,414,431],"otherwise":"unconfirmed"}),
  topology: Object.freeze({ headerName: "Nmr-Api-Topology", values: Object.freeze(["dev-local","dev","web"]), requiredStatuses: Object.freeze([200,400,401,403,408,409,413,414,431,500,503]) }),
  problems: Object.freeze([
    Object.freeze({ status: 400, validate: validateProblem400_23f3b6de145ebe4b5c1cad2eb771c5097a53c1353ce8021813bb80f2b3003733 }),
    Object.freeze({ status: 401, validate: validateProblem401_cd46d655ab7225d42925c5278b08135ce7217c35798f36da01c39eb3f0311ffe }),
    Object.freeze({ status: 403, validate: validateProblem403_8c21dd94abccdf3da973de03cc11788d6ee05edb9151e098077d247f115336f1 }),
    Object.freeze({ status: 408, validate: validateProblem408_3c6eb86fd9746d462952fdd08e56280441e4d2d6a687142192ba02671d8af0ff }),
    Object.freeze({ status: 409, validate: validateProblem409_96983e8ce1a1b9ed1dee80f895da6d2fe70e93518de44a0dc698343125ce24dc }),
    Object.freeze({ status: 413, validate: validateProblem413_08bc5e105aff5837f4c49a28a525db88ae7533d7a197ddd6acd0a64430b930fb }),
    Object.freeze({ status: 414, validate: validateProblem414_7234bc6fcdede067a3c2bfd7f2498c6faf92a1cde3d5176d6c33af3a95fc296d }),
    Object.freeze({ status: 431, validate: validateProblem431_649afa51af388dbce547a426b10c55019bc8660f88d526dc105d533496aab2c2 }),
    Object.freeze({ status: 500, validate: validateProblem500_4bbb8adc8d7e36417750537a12d4b673dc9e9f14eba15a94a997b4735f091b13 }),
    Object.freeze({ status: 503, validate: validateProblem503_839ec606fb5db671c0cbee55006a32dd6bc139cbcbc8b540ef79018503c00bb8 })
  ]),
  successes: Object.freeze([
    Object.freeze({ status: 200, kind: "json", schemaName: "JobDescriptionUpdateResponseV1", validate: validateJobDescriptionUpdateResponseV1 })
  ] as const)
});
