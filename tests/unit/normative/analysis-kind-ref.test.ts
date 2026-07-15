import { describe, expect, it } from "vitest";

import {
  isAnalysisKindRef,
  requireAnalysisKindRef
} from "../../../src/api/analysis-kind-ref";

describe("AnalysisKind references", () => {
  it("admits only the API-owned bounded lower-snake catalog key", () => {
    expect(requireAnalysisKindRef("analysis_kind_ref", "nmr")).toBe("nmr");
    expect(
      requireAnalysisKindRef("analysis_kind_ref", `a${"1".repeat(127)}`)
    ).toHaveLength(128);

    for (const value of [
      undefined,
      "",
      "NMR",
      "analysis:nmr",
      "nmr-proton",
      "nmr__proton",
      "nmr_",
      `a${"1".repeat(128)}`
    ]) {
      expect(isAnalysisKindRef(value)).toBe(false);
      expect(() => requireAnalysisKindRef("analysis_kind_ref", value)).toThrow(
        "analysis_kind_ref must match the API AnalysisKindRef contract."
      );
    }
  });
});
