import { describe, expect, it } from "vitest";

import * as controller from "../../../src/features/workspace/job-cancellation-controller";
import * as workflow from "../../../src/features/workspace/job-cancellation-workflow";

const WORKFLOW_FUNCTIONS = [
  "acceptCancelledJobWithoutReceipt",
  "beginJobCancellationConfirmation",
  "cancelJobCancellationPreparation",
  "clearJobCancellationFeedbackOutsideScope",
  "dismissJobCancellationConfirmation",
  "jobCancellationActorMatches",
  "jobCancellationAttempt",
  "jobCancellationCanBeginConfirmation",
  "jobCancellationHasTabLocalRecovery",
  "jobCancellationIsRetry",
  "jobCancellationLifecycleIsCancelled",
  "jobCancellationLocksCredential",
  "jobCancellationLocksProjectScope",
  "jobCancellationProjectScope",
  "jobCancellationRetryBlock",
  "markJobCancellationRunning",
  "prepareJobCancellation",
  "reconcileStoppedJobCancellation",
  "recordJobCancellationPortFailure",
  "recordJobCancellationPreparationFailure",
  "recordJobCancellationResult",
  "resetJobCancellationForContextChange",
  "resumeTrackingJobCancellation",
  "sameJobCancellationAttempt",
  "stopTrackingJobCancellation",
  "stopWaitingForJobCancellation"
] as const satisfies readonly (keyof typeof workflow & keyof typeof controller)[];

describe("Job-cancellation workflow compatibility facade", () => {
  it.each(WORKFLOW_FUNCTIONS)(
    "re-exports %s from the controller owner",
    (name) => {
      expect(workflow[name]).toBe(controller[name]);
    }
  );
});
