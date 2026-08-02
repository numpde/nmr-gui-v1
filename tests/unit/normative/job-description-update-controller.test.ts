import { describe, expect, it } from "vitest";

import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  createJobDescriptionUpdateController,
  failJobDescriptionUpdateBeforeHandoff,
  handOffJobDescriptionUpdate,
  observeJobDescriptionUpdate,
  prepareJobDescriptionUpdate,
  recordJobDescriptionUpdateSuccess,
  recordUnconfirmedJobDescriptionUpdate,
  stopTrackingJobDescriptionUpdate,
  type JobDescriptionUpdateAttempt,
  type JobDescriptionUpdateState
} from "../../../src/features/workspace/job-description-update-controller";
import * as runtimeFacade from "../../../src/features/workspace/job-description-update-runtime";
import * as workflowFacade from "../../../src/features/workspace/job-description-update-workflow";
import * as controller from "../../../src/features/workspace/job-description-update-controller";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const ATTEMPT: JobDescriptionUpdateAttempt = {
  apiOrigin: "https://api.example.test",
  actorRef: principalRef("principal:one"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("Test Job", "job:first"),
  description: requireJobDescription("Test description", "Updated description")
};

function initialPreparing() {
  return prepareJobDescriptionUpdate(ATTEMPT, null);
}

describe("Job-description update controller", () => {
  it("publishes the identity-guarded handoff lifecycle", () => {
    const update = createJobDescriptionUpdateController();
    const observed: JobDescriptionUpdateState["status"][] = [];
    update.subscribe(() => observed.push(update.read().status));

    const preparing = initialPreparing();
    update.transition(preparing);
    const running = handOffJobDescriptionUpdate(preparing);
    update.recordHandoff(preparing, running);
    const saved = recordJobDescriptionUpdateSuccess(
      running,
      ATTEMPT.description
    );
    update.recordSettled(running, saved);

    expect(update.read()).toBe(saved);
    expect(observed).toEqual(["preparing", "running", "saved"]);
  });

  it("admits running state only through the exact handoff", () => {
    const preparing = initialPreparing();
    const running = handOffJobDescriptionUpdate(preparing);
    const update = createJobDescriptionUpdateController(preparing);

    expect(() => update.transition(running)).toThrow(
      "requires an admitted request handoff"
    );
    expect(update.read()).toBe(preparing);
    expect(update.recordHandoff(preparing, running)).toBe(running);
    expect(() => update.transition({ status: "idle" })).toThrow(
      "must settle or reset"
    );
  });

  it("ignores stale pre-handoff and settlement candidates", () => {
    const preparing = initialPreparing();
    const update = createJobDescriptionUpdateController(preparing);
    const stalePreparing = prepareJobDescriptionUpdate({
      ...ATTEMPT,
      description: requireJobDescription("Other description", "Other value")
    }, null);
    const staleFailure = failJobDescriptionUpdateBeforeHandoff(
      stalePreparing,
      "No request was sent."
    );

    expect(update.endBeforeHandoff(stalePreparing, staleFailure)).toBe(
      preparing
    );

    const running = handOffJobDescriptionUpdate(preparing);
    update.recordHandoff(preparing, running);
    const staleRunning = handOffJobDescriptionUpdate(stalePreparing);
    const staleOutcome = recordUnconfirmedJobDescriptionUpdate(
      staleRunning,
      "Unknown outcome."
    );
    expect(update.recordSettled(staleRunning, staleOutcome)).toBe(running);
    expect(update.read()).toBe(running);
  });

  it("retains uncertainty when active context resets", () => {
    const preparing = initialPreparing();
    const running = handOffJobDescriptionUpdate(preparing);
    const update = createJobDescriptionUpdateController(preparing);
    update.recordHandoff(preparing, running);

    expect(update.resetForContext("origin-change")).toMatchObject({
      status: "unconfirmed",
      ...ATTEMPT
    });
  });

  it("reconciles only the current observable candidate", () => {
    const running = handOffJobDescriptionUpdate(initialPreparing());
    const unconfirmed = recordUnconfirmedJobDescriptionUpdate(
      running,
      "Unknown outcome."
    );
    const observed = observeJobDescriptionUpdate(
      unconfirmed,
      {
        apiOrigin: ATTEMPT.apiOrigin,
        actorRef: ATTEMPT.actorRef,
        projectRef: ATTEMPT.projectRef,
        jobRef: ATTEMPT.jobRef
      },
      ATTEMPT.description
    );
    const update = createJobDescriptionUpdateController(unconfirmed);

    expect(update.reconcileObservation(unconfirmed, observed)).toBe(observed);
    update.transition(unconfirmed);
    const other = {
      status: "saved" as const,
      jobRef: ATTEMPT.jobRef,
      description: ATTEMPT.description
    };
    expect(update.reconcileObservation(other, observed)).toBe(unconfirmed);
  });

  it("discards only the current stopped recovery", () => {
    const running = handOffJobDescriptionUpdate(initialPreparing());
    const unconfirmed = recordUnconfirmedJobDescriptionUpdate(
      running,
      "Unknown outcome."
    );
    const stopped = stopTrackingJobDescriptionUpdate(unconfirmed);
    const update = createJobDescriptionUpdateController(stopped);

    const stale = stopTrackingJobDescriptionUpdate({
      ...unconfirmed,
      message: "Different recovery."
    });
    expect(update.discardRecovery(stale)).toBe(stopped);
    expect(update.discardRecovery(stopped)).toEqual({ status: "idle" });
  });

  it("keeps historical workflow and runtime imports as exact facades", () => {
    const workflowFunctions = [
      "cancelJobDescriptionUpdatePreparation",
      "discardJobDescriptionUpdateRecovery",
      "failJobDescriptionUpdateBeforeHandoff",
      "handOffJobDescriptionUpdate",
      "jobDescriptionUpdateHasTabLocalRecovery",
      "jobDescriptionUpdateLocksContext",
      "jobDescriptionUpdateMatchesTarget",
      "jobDescriptionUpdateNeedsResolution",
      "observeJobDescriptionUpdate",
      "prepareJobDescriptionUpdate",
      "recordJobDescriptionUpdateRejection",
      "recordJobDescriptionUpdateSuccess",
      "recordUnconfirmedJobDescriptionUpdate",
      "resetJobDescriptionUpdateForContextChange",
      "resumeTrackingJobDescriptionUpdate",
      "sameJobDescriptionUpdateAttempt",
      "stopTrackingJobDescriptionUpdate"
    ] as const;
    const runtimeFunctions = [
      "discardJobDescriptionUpdateRecoveryRuntime",
      "endJobDescriptionUpdateBeforeHandoff",
      "reconcileJobDescriptionUpdateObservation",
      "recordJobDescriptionUpdateHandoff",
      "recordJobDescriptionUpdateSettled",
      "resetJobDescriptionUpdateRuntimeForContext",
      "transitionJobDescriptionUpdateRuntime"
    ] as const;

    for (const name of workflowFunctions) {
      expect(workflowFacade[name]).toBe(controller[name]);
    }
    for (const name of runtimeFunctions) {
      expect(runtimeFacade[name]).toBe(controller[name]);
    }
  });
});
