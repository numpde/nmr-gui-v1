import { describe, expect, it } from "vitest";

import { RequestInputError } from "../../../src/api/request-input-error";
import { safeSignedActionError } from "../../../src/features/workspace/signed-action-error";

describe("safeSignedActionError", () => {
  it("preserves approved RequestInputError text", () => {
    expect(
      safeSignedActionError(
        new RequestInputError({ code: "job-list-project-ref-missing" }),
        "fallback"
      )
    ).toBe("Project reference is required for the job-list query.");
  });

  it("uses the fallback for ordinary and non-Error throws", () => {
    expect(safeSignedActionError(new Error("secret"), "fallback")).toBe("fallback");
    expect(safeSignedActionError("secret", "fallback")).toBe("fallback");
  });
});
