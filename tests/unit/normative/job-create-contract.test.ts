import { describe, expect, it } from "vitest";

import { requireAnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import {
  buildJobCreateBody,
  buildJobCreatePath,
  getJobCreateOperation,
  isDefinitiveJobCreateRejectionStatus,
  parseJobCreateBody,
  requireJobCreateSpecification,
  type JobCreateRequestBody
} from "../../../src/api/contract";
import { isJobSpecification } from "../../../src/api/job-specification";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  JOB_DESCRIPTION_INPUT_MAX_LENGTH,
  requireJobDescription
} from "../../../src/api/job-description";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requireProjectRef } from "../../../src/api/project-ref";

const JOB_REF = requireJobRef("test Job reference", "job:one");
const ANALYSIS_KIND_REF = requireAnalysisKindRef("test analysis kind", "nmr");
const DESCRIPTION = requireJobDescription(
  "test Job description",
  "Proton reference calculation"
);
const OPERATION_REF = requireOperationRef(
  "test operation reference",
  "operation:one"
);
const PROJECT_REF = requireProjectRef(
  "test Project reference",
  "project:alpha"
);

describe("job-create API contract helper", () => {
  it("exposes the validated execution operation", () => {
    expect(getJobCreateOperation()).toMatchObject({
      method: "POST",
      pathTemplate: "/v1/jobs",
      maxResponseBytes: 65_536
    });
  });

  it("derives definitive rejection statuses from the API contract", () => {
    for (const status of [400, 401, 403, 409, 413, 431]) {
      expect(isDefinitiveJobCreateRejectionStatus(status)).toBe(true);
    }
    for (const status of [404, 422, 500, 503]) {
      expect(isDefinitiveJobCreateRejectionStatus(status)).toBe(false);
    }
  });

  it("builds the closed request with exact freeform provider input", () => {
    const specification = requireJobCreateSpecification(
      "  1H NMR\nδ 7.45 (m, 5H)\n"
    );
    const body = buildJobCreateBody(request(specification));

    expect(body).toBe(
      '{"job_ref":"job:one","operation_ref":"operation:one",' +
      '"project_ref":"project:alpha","analysis_kind_ref":"nmr",' +
      `"description":"${DESCRIPTION}",` +
      '"specification":"  1H NMR\\nδ 7.45 (m, 5H)\\n"}'
    );
    expect(JSON.parse(body)).toEqual({
      job_ref: "job:one",
      operation_ref: "operation:one",
      project_ref: "project:alpha",
      analysis_kind_ref: "nmr",
      description: DESCRIPTION,
      specification
    });
    expect(parseJobCreateBody(body).specification).toBe(specification);
  });

  it.each([
    "{\"input\":\"ordinary text, not a nested schema\"}",
    " leading and trailing ",
    "line one\nline two\n",
    "contains\0nul",
    "é",
    "e\u0301",
    "😀"
  ])("preserves admitted text exactly: %#", (value) => {
    const specification = requireJobCreateSpecification(value);
    expect(parseJobCreateBody(
      buildJobCreateBody(request(specification))
    ).specification).toBe(value);
  });

  it("enforces both scalar and UTF-8 limits from JobSpecificationV1", () => {
    expect(isJobSpecification("a".repeat(65_536))).toBe(true);
    expect(isJobSpecification("é".repeat(32_768))).toBe(true);
    expect(isJobSpecification("é".repeat(32_769))).toBe(false);
  });

  it.each([
    ["empty", ""],
    ["lone high surrogate", "bad\ud800input"],
    ["lone low surrogate", "bad\udc00input"],
    ["too many scalars", "a".repeat(65_537)],
    ["too many UTF-8 bytes", "😀".repeat(16_385)]
  ])("rejects %s analysis input before signing", (_name, value) => {
    expect(() => buildJobCreateBody({
      ...request(requireJobCreateSpecification("valid")),
      specification: value
    } as unknown as JobCreateRequestBody)).toThrow(/Analysis input/u);
  });

  it("rejects a non-string specification in an external signed body", () => {
    const body = buildJobCreateBody(request(
      requireJobCreateSpecification("valid")
    ));
    expect(() => parseJobCreateBody(
      body.replace('"specification":"valid"', '"specification":{}')
    )).toThrow("Signed Job-create request body must match JobCreateRequestV1.");
  });

  it("still rejects duplicate names in the outer signed JSON body", () => {
    expect(() => parseJobCreateBody(
      '{"job_ref":"job:one","job_ref":"job:two","operation_ref":"operation:one","project_ref":"project:alpha","analysis_kind_ref":"nmr","description":"description","specification":"input"}'
    )).toThrow(
      "Signed Job-create request body must not contain duplicate object names."
    );
  });

  it("keeps the GUI-owned description ceiling independent", () => {
    expect(JOB_DESCRIPTION_INPUT_MAX_LENGTH).toBe(65_536);
    expect(() => buildJobCreateBody({
      ...request(requireJobCreateSpecification("valid")),
      description: "x".repeat(JOB_DESCRIPTION_INPUT_MAX_LENGTH + 1) as never
    })).toThrow(
      "Job description exceeds the GUI safety limit of 65,536 Unicode characters."
    );
  });

  it("builds the origin-relative job-create path without query", () => {
    expect(buildJobCreatePath()).toBe("/v1/jobs");
  });
});

function request(specification: JobCreateRequestBody["specification"]):
JobCreateRequestBody {
  return {
    jobRef: JOB_REF,
    operationRef: OPERATION_REF,
    projectRef: PROJECT_REF,
    analysisKindRef: ANALYSIS_KIND_REF,
    description: DESCRIPTION,
    specification
  };
}
