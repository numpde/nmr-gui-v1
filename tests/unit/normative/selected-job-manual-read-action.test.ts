import { describe, expect, it } from "vitest";

import {
  selectedJobListReadActions,
  selectedJobManualReadAction
} from "../../../src/features/workspace/selected-job-manual-read-action";

describe("selectedJobManualReadAction", () => {
  it.each([
    ["ready", false, false, false, false],
    ["ready", true, false, true, false],
    ["ready", false, true, true, true],
    ["unavailable", false, false, true, false],
    ["blocked", false, false, true, false],
    ["automatic-loading", false, false, true, true]
  ] as const)(
    "combines %s authority with blocked=%s and busy=%s",
    (status, blocked, busy, expectedBlocked, expectedBusy) => {
      expect(selectedJobManualReadAction(status, { blocked, busy })).toEqual({
        blocked: expectedBlocked,
        busy: expectedBusy
      });
    }
  );

  it("blocks every list read while the selected Job is loading", () => {
    expect(selectedJobListReadActions("automatic-loading", {
      header: { blocked: false, busy: false },
      body: {
        kind: "content",
        failure: { disabled: false },
        continuation: { state: "ready" }
      }
    })).toEqual({
      refresh: { blocked: true, busy: true },
      failure: { blocked: true, busy: true },
      continuation: { blocked: true, busy: true }
    });
  });
});
