import { analysisKindRef, projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";

import {
  buildJobCreateBody,
  buildJobCreatePath,
  JOB_CREATE_OPERATION,
  isDefinitiveJobCreateRejectionStatus,
  parseJobCreateBody,
  requireJobCreateSpecification,
  type JobCreateRequestBody
} from "../../../src/api/job-create";
import {
  isJobSpecification,
  type JobSpecificationErrorKind
} from "../../../src/api/job-specification";
import { RequestInputError } from "../../../src/api/request-input-error";
import {
  JOB_DESCRIPTION_INPUT_MAX_LENGTH,
  requireJobDescription
} from "../../../src/api/job-description";
import { requireOperationRef } from "../../../src/api/operation-ref";

const ANALYSIS_KIND_REF = analysisKindRef("nmr");
const DESCRIPTION = requireJobDescription(
  "test Job description",
  "Proton reference calculation"
);
const OPERATION_REF = requireOperationRef(
  "test operation reference",
  "operation:one"
);
const PROJECT_REF = projectRef("project:alpha");

describe("job-create API contract helper", () => {
  it("exposes the validated execution operation", () => {
    const operation = JOB_CREATE_OPERATION;
    expect(operation).toMatchObject({
      method: "POST",
      pathTemplate: "/v1/jobs",
      maxResponseBytes: 65_536
    });
    expect(Object.isFrozen(operation)).toBe(true);
    expect(JOB_CREATE_OPERATION).toBe(operation);
  });

  it("derives definitive rejection statuses from the API contract", () => {
    for (const status of [400, 414]) {
      expect(isDefinitiveJobCreateRejectionStatus(status)).toBe(true);
    }
    for (const status of [200, 201, 422, 503]) {
      expect(isDefinitiveJobCreateRejectionStatus(status)).toBe(false);
    }
  });

  it("builds the closed request with exact freeform provider input", () => {
    const specification = requireJobCreateSpecification(
      "  1H NMR\nδ 7.45 (m, 5H)\n"
    );
    const body = buildJobCreateBody(request(specification));

    expect(body).toBe(
      '{"operation_ref":"operation:one",' +
      '"project_ref":"project:alpha","analysis_kind_ref":"nmr",' +
      `"description":"${DESCRIPTION}",` +
      '"specification":"  1H NMR\\nδ 7.45 (m, 5H)\\n","state":"closed"}'
    );
    expect(JSON.parse(body)).toEqual({
      operation_ref: "operation:one",
      project_ref: "project:alpha",
      analysis_kind_ref: "nmr",
      description: DESCRIPTION,
      specification,
      state: "closed"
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
    ["empty", "", "empty"],
    ["lone high surrogate", "bad\ud800input", "invalid-unicode"],
    ["lone low surrogate", "bad\udc00input", "invalid-unicode"],
    ["too many scalars", "a".repeat(65_537), "too-many-scalars"],
    ["too many UTF-8 bytes", "😀".repeat(16_385), "too-many-bytes"]
  ] satisfies readonly (readonly [string, string, JobSpecificationErrorKind])[])(
    "rejects %s analysis input before signing",
    (_name, value, reason) => {
      try {
        buildJobCreateBody({
          ...request(requireJobCreateSpecification("valid")),
          specification: value
        } as unknown as JobCreateRequestBody);
        expect.unreachable("Invalid analysis input was admitted.");
      } catch (error) {
        expect(error).toBeInstanceOf(RequestInputError);
        expect((error as RequestInputError).issue).toEqual({
          code: "job-create-specification-invalid",
          reason
        });
      }
    }
  );

  it("classifies non-text analysis input at the owning boundary", () => {
    try {
      requireJobCreateSpecification({});
      expect.unreachable("Non-text analysis input was admitted.");
    } catch (error) {
      expect(error).toBeInstanceOf(RequestInputError);
      expect((error as RequestInputError).issue).toEqual({
        code: "job-create-specification-invalid",
        reason: "invalid-text"
      });
    }
  });

  it("rejects a non-string specification in an external signed body", () => {
    const body = buildJobCreateBody(request(
      requireJobCreateSpecification("valid")
    ));
    expect(() => parseJobCreateBody(
      body.replace('"specification":"valid"', '"specification":{}')
    )).toThrow("Signed Job-create request body must match JobCreateRequestV1.");
  });

  it("rejects a caller-supplied job_ref instead of ignoring it", () => {
    const body = buildJobCreateBody(request(
      requireJobCreateSpecification("valid")
    ));
    const external = body.replace(
      '{"operation_ref"',
      '{"job_ref":"job:caller","operation_ref"'
    );
    expect(() => parseJobCreateBody(external)).toThrow(
      "Signed Job-create request body must match JobCreateRequestV1."
    );
  });

  it("rejects a signed request that would create an Open Job", () => {
    const body = JSON.parse(buildJobCreateBody(request(
      requireJobCreateSpecification("provider input")
    )));
    body.state = "open";

    expect(() => parseJobCreateBody(JSON.stringify(body))).toThrow(
      "must explicitly create a Closed Job"
    );
  });

  it("still rejects duplicate names in the outer signed JSON body", () => {
    expect(() => parseJobCreateBody(
      '{"operation_ref":"operation:one","operation_ref":"operation:two","project_ref":"project:alpha","analysis_kind_ref":"nmr","description":"description","specification":"input"}'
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
    operationRef: OPERATION_REF,
    projectRef: PROJECT_REF,
    analysisKindRef: ANALYSIS_KIND_REF,
    description: DESCRIPTION,
    specification
  };
}
