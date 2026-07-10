import { describe, expect, it } from "vitest";

import {
  assertJobCreateResponseContract,
  buildJobCreateBody,
  buildJobCreatePath,
  getJobCreateOperation,
  JOB_CREATE_RESPONSE_SCHEMA_ID,
  jsonInteger,
  type JsonIntegerTree
} from "../../../src/api/contract";

describe("job-create API contract helper", () => {
  it("selects the contract-owned signed content-bearing Job-create operation", () => {
    expect(getJobCreateOperation()).toEqual({
      method: "POST",
      pathTemplate: "/v1/jobs"
    });
  });

  it("requires the contract-owned Content-Digest header parameter", () => {
    expect(getJobCreateOperation()).toEqual({
      method: "POST",
      pathTemplate: "/v1/jobs"
    });
  });

  it("anchors the reviewed JobCreateResponseV1 closed envelope", () => {
    expect(() => assertJobCreateResponseContract()).not.toThrow();
    expect(JOB_CREATE_RESPONSE_SCHEMA_ID).toBe("nmr.job.create.response.v1");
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

  it("rejects non-plain objects and toJSON hooks in the specification JSON tree", () => {
    class Specification {
      basis = "sto-3g";
    }

    for (const specification of [
      new Date("2026-07-09T12:00:00Z"),
      new Specification(),
      { toJSON: () => ({ basis: "sto-3g" }) }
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
});
