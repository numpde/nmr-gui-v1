import { describe, expect, it } from "vitest";
import { requireAnalysisKindRef } from "../../../src/api/analysis-kind-ref";

import {
  buildJobCreateBody,
  buildJobCreatePath,
  getJobCreateOperation,
  getJobSpecificationMaxCanonicalEnvelopeBytes,
  getJobSpecificationMaxDepth,
  isDefinitiveJobCreateRejectionStatus,
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  parseJobCreateBody,
  parseJobSpecificationJson,
  type JobCreateRequestBody
} from "../../../src/api/contract";
import {
  jsonInteger,
  type JsonIntegerTree
} from "../../../src/api/json-integer-tree";
import { requireJobRef } from "../../../src/api/job-ref";

const JOB_REF = requireJobRef("test Job reference", "job:one");
const ANALYSIS_KIND_REF = requireAnalysisKindRef("test analysis kind", "nmr");

describe("job-create API contract helper", () => {
  it("exposes the validated execution operation", () => {
    expect(getJobCreateOperation()).toEqual({
      method: "POST",
      pathTemplate: "/v1/jobs",
      maxResponseBytes: 65_536
    });
  });

  it("anchors the reviewed JobCreateResponseV1 closed envelope", () => {
    expect(JOB_CREATE_RESPONSE_SCHEMA_ID).toBe("nmr.job.create.response.v1");
  });

  it("publishes the durable canonical specification envelope budget", () => {
    expect(getJobSpecificationMaxCanonicalEnvelopeBytes()).toBe(65_536);
  });

  it("derives definitive rejection statuses from the API contract", () => {
    for (const status of [400, 401, 403, 409, 413, 431]) {
      expect(isDefinitiveJobCreateRejectionStatus(status)).toBe(true);
    }
    for (const status of [404, 422, 500, 503]) {
      expect(isDefinitiveJobCreateRejectionStatus(status)).toBe(false);
    }
  });

  it("builds the closed JSON request body shape", () => {
    expect(
      buildJobCreateBody({
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
        specification: { basis: "sto-3g", charge: jsonInteger(0) }
      })
    ).toBe(
      JSON.stringify({
        job_ref: "job:one",
        operation_ref: "operation:one",
        project_ref: "project:alpha",
        analysis_kind_ref: "nmr",
        specification: { basis: "sto-3g", charge: 0 }
      })
    );
  });

  it("preserves specification member order on the wire", () => {
    expect(
      buildJobCreateBody({
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
        specification: { zeta: jsonInteger(1), alpha: jsonInteger(2) }
      })
    ).toBe(
      '{"job_ref":"job:one","operation_ref":"operation:one","project_ref":"project:alpha","analysis_kind_ref":"nmr","specification":{"zeta":1,"alpha":2}}'
    );
  });

  it("builds the origin-relative job-create path without query", () => {
    expect(buildJobCreatePath()).toBe("/v1/jobs");
  });

  it.each(["", "job:\ud800"])(
    "rejects an invalid JobRef %#",
    (jobRef) => {
      expect(() =>
        buildJobCreateBody({
          jobRef,
          operationRef: "operation:one",
          projectRef: "project:alpha",
          analysisKindRef: ANALYSIS_KIND_REF,
          specification: { basis: "sto-3g" }
        } as unknown as JobCreateRequestBody)
      ).toThrow("Job-create job_ref must match the API JobRef contract.");
    }
  );

  it.each([
    ["operation_ref", { operationRef: " operation:one" }],
    ["project_ref", { projectRef: "project:alpha " }]
  ])("rejects invalid public text for %s", (_field, override) => {
    expect(() =>
      buildJobCreateBody({
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
        specification: { basis: "sto-3g" },
        ...override
      } as unknown as JobCreateRequestBody)
    ).toThrow(/Job-create .* must be public non-empty text/u);
  });

  it("rejects an invalid AnalysisKindRef", () => {
    expect(() =>
      buildJobCreateBody({
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: "analysis:nmr",
        specification: { basis: "sto-3g" }
      } as unknown as JobCreateRequestBody)
    ).toThrow(
      "Job-create analysis_kind_ref must match the API AnalysisKindRef contract."
    );
  });

  it("rejects non-JSON specification values before signing", () => {
    expect(() =>
      buildJobCreateBody({
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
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
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
        specification: { nested: [value] } as unknown as JsonIntegerTree
      })
    ).toThrow("Job-create specification must be a JSON integer tree.");
  });

  it("rejects sparse arrays in the specification JSON tree", () => {
    const sparse = [jsonInteger(1), , jsonInteger(3)];
    expect(() =>
      buildJobCreateBody({
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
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
          jobRef: JOB_REF,
          operationRef: "operation:one",
          projectRef: "project:alpha",
          analysisKindRef: ANALYSIS_KIND_REF,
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
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
        specification
      })
    ).toContain('"specification":[1]');
    expect(hookCalls).toBe(0);
  });

  it("rejects a body that exceeds the contract body byte budget", () => {
    expect(() =>
      buildJobCreateBody({
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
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
      analysis_kind_ref: "nmr",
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
        '{"job_ref":"job:one","job_ref":"job:two","operation_ref":"operation:one","project_ref":"project:alpha","analysis_kind_ref":"nmr","specification":null}'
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
          jobRef: JOB_REF,
          operationRef: "operation:one",
          projectRef: "project:alpha",
          analysisKindRef: ANALYSIS_KIND_REF,
          specification: { basis: "sto-3g" }
        })
      ).toBe(
        '{"job_ref":"job:one","operation_ref":"operation:one","project_ref":"project:alpha","analysis_kind_ref":"nmr","specification":{"basis":"sto-3g"}}'
      );
    } finally {
      if (original === undefined) {
        delete (Object.prototype as { toJSON?: unknown }).toJSON;
      } else {
        Object.defineProperty(Object.prototype, "toJSON", original);
      }
    }
  });

  it("does not execute ambient array serialization hooks", () => {
    const originalToJson = Object.getOwnPropertyDescriptor(
      Array.prototype,
      "toJSON"
    );
    const originalJoin = Array.prototype.join;
    let hookCalls = 0;
    Object.defineProperty(Array.prototype, "toJSON", {
      configurable: true,
      value: () => {
        hookCalls += 1;
        return nestedSpecification(65);
      }
    });
    Array.prototype.join = function (...items) {
      hookCalls += 1;
      return originalJoin.apply(this, items as [string?]);
    };
    let body: string;
    let specification: JsonIntegerTree;
    try {
      body = buildJobCreateBody({
        jobRef: JOB_REF,
        operationRef: "operation:one",
        projectRef: "project:alpha",
        analysisKindRef: ANALYSIS_KIND_REF,
        specification: [[jsonInteger(1)]]
      });
      specification = parseJobCreateBody(body).specification;
    } finally {
      Array.prototype.join = originalJoin;
      if (originalToJson === undefined) {
        delete (Array.prototype as { toJSON?: unknown }).toJSON;
      } else {
        Object.defineProperty(Array.prototype, "toJSON", originalToJson);
      }
    }
    expect(body).toBe(
      '{"job_ref":"job:one","operation_ref":"operation:one","project_ref":"project:alpha","analysis_kind_ref":"nmr","specification":[[1]]}'
    );
    expect(specification).toEqual([[1]]);
    expect(hookCalls).toBe(0);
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
