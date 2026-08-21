import type { JobSnapshot } from "../../api/job-snapshot";
import type { JobAdmissionState } from "../../api/job-state";
import { createPublishedStateController } from "../../ui/published-state-controller";
import type { JobRequestScope } from "./job-request-scope";
import {
  beginJobStateUpdate,
  failJobStateUpdatePreparation,
  handOffJobStateUpdate,
  observeJobStateUpdate,
  recordJobStateUpdateResult,
  resetJobStateUpdateForContext,
  stopWaitingForJobStateUpdate,
  type JobStateUpdateDismissible,
  type JobStateUpdatePreparing,
  type JobStateUpdateRunning,
  type JobStateUpdateState
} from "./job-state-update-workflow";

export type JobStateUpdateController = ReturnType<typeof createJobStateUpdateController>;

export function createJobStateUpdateController(
  initial: JobStateUpdateState = { status: "idle" }
) {
  const state = createPublishedStateController(initial);
  const transition = <Result extends JobStateUpdateState>(
    operation: (current: JobStateUpdateState) => Result | undefined
  ): Result | undefined => {
    let result: Result | undefined;
    state.revise((current) => {
      result = operation(current);
      return result ?? current;
    });
    return result;
  };
  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    begin: (
      scope: JobRequestScope,
      expectedJob: JobSnapshot,
      desiredState: JobAdmissionState
    ) => transition((current) =>
      beginJobStateUpdate(current, scope, expectedJob, desiredState)
    ),
    handOff: (candidate: JobStateUpdatePreparing) =>
      transition((current) => handOffJobStateUpdate(current, candidate)),
    failPreparation: (candidate: JobStateUpdatePreparing, message: string) =>
      transition((current) =>
        failJobStateUpdatePreparation(current, candidate, message)
      ),
    settle: (
      candidate: JobStateUpdateRunning,
      result: Parameters<typeof recordJobStateUpdateResult>[2]
    ) => transition((current) =>
      recordJobStateUpdateResult(current, candidate, result)
    ),
    cancelPreparation: (candidate: JobStateUpdatePreparing) =>
      transition((current) => current === candidate
        ? Object.freeze({ status: "idle" as const })
        : undefined),
    stopWaiting: (candidate: JobStateUpdateRunning, message: string) =>
      transition((current) =>
        stopWaitingForJobStateUpdate(current, candidate, message)
      ),
    observe: (scope: JobRequestScope, snapshot: JobSnapshot) =>
      transition((current) => observeJobStateUpdate(current, scope, snapshot)),
    discard: (candidate: JobStateUpdateDismissible) =>
      transition((current) => current === candidate
        ? Object.freeze({ status: "idle" as const })
        : undefined),
    resetForContext: (
      reason: Parameters<typeof resetJobStateUpdateForContext>[1]
    ) =>
      state.revise((current) => resetJobStateUpdateForContext(current, reason))
  });
}
