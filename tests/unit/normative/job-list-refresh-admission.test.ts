import { describe, expect, it } from "vitest";

import {
  jobListRefreshAdmission,
  type JobListRefreshAdmission
} from "../../../src/features/workspace/job-list-refresh-admission";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import type { JobDescriptionUpdateState } from "../../../src/features/workspace/job-description-update-state";
import {
  runningJobList,
  type JobListState
} from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const scope = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:one")
}) satisfies ProjectRequestScope;

function admission(
  jobList: JobListState,
  descriptionUpdate: JobDescriptionUpdateState,
  currentScope: ProjectRequestScope | undefined
): JobListRefreshAdmission {
  return jobListRefreshAdmission(jobList, descriptionUpdate, currentScope);
}

const idleDescription = {
  status: "idle"
} satisfies JobDescriptionUpdateState;

const stableList = { status: "idle" } satisfies JobListState;
const runningList = runningJobList(scope, null, []);
const attempt = {
  apiOrigin: scope.apiOrigin,
  actorRef: scope.principalRef,
  projectRef: scope.projectRef,
  jobRef: requireJobRef("description Job", "job:first"),
  description: requireJobDescription("description", "Proton reference calculation")
};

function descriptionUpdateFor(
  status: Exclude<JobDescriptionUpdateState["status"], "preparing" | "running">
): JobDescriptionUpdateState {
  switch (status) {
    case "idle":
      return { status };
    case "invalid":
      return {
        status,
        jobRef: attempt.jobRef,
        attemptedDescription: "attempted",
        message: "invalid"
      };
    case "saved":
      return {
        status,
        jobRef: attempt.jobRef,
        description: attempt.description
      };
    case "unconfirmed":
      return { status, ...attempt, message: "unconfirmed" };
    case "observed":
      return { status, jobRef: attempt.jobRef, message: "observed" };
    case "not-tracked":
      return { status, ...attempt, message: "not-tracked" };
  }
}

describe("jobListRefreshAdmission", () => {
  it("prioritizes a missing Project over other blockers", () => {
    expect(jobListRefreshAdmission(
      runningList,
      { status: "preparing", ...attempt, retryAnchorMessage: "retry" },
      undefined
    )).toEqual({ status: "blocked", reason: "project-required" });
  });

  it("blocks a running Job list before description mutation", () => {
    expect(admission(
      runningList,
      { status: "preparing", ...attempt, retryAnchorMessage: "retry" },
      scope
    )).toEqual({ status: "blocked", reason: "list-running" });
  });

  it.each([
    "preparing",
    "running"
  ] as const)("blocks a %s description update", (status) => {
    const update = { status, ...attempt, retryAnchorMessage: "retry" };
    expect(admission(stableList, update, scope)).toEqual({
      status: "blocked",
      reason: "description-mutating"
    });
  });

  it.each([
    "idle",
    "invalid",
    "saved",
    "unconfirmed",
    "observed",
    "not-tracked"
  ] as const)("does not block an %s description state by itself", (status) => {
    expect(admission(stableList, descriptionUpdateFor(status), scope)).toEqual({
      status: "ready",
      scope
    });
  });

  it("retains the exact supplied scope and freezes the ready result", () => {
    const result = admission(stableList, idleDescription, scope);
    expect(result).toMatchObject({ status: "ready", scope });
    expect(result.status === "ready" && result.scope).toBe(scope);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("freezes blocked results", () => {
    const result = admission(stableList, idleDescription, undefined);
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("does not mutate the supplied state or scope", () => {
    const inputList = Object.freeze({ status: "idle" } satisfies JobListState);
    const inputDescription = Object.freeze({ status: "idle" } satisfies JobDescriptionUpdateState);
    const inputScope = Object.freeze({ ...scope });

    expect(() => jobListRefreshAdmission(
      inputList,
      inputDescription,
      inputScope
    )).not.toThrow();
    expect(inputList).toEqual({ status: "idle" });
    expect(inputDescription).toEqual({ status: "idle" });
    expect(inputScope).toEqual(scope);
  });
});
