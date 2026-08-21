import { describe, expect, it } from "vitest";

import { jobSnapshot } from "../helpers/job-snapshot";
import {
  beginJobStateUpdate,
  handOffJobStateUpdate,
  observeJobStateUpdate,
  recordJobStateUpdateResult,
  resetJobStateUpdateForContext
} from "../../../src/features/workspace/job-state-update-workflow";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:submitter"),
  projectRef: projectRef("project:alpha"),
  jobRef: jobSnapshot().jobRef
};

describe("Job-state update workflow", () => {
  it("returns to idle after a confirmed update", () => {
    const preparing = beginJobStateUpdate(
      { status: "idle" },
      scope,
      jobSnapshot({ state: "open" }),
      "closed"
    )!;
    const running = handOffJobStateUpdate(preparing, preparing)!;

    expect(recordJobStateUpdateResult(running, running, {
      status: "committed"
    })).toEqual({ status: "idle" });
  });

  it("clears uncertainty only after an authoritative Job observation", () => {
    const startingJob = jobSnapshot({ state: "open" });
    const preparing = beginJobStateUpdate(
      { status: "idle" },
      scope,
      startingJob,
      "closed"
    )!;
    const running = handOffJobStateUpdate(preparing, preparing)!;
    const unconfirmed = recordJobStateUpdateResult(running, running, {
      status: "unconfirmed",
      message: "Outcome unknown."
    })!;
    expect(unconfirmed).toEqual({
      status: "unconfirmed",
      scope,
      expectedJob: startingJob,
      message: "Outcome unknown."
    });

    for (const state of ["open", "closed", "cancelled"] as const) {
      expect(observeJobStateUpdate(
        unconfirmed,
        scope,
        jobSnapshot({ state })
      )).toEqual({ status: "idle" });
    }
  });

  it("keeps only unresolved post-handoff evidence across context changes", () => {
    const preparing = beginJobStateUpdate(
      { status: "idle" },
      scope,
      jobSnapshot({ state: "open" }),
      "closed"
    )!;
    const running = handOffJobStateUpdate(preparing, preparing)!;
    const unconfirmed = recordJobStateUpdateResult(running, running, {
      status: "unconfirmed",
      message: "Outcome unknown."
    })!;
    expect(resetJobStateUpdateForContext(preparing, "project-change"))
      .toEqual({ status: "idle" });
    expect(resetJobStateUpdateForContext(running, "origin-change"))
      .toMatchObject({ status: "unconfirmed" });
    expect(resetJobStateUpdateForContext(unconfirmed, "project-change"))
      .toBe(unconfirmed);
  });

  it("accepts recovery observations only for the originating Job authority", () => {
    const expectedJob = jobSnapshot({ state: "open" });
    const preparing = beginJobStateUpdate(
      { status: "idle" },
      scope,
      expectedJob,
      "closed"
    )!;
    const running = handOffJobStateUpdate(preparing, preparing)!;
    const unconfirmed = recordJobStateUpdateResult(running, running, {
      status: "unconfirmed",
      message: "Outcome unknown."
    })!;

    expect(observeJobStateUpdate(
      unconfirmed,
      { ...scope, apiOrigin: "https://other.example.test" },
      jobSnapshot({ state: "closed" })
    )).toBeUndefined();
    expect(observeJobStateUpdate(
      unconfirmed,
      scope,
      jobSnapshot({
        state: "closed",
        submitterRef: principalRef("principal:other")
      })
    )).toBeUndefined();
  });
});
