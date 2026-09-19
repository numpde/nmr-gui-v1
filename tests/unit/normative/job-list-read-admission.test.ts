import { describe, expect, it } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import type { JobDescriptionUpdateState } from "../../../src/features/workspace/job-description-update-state";
import {
  jobListReadAdmission
} from "../../../src/features/workspace/job-list-read-admission";
import {
  runningJobList,
  type JobListState
} from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 3,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:one")
} satisfies ProjectRequestScope;
const stableList = { status: "idle" } satisfies JobListState;
const runningList = runningJobList(scope, null, []);
const attempt = {
  apiOrigin: scope.apiOrigin,
  actorRef: scope.principalRef,
  projectRef: scope.projectRef,
  jobRef: requireJobRef("description Job", "job:first"),
  description: requireJobDescription(
    "description",
    "Proton reference calculation"
  )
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
        failure: { kind: "input-validation" },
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
      return { status, jobRef: attempt.jobRef, attemptedDescription: attempt.description, message: "observed" };
    case "not-tracked":
      return { status, ...attempt, message: "not-tracked" };
  }
}

describe("jobListReadAdmission", () => {
  it("blocks without a Project", () => {
    expect(jobListReadAdmission(
      stableList,
      { status: "idle" },
      undefined
    )).toEqual({ status: "blocked", reason: "project-required" });
  });

  it("blocks a running Job list", () => {
    expect(jobListReadAdmission(
      runningList,
      { status: "idle" },
      scope
    )).toEqual({ status: "blocked", reason: "list-running" });
  });

  it.each(["preparing", "running"] as const)(
    "blocks a %s description update",
    (status) => {
      expect(jobListReadAdmission(
        stableList,
        { status, ...attempt },
        scope
      )).toEqual({ status: "blocked", reason: "description-mutating" });
    }
  );

  it.each([
    "idle",
    "invalid",
    "saved",
    "unconfirmed",
    "observed",
    "not-tracked"
  ] as const)("admits an %s description state", (status) => {
    expect(jobListReadAdmission(
      stableList,
      descriptionUpdateFor(status),
      scope
    )).toEqual({
      status: "ready",
      scope
    });
  });
});
