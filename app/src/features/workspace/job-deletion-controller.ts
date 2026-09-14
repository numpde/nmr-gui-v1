import type { JobRef } from "../../api/job-ref";
import type { ProjectRequestScope } from "./project-request-scope";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";
import {
  createPublishedStateController
} from "../../ui/published-state-controller";
import {
  deletionAttempt,
  type JobDeletionAttempt,
  type JobDeletionPreparing,
  type JobDeletionRunning,
  type JobDeletionState,
  type JobDeletionUnconfirmed
} from "./job-deletion-state";

export * from "./job-deletion-state";

export type JobDeletionSettlement =
  | Readonly<{ status: "committed" }>
  | Readonly<{ status: "rejected"; httpStatus: number; summary: string }>
  | Readonly<{ status: "unconfirmed"; message: string }>;

export type JobDeletionController = Readonly<{
  read: () => JobDeletionState;
  subscribe: (listener: () => void) => () => void;
  admit: (
    scope: ProjectRequestScope,
    jobRef: JobRef
  ) => JobDeletionPreparing | undefined;
  markRunning: (
    candidate: JobDeletionPreparing
  ) => JobDeletionRunning | undefined;
  recordPreparationFailure: (
    candidate: JobDeletionPreparing,
    message: string
  ) => JobDeletionState | undefined;
  recordResult: (
    candidate: JobDeletionRunning,
    settlement: JobDeletionSettlement
  ) => JobDeletionState | undefined;
  recordPortFailure: (
    candidate: JobDeletionRunning,
    message: string
  ) => JobDeletionUnconfirmed | undefined;
  stopWaiting: (
    candidate: JobDeletionRunning
  ) => JobDeletionUnconfirmed | undefined;
  cancelPreparation: (
    candidate: JobDeletionPreparing
  ) => JobDeletionState | undefined;
  retryPreparation: (
    candidate: JobDeletionUnconfirmed,
    scope: ProjectRequestScope
  ) => JobDeletionPreparing | undefined;
  discardRecovery: (
    candidate: JobDeletionUnconfirmed
  ) => JobDeletionState | undefined;
  resetForContext: (
    reason: "credential-change" | "origin-change"
  ) => JobDeletionState;
  clearFeedbackOutsideScope: (
    scope: JobRequestScope | undefined
  ) => JobDeletionState;
  reset: () => JobDeletionState;
}>;

function attemptFrom(scope: ProjectRequestScope, jobRef: JobRef): JobDeletionAttempt {
  return Object.freeze({
    actorRef: scope.principalRef,
    apiOrigin: scope.apiOrigin,
    credentialRevision: scope.credentialRevision,
    projectRef: scope.projectRef,
    jobRef
  });
}

