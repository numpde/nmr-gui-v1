import { describe, expect, it } from "vitest";

import {
  JOB_CANCELLATION_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-cancellation";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  jobCancellationPanelModel,
  type JobCancellationPanelModelInput
} from "../../../src/features/workspace/job-cancellation-panel-model";
import type {
  JobCancellationState
} from "../../../src/features/workspace/job-cancellation-state";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { jobSnapshot } from "../helpers/job-snapshot";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const ACTOR = principalRef("principal:owner");
const SUBMITTER = principalRef("principal:submitter");
const PROJECT = projectRef("project:one");
const JOB = requireJobRef("test Job", "job:one");
const OTHER_JOB = requireJobRef("other Job", "job:other");
const EXPECTED_JOB = jobSnapshot({
  submitterRef: SUBMITTER,
  jobRef: JOB,
  projectRef: PROJECT,
  state: "open"
});
const ATTEMPT = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  actorRef: ACTOR,
  expectedJob: EXPECTED_JOB,
  projectRef: PROJECT,
  jobRef: JOB
});
const SCOPE = Object.freeze({
  apiOrigin: ATTEMPT.apiOrigin,
  credentialRevision: ATTEMPT.credentialRevision,
  principalRef: ACTOR,
  projectRef: PROJECT
});

function selected(
  observation: "current" | "retained" | "conflicted" = "current",
  state: "open" | "closed" | "cancelled" = "open"
) {
  const current = selectJobSnapshot(
    SCOPE,
    jobSnapshot({ ...EXPECTED_JOB, state }),
    observation === "conflicted" ? "current" : observation
  );
  return observation === "conflicted" && current !== undefined
    ? Object.freeze({ ...current, observation: "conflicted" as const })
    : current;
}

function input(
  changes: Partial<JobCancellationPanelModelInput> = {}
): JobCancellationPanelModelInput {
  return {
    selectedJob: selected(),
    state: { status: "idle" },
    beginAvailable: false,
    confirmationAllowed: false,
    retryBlock: null,
    observation: undefined,
    currentApiOrigin: ATTEMPT.apiOrigin,
    currentPrincipalRef: ACTOR,
    credentialImportRunning: false,
    ...changes
  };
}

function assertFrozenGraph(value: unknown): void {
  if (value === null || typeof value !== "object") return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) assertFrozenGraph(child);
}

