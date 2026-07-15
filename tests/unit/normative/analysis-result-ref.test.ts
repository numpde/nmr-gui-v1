import { describe, expect, it } from "vitest";

import {
  isAnalysisResultRef,
  requireAnalysisResultRef
} from "../../../src/api/analysis-result-ref";

describe("AnalysisResult references", () => {
  it("admits only the API-owned content-addressed identity", () => {
    const reference = `analysis_result:sha256:${"a".repeat(64)}`;
    expect(requireAnalysisResultRef("analysis_result_ref", reference)).toBe(
      reference
    );

    for (const value of [
      undefined,
      "",
      `analysis-result:sha256:${"a".repeat(64)}`,
      `analysis_result:sha256:${"A".repeat(64)}`,
      `analysis_result:sha256:${"a".repeat(63)}`,
      `analysis_result:sha256:${"a".repeat(65)}`
    ]) {
      expect(isAnalysisResultRef(value)).toBe(false);
      expect(() => requireAnalysisResultRef("analysis_result_ref", value)).toThrow(
        "analysis_result_ref must match the API AnalysisResultRef contract."
      );
    }
  });
});