export function createJobDeletionController(
  initial: JobDeletionState = { status: "idle" }
): JobDeletionController {
  const state = createPublishedStateController(initial);
  const revise = <Result extends JobDeletionState>(
    change: (current: JobDeletionState) => Result | undefined
  ): Result | undefined => {
    let result: Result | undefined;
    state.revise((current) => {
      const next = change(current);
      if (next === undefined) return current;
      result = next;
      return next;
    });
    return result;
  };

  const admit = (scope: ProjectRequestScope, jobRef: JobRef) =>
    revise((current) => {
      if (
        current.status !== "idle" &&
        current.status !== "invalid" &&
        current.status !== "rejected"
      ) return undefined;
      return {
        ...attemptFrom(scope, jobRef),
        status: "preparing" as const,
        resume: "initial" as const
      };
    });

  const markRunning = (candidate: JobDeletionPreparing) => revise((current) =>
    current.status === "preparing" && current === candidate
      ? { ...deletionAttempt(current), status: "running", resume: current.resume }
      : undefined);

  const recordPreparationFailure = (
    candidate: JobDeletionPreparing,
    message: string
  ) => revise((current) => {
    if (current !== candidate || current.status !== "preparing") {
      return undefined;
    }
    if (current.resume === "unconfirmed") {
      return {
        ...deletionAttempt(current),
        status: "unconfirmed" as const,
        message: `${message} The earlier deletion remains unconfirmed.`
      };
    }
    return {
      ...deletionAttempt(current),
      status: "invalid" as const,
      message
    };
  });

  const recordResult = (
    candidate: JobDeletionRunning,
    settlement: JobDeletionSettlement
  ) => revise((current) => {
    if (current.status !== "running" || current !== candidate) return undefined;
    if (settlement.status === "committed") {
      return { ...deletionAttempt(current), status: "committed" as const };
    }
    if (current.resume === "unconfirmed") {
      const retryOutcome = settlement.status === "rejected"
        ? `The retry was rejected (${settlement.httpStatus}): ${settlement.summary}`
        : `The retry also returned an unconfirmed outcome. ${settlement.message}`;
      return {
        ...deletionAttempt(current),
        status: "unconfirmed" as const,
        message: `The earlier deletion remains unconfirmed. ${retryOutcome}`
      };
    }
    if (settlement.status === "rejected") {
      return {
        ...deletionAttempt(current),
        status: "rejected" as const,
        message: `Job was not deleted (${settlement.httpStatus}): ${settlement.summary}`
      };
    }
    return {
      ...deletionAttempt(current),
      status: "unconfirmed" as const,
      message: settlement.message
    };
  });

  const stopWaiting = (candidate: JobDeletionRunning) => revise((current) =>
    current.status === "running" && current === candidate
      ? { ...deletionAttempt(current), status: "unconfirmed", message: "Stopped waiting. The Job deletion may already have committed. Retry the same deletion to resolve it." }
      : undefined);

  const cancelPreparation = (candidate: JobDeletionPreparing) =>
    revise((current) => {
      if (current.status !== "preparing" || current !== candidate) {
        return undefined;
      }
      if (current.resume === "initial") return { status: "idle" };
      return {
        ...deletionAttempt(current),
        status: "unconfirmed",
        message: "The earlier deletion remains unconfirmed. Retry preparation was cancelled before a request was sent."
      };
    });

  const retryPreparation = (candidate: JobDeletionUnconfirmed, scope: ProjectRequestScope) => revise((current) =>
    current.status === "unconfirmed" && current === candidate &&
      scope.apiOrigin === current.apiOrigin && scope.principalRef === current.actorRef && scope.projectRef === current.projectRef
      ? { ...deletionAttempt(current), credentialRevision: scope.credentialRevision, status: "preparing", resume: "unconfirmed" }
      : undefined);

  const discardRecovery = (candidate: JobDeletionUnconfirmed) =>
    revise((current) => current === candidate ? { status: "idle" } : undefined);

  const resetForContext = (
    reason: "credential-change" | "origin-change"
  ) => {
    const current = state.read();
    if (current.status === "unconfirmed") return current;
    if (current.status === "running") {
      return revise((candidate) => candidate === current
        ? {
            ...deletionAttempt(current),
            status: "unconfirmed" as const,
            message: reason === "origin-change"
              ? "The Job may have been deleted before the API origin changed."
              : "The Job may have been deleted before the signing credential changed."
          }
        : undefined) ?? current;
    }
    if (current.status === "preparing") {
      return cancelPreparation(current) ?? current;
    }
    return reset();
  };

  const clearFeedbackOutsideScope = (
    scope: JobRequestScope | undefined
  ) => {
    const current = state.read();
    if (
      current.status === "idle" ||
      current.status === "preparing" ||
      current.status === "running" ||
      current.status === "unconfirmed"
    ) return current;
    return scope !== undefined && sameJobRequestScope(
      scope,
      {
        apiOrigin: current.apiOrigin,
        credentialRevision: current.credentialRevision,
        principalRef: current.actorRef,
        projectRef: current.projectRef,
        jobRef: current.jobRef
      }
    ) ? current : reset();
  };

  const reset = () => {
    const next = Object.freeze({ status: "idle" as const });
    state.publish(next);
    return next;
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    admit,
    markRunning,
    recordPreparationFailure,
    recordResult,
    recordPortFailure: (candidate, message) => revise((current) =>
      current.status === "running" && current === candidate
        ? { ...deletionAttempt(current), status: "unconfirmed", message }
        : undefined),
    stopWaiting,
    cancelPreparation,
    retryPreparation,
    discardRecovery,
    resetForContext,
    clearFeedbackOutsideScope,
    reset
  });
}