describe("Job-cancellation panel model", () => {
  it("projects selected-Job action priority and admits both open and closed Jobs", () => {
    expect(jobCancellationPanelModel(input({ selectedJob: undefined }))
      .selectedAction.kind).toBe("hidden");
    expect(jobCancellationPanelModel(input({
      selectedJob: selected("conflicted"),
      beginAvailable: true
    })).selectedAction).toEqual({
      kind: "conflicted",
      alertMessage: "The API returned inconsistent details for this Job. Cancellation is unavailable. Refresh the Jobs list or choose another Job. If the details still disagree, contact the service operator.",
      statusMessage: "Cancellation is unavailable while Job identity details conflict."
    });
    expect(jobCancellationPanelModel(input({ beginAvailable: true }))
      .selectedAction.kind).toBe("begin");
    expect(jobCancellationPanelModel(input({
      selectedJob: selected("current", "closed"),
      beginAvailable: true
    })).selectedAction.kind).toBe("begin");
    expect(jobCancellationPanelModel(input({ selectedJob: selected("retained") }))
      .selectedAction.kind).toBe("retained");

    const otherAttempt: JobCancellationState = {
      ...ATTEMPT,
      expectedJob: jobSnapshot({ ...EXPECTED_JOB, jobRef: OTHER_JOB }),
      jobRef: OTHER_JOB,
      status: "unconfirmed",
      message: "Unknown."
    };
    expect(jobCancellationPanelModel(input({ state: otherAttempt }))
      .selectedAction).toEqual({
        kind: "blocked-by-attempt",
        relatedJobRef: OTHER_JOB
      });
    expect(jobCancellationPanelModel(input({
      state: { ...ATTEMPT, status: "unconfirmed", message: "Unknown." }
    })).selectedAction.kind).toBe("empty");
    expect(jobCancellationPanelModel(input({ credentialImportRunning: true }))
      .selectedAction.kind).toBe("blocked-by-credential-import");
    expect(jobCancellationPanelModel(input({
      selectedJob: selected("current", "cancelled"),
      beginAvailable: false
    })).selectedAction.kind).toBe("empty");
  });

  it("projects every cancellation mode with only mode-relevant evidence", () => {
    const cases: readonly [JobCancellationState, string][] = [
      [{ status: "idle" }, "idle"],
      [{
        status: "confirming",
        intent: { scope: SCOPE, expectedJob: EXPECTED_JOB, jobRef: JOB }
      }, "confirming"],
      [{ ...ATTEMPT, status: "preparing", resume: "initial" }, "preparing"],
      [{ ...ATTEMPT, status: "preparing", resume: "unconfirmed" }, "preparing"],
      [{ ...ATTEMPT, status: "running", resume: "initial" }, "running"],
      [{ ...ATTEMPT, status: "rejected", httpStatus: 409, message: "No." },
        "rejected"],
      [{ ...ATTEMPT, status: "invalid", message: "Invalid." }, "invalid"]
    ];
    for (const [state, kind] of cases) {
      expect(jobCancellationPanelModel(input({ state })).cancellation.kind)
        .toBe(kind);
    }

    expect(jobCancellationPanelModel(input({
      state: { ...ATTEMPT, status: "preparing", resume: "unconfirmed" }
    })).cancellation).toMatchObject({
      message: `Preparing retry for ${JOB}.`,
      cancelLabel: "Cancel retry preparation"
    });
  });

  it("projects ordinary and observed-cancellation recovery with every retry block", () => {
    const state: JobCancellationState = {
      ...ATTEMPT,
      status: "unconfirmed",
      message: "Outcome unknown."
    };
    const ordinary = jobCancellationPanelModel(input({ state })).cancellation;
    expect(ordinary).toMatchObject({
      kind: "unconfirmed",
      message: "Outcome unknown.",
      retry: { kind: "ready", label: "Retry same cancellation" },
      secondary: { kind: "pause" }
    });

    const observed = jobCancellationPanelModel(input({
      state,
      observation: {
        apiOrigin: ATTEMPT.apiOrigin,
        projectRef: PROJECT,
        jobRef: JOB,
        state: "cancelled"
      }
    })).cancellation;
    expect(observed).toMatchObject({
      kind: "unconfirmed",
      message: expect.stringMatching(/already cancelled.*Retrying asks the API/),
      retry: { kind: "ready", label: "Retry same cancellation" },
      secondary: { kind: "accept-observed" }
    });

    for (const block of [
      "api-origin",
      "actor",
      "project",
      "credential-import",
      "credential-not-ready"
    ] as const) {
      const projected = jobCancellationPanelModel(input({
        state,
        retryBlock: block
      })).cancellation;
      expect(projected).toMatchObject({
        kind: "unconfirmed",
        retry: { kind: "blocked", reason: { kind: block } }
      });
    }
  });

  it("projects authoritative committed Job and stopped-recovery admission", () => {
    const committed = jobCancellationPanelModel(input({
      state: {
        ...ATTEMPT,
        status: "committed",
        httpStatus: 200,
        response: {
          schemaId: JOB_CANCELLATION_RESPONSE_SCHEMA_ID,
          job: jobSnapshot({ ...EXPECTED_JOB, state: "cancelled" })
        }
      }
    })).cancellation;
    expect(committed).toEqual({
      kind: "committed",
      jobRef: JOB,
      state: "Cancelled",
      httpStatus: 200
    });

    const stopped: JobCancellationState = {
      ...ATTEMPT,
      status: "not-tracked",
      message: "Paused."
    };
    expect(jobCancellationPanelModel(input({ state: stopped })).cancellation)
      .toMatchObject({ kind: "not-tracked", resume: { kind: "ready" } });
    expect(jobCancellationPanelModel(input({
      state: stopped,
      credentialImportRunning: true
    })).cancellation).toMatchObject({
      kind: "not-tracked",
      resume: {
        kind: "blocked",
        restoreApiOrigin: null,
        restoreActorRef: null,
        addingUser: true
      }
    });
    expect(jobCancellationPanelModel(input({
      state: stopped,
      currentApiOrigin: "https://other.example.test",
      currentPrincipalRef: principalRef("principal:other"),
      credentialImportRunning: true
    })).cancellation).toMatchObject({
      kind: "not-tracked",
      resume: {
        kind: "blocked",
        restoreApiOrigin: ATTEMPT.apiOrigin,
        restoreActorRef: ACTOR,
        addingUser: true
      }
    });
  });

  it("returns a detached, deeply frozen presentation graph", () => {
    const source = input({
      state: { ...ATTEMPT, status: "unconfirmed", message: "Unknown." }
    });
    const projected = jobCancellationPanelModel(source);
    assertFrozenGraph(projected);
    const identities = new Set<unknown>([
      source.selectedJob,
      source.selectedJob?.target,
      source.selectedJob?.snapshot,
      source.state,
      source.observation
    ]);
    const forbidden = new Set([
      "scope", "target", "intent", "response", "attempt", "expectedJob",
      "credentialRevision", "selectedJob", "snapshot", "state", "signingKey"
    ]);
    function inspect(value: unknown): void {
      if (value === null || typeof value !== "object") return;
      expect(identities.has(value)).toBe(false);
      for (const [key, child] of Object.entries(value)) {
        expect(forbidden.has(key)).toBe(false);
        inspect(child);
      }
    }
    inspect(projected);
  });
});
