import { describe, expect, it } from "vitest";

import {
  assertJobCreateResponseContract,
  buildJobCreateBody,
  buildJobCreatePath,
  getJobCreateOperation,
  getJobSpecificationMaxDepth,
  isDefinitiveJobCreateRejectionStatus,
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  jsonInteger,
  parseJobCreateBody,
  parseJobSpecificationJson,
  type JsonIntegerTree
} from "../../../src/api/contract";

describe("job-create API contract helper", () => {
  it("selects the contract-owned signed content-bearing Job-create operation", () => {
    expect(getJobCreateOperation()).toEqual({
      method: "POST",
      pathTemplate: "/v1/jobs"
    });
  });

  it("anchors the reviewed JobCreateResponseV1 closed envelope", () => {
    expect(() => assertJobCreateResponseContract()).not.toThrow();
    expect(JOB_CREATE_RESPONSE_SCHEMA_ID).toBe("nmr.job.create.response.v1");
  });

  it("derives definitive rejection statuses from the API contract", () => {
    for (const status of [400, 401, 403, 409]) {
      expect(isDefinitiveJobCreateRejectionStatus(status)).toBe(true);
    }
    for (const status of [404, 422, 500, 503]) {
      expect(isDefinitiveJobCreateRejectionStatus(status)).toBe(false);
    }
  });

  it("builds the closed JSON request body shape", () => {
    expect(
      buildJobCreateBody({
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr",
        specification: { basis: "sto-3g", charge: jsonInteger(0) }
      })
    ).toBe(
      JSON.stringify({
        job_ref: "job:one",
        operation_ref: "operation:one",
        project_ref: "project:alpha",
        analysis_kind_ref: "analysis:nmr",
        specification: { basis: "sto-3g", charge: 0 }
      })
    );
  });

  it("builds the origin-relative job-create path without query", () => {
    expect(buildJobCreatePath()).toBe("/v1/jobs");
  });

  it.each([
    ["job_ref", { jobRef: "" }],
    ["job_ref", { jobRef: "job:\ud800" }],
    ["operation_ref", { operationRef: " operation:one" }],
    ["project_ref", { projectRef: "project:alpha " }],
    ["analysis_kind_ref", { analysisKindRef: "analysis:\u200Bnmr" }]
  ])("rejects invalid public text for %s", (_field, override) => {
    expect(() =>
      buildJobCreateBody({
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr",
        specification: { basis: "sto-3g" },
        ...override
      })
    ).toThrow(/Job-create .* must be public non-empty text/u);
  });

  it("rejects non-JSON specification values before signing", () => {
    expect(() =>
      buildJobCreateBody({
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr",
        specification: { bad: Number.NaN } as unknown as JsonIntegerTree
      })
    ).toThrow("Job-create specification must be a JSON integer tree.");
  });

  it.each([
    ["decimal", 1.5],
    ["unsafe integer", Number.MAX_SAFE_INTEGER + 1]
  ])("rejects %s numbers in the specification JSON tree", (_name, value) => {
    expect(() =>
      buildJobCreateBody({
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr",
        specification: { nested: [value] } as unknown as JsonIntegerTree
      })
    ).toThrow("Job-create specification must be a JSON integer tree.");
  });

  it("rejects sparse arrays in the specification JSON tree", () => {
    const sparse = [jsonInteger(1), , jsonInteger(3)];
    expect(() =>
      buildJobCreateBody({
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr",
        specification: sparse as unknown as JsonIntegerTree
      })
    ).toThrow("Job-create specification must be a JSON integer tree.");
  });

  it("rejects non-data objects and serialization hooks in the specification tree", () => {
    class Specification {
      basis = "sto-3g";
    }

    const accessorObject: Record<string, JsonIntegerTree> = {};
    Object.defineProperty(accessorObject, "value", {
      enumerable: true,
      get: () => nestedSpecification(65)
    });

    for (const specification of [
      new Date("2026-07-09T12:00:00Z"),
      new Specification(),
      { toJSON: () => ({ basis: "sto-3g" }) },
      accessorObject
    ]) {
      expect(() =>
        buildJobCreateBody({
          jobRef: "job:one",
          operationRef: "operation:one",
          projectRef: "project:alpha",
          analysisKindRef: "analysis:nmr",
          specification: specification as unknown as JsonIntegerTree
        })
      ).toThrow("Job-create specification must be a JSON integer tree.");
    }
  });

  it("serializes an owned array copy instead of invoking serialization hooks", () => {
    let hookCalls = 0;
    const specification = [jsonInteger(1)] as JsonIntegerTree[] & {
      toJSON?: () => JsonIntegerTree;
    };
    const prototype = Object.create(Array.prototype) as {
      toJSON?: () => JsonIntegerTree;
    };
    prototype.toJSON = () => {
      hookCalls += 1;
      return nestedSpecification(65);
    };
    Object.setPrototypeOf(specification, prototype);

    expect(
      buildJobCreateBody({
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr",
        specification
      })
    ).toContain('"specification":[1]');
    expect(hookCalls).toBe(0);
  });

  it("rejects a body that exceeds the contract body byte budget", () => {
    expect(() =>
      buildJobCreateBody({
        jobRef: "job:one",
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr",
        specification: { payload: "a".repeat(65536) }
      })
    ).toThrow("Job-create body exceeds the API contract body budget.");
  });

  it("enforces the contract-owned specification nesting depth", () => {
    expect(getJobSpecificationMaxDepth()).toBe(64);
    const accepted = nestedSpecificationJson(64);
    expect(parseJobSpecificationJson(accepted)).toBeTruthy();
    expect(() => parseJobSpecificationJson(nestedSpecificationJson(65))).toThrow(
      "Job-create specification exceeds the API contract nesting-depth limit of 64."
    );

    const body = JSON.stringify({
      job_ref: "job:one",
      operation_ref: "operation:one",
      project_ref: "project:alpha",
      analysis_kind_ref: "analysis:nmr",
      specification: JSON.parse(accepted)
    });
    expect(parseJobCreateBody(body).jobRef).toBe("job:one");
    expect(() =>
      parseJobCreateBody(
        body.replace(accepted, nestedSpecificationJson(65))
      )
    ).toThrow(
      "Job-create specification exceeds the API contract nesting-depth limit of 64."
    );
  });

  it("does not count JSON delimiters inside specification strings", () => {
    expect(parseJobSpecificationJson('{"literal":"[{\\\"still text\\\"}]"}')).toEqual({
      literal: '[{"still text"}]'
    });
  });

  it("accepts empty object names allowed by the public specification schema", () => {
    expect(parseJobSpecificationJson('{"":null}')).toEqual({ "": null });
    expect(parseJobSpecificationJson('{"toJSON":1}')).toEqual({ toJSON: 1 });
  });

  it("rejects duplicate object names before changing the visible specification", () => {
    expect(() => parseJobSpecificationJson('{"basis":1,"basis":2}')).toThrow(
      "Job-create specification must not contain duplicate object names."
    );
    expect(() =>
      parseJobSpecificationJson('{"nested":{"basis":1,"b\\u0061sis":2}}')
    ).toThrow("Job-create specification must not contain duplicate object names.");
  });

  it("rejects lone surrogates while accepting Unicode scalar strings", () => {
    expect(() => parseJobSpecificationJson('{"value":"\\ud800"}')).toThrow(
      "Job-create specification strings must be valid Unicode."
    );
    expect(() => parseJobSpecificationJson('{"\\udc00":null}')).toThrow(
      "Job-create specification object names must be valid Unicode."
    );
    expect(parseJobSpecificationJson('{"value":"😀"}')).toEqual({ value: "😀" });
  });

  it("rejects duplicate names in an externally supplied signed body", () => {
    expect(() =>
      parseJobCreateBody(
        '{"job_ref":"job:one","job_ref":"job:two","operation_ref":"operation:one","project_ref":"project:alpha","analysis_kind_ref":"analysis:nmr","specification":null}'
      )
    ).toThrow(
      "Signed Job-create request body must not contain duplicate object names."
    );
  });

  it("serializes an owned request envelope despite ambient hooks", () => {
    const original = Object.getOwnPropertyDescriptor(Object.prototype, "toJSON");
    Object.defineProperty(Object.prototype, "toJSON", {
      configurable: true,
      value: () => ({ specification: nestedSpecification(65) })
    });
    try {
      expect(
        buildJobCreateBody({
          jobRef: "job:one",
          operationRef: "operation:one",
          projectRef: "project:alpha",
          analysisKindRef: "analysis:nmr",
          specification: { basis: "sto-3g" }
        })
      ).toBe(
        '{"job_ref":"job:one","operation_ref":"operation:one","project_ref":"project:alpha","analysis_kind_ref":"analysis:nmr","specification":{"basis":"sto-3g"}}'
      );
    } finally {
      if (original === undefined) {
        delete (Object.prototype as { toJSON?: unknown }).toJSON;
      } else {
        Object.defineProperty(Object.prototype, "toJSON", original);
      }
    }
  });
});

function nestedSpecificationJson(depth: number): string {
  return "[".repeat(depth) + "null" + "]".repeat(depth);
}

function nestedSpecification(depth: number): JsonIntegerTree {
  let value: JsonIntegerTree = null;
  for (let index = 0; index < depth; index += 1) value = [value];
  return value;
}
