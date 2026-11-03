import type { JobListItem } from "../../api/job-list";
import type { AutomaticEffectChain } from "./automatic-effect-chain";
import { selectedJobLoadEffect } from "./coordinators/selected-job-load-coordinator";
import type { JobReadSuccess } from "../../api/job-read";
import type { JobRef } from "../../api/job-ref";
import type { JobCreateWorkflow } from "./job-create-workflow";
import type { JobCancellationConsequence } from "./coordinators/job-cancellation-coordinator";
import {
  jobDeletionProjectScope,
  type JobDeletionState
} from "./job-deletion-state";
import type { JobListReadSettlement } from "./coordinators/job-list-read-coordinator";
import type {
  JobDirectoryController,
  JobDirectorySelectionChange
} from "./job-directory-controller";
import type {
  JobDescriptionUpdateController
} from "./job-description-update-controller";
import type {
  JobDescriptionUpdateState,
  JobDescriptionUpdateTarget
} from "./job-description-update-state";
import {
  jobListRequestScope,
  jobListResponseForScope,
  type JobListState
} from "./job-list-state";
import {
  jobRequestScope,
  jobSelectionTarget,
  sameJobSelectionTarget,
  type JobSelectionTarget,
  type JobRequestScope
} from "./job-request-scope";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import { selectJobRead } from "./selected-job-state";
import {
  planSelectedJobChange,
  type WorkspaceContextTransitionPlan
} from "./workspace-context-transition";

export type JobDirectoryConsequenceExecutor = Readonly<{
  applySelectionChange: (change: JobDirectorySelectionChange, chain?: AutomaticEffectChain) => void;
  applyCommittedJobSelection: (
    committed: Extract<JobCreateWorkflow, { tag: "committed" }>,
    response: JobReadSuccess,
    expectedScope: ProjectRequestScope,
    expectedSelection: JobSelectionTarget | undefined
  ) => CommittedJobSelectionOutcome;
  applyVerifiedJobSnapshot: (
    scope: JobRequestScope,
    snapshot: JobListItem
  ) => void;
  applyCancellationConsequence: (
    consequence: JobCancellationConsequence
  ) => void;
  applyCommittedDeletion: (
    committed: Extract<JobDeletionState, { status: "committed" }>
  ) => void;
  applyJobListSettlement: (consequence: JobListReadSettlement, chain?: AutomaticEffectChain) => void;
}>;

export type CommittedJobSelectionOutcome =
  | Readonly<{ kind: "applied"; target: JobSelectionTarget }>
  | "selection-changed"
  | "unavailable-or-conflicted";

export type JobDirectoryConsequenceExecutorPorts = Readonly<{
  controller: Pick<
    JobDirectoryController,
    | "mergeJobSnapshot"
    | "removeJob"
    | "recordCreatedJob"
    | "selectCandidate"
    | "selectSoleCompleteJob"
  >;
  descriptionUpdateController: Pick<
    JobDescriptionUpdateController,
    "reconcileObservation"
  >;
  cancellationController: Pick<
    import("./job-cancellation-controller").JobCancellationController,
    "reconcileListObservation"
  >;
  stateUpdateController: Readonly<{
    observe: (
      scope: JobRequestScope,
      snapshot: JobListItem
    ) => unknown;
  }>;
  readCurrentProjectScope: () => ProjectRequestScope | undefined;
  readSelectedJobState: () => JobDirectorySelectionChange["current"];
  readSelectedJobTarget: () => JobSelectionTarget | undefined;
  jobSelectionChangeAllowed: () => boolean;
  readJobCreate: () => JobCreateWorkflow;
  readJobList: () => JobListState;
  readJobDescriptionUpdate: () => JobDescriptionUpdateState;
  cancelJobList: () => void;
  captureJobListCancellation: () => () => void;
  retainCreatedJobs: boolean;
  executeContextTransition: (plan: WorkspaceContextTransitionPlan, chain?: AutomaticEffectChain) => void;
}>;

/** Apply accepted Job-directory changes before their workspace transition. */
export function createJobDirectoryConsequenceExecutor(
  ports: JobDirectoryConsequenceExecutorPorts
): JobDirectoryConsequenceExecutor {
  function applySelectionChange(change: JobDirectorySelectionChange, chain?: AutomaticEffectChain): void {
    if (chain !== undefined && !chain.scopeIsCurrent()) return;
    if (chain !== undefined && change.enteredConflict && ports.readSelectedJobState() !== change.current) return;
    let activeChain = chain;
    if (chain !== undefined && (change.targetChanged || change.enteredConflict || change.detailReadInvalidated)) {
      const expected = change.current?.target ?? change.detailCandidate?.target;
      const targetIsCurrent = () => {
        const actual = ports.readSelectedJobTarget();
        return actual === expected;
      };
      if (!targetIsCurrent()) return;
      activeChain = chain.narrow(targetIsCurrent);
    }
    const plan = planSelectedJobChange({
      targetChanged: change.targetChanged,
      enteredConflict: change.enteredConflict,
      detailReadInvalidated: change.detailReadInvalidated,
      detailCandidate: change.detailCandidate
    });
    if (activeChain !== undefined) {
      const load = plan.followUps.find(followUp => followUp.kind === "load-selected-job");
      if (load?.kind === "load-selected-job") {
        const selected = ports.readSelectedJobTarget();
        const consequenceTarget = load.candidate?.target ?? change.current?.target;
        if (consequenceTarget !== undefined && (selected === undefined || !sameJobSelectionTarget(consequenceTarget, selected))) return;
        if (change.targetChanged && change.current === undefined && selected !== undefined) return;
        if (selected !== undefined) {
          const dispatch = change.targetChanged ? activeChain.dispatchRequired : activeChain.dispatch;
          const admitted = dispatch(selectedJobLoadEffect(jobRequestScope(selected.scope, selected.selection), load.candidate),
            child => ports.executeContextTransition(plan, child));
          if (!admitted && activeChain.scopeIsCurrent() && (change.targetChanged || change.enteredConflict)) {
            ports.executeContextTransition({ ...plan, followUps: plan.followUps.filter(followUp => followUp !== load) }, activeChain);
          }
          return;
        }
      }
    }
    ports.executeContextTransition(plan, activeChain);
  }

  /** Reconcile accepted mutation facts and retire a superseded list lease without cancelling reentrant work. */
  function applyVerifiedJobSnapshot(
    scope: JobRequestScope,
    snapshot: JobListItem
  ): void {
    const previous = ports.readJobList();
    const cancelPrevious = previous.status === "running" && sameProjectRequestScope(previous, scope)
      ? ports.captureJobListCancellation() : undefined;
    try {
      applySelectionChange(ports.controller.mergeJobSnapshot(scope, snapshot));
      ports.stateUpdateController.observe(scope, snapshot);
    } finally {
      // Publication can start a newer read or throw; retire only the superseded lease.
      if (cancelPrevious !== undefined && ports.readJobList() !== previous) cancelPrevious();
    }
  }

  function applyCommittedJobSelection(
    committed: Extract<JobCreateWorkflow, { tag: "committed" }>,
    response: JobReadSuccess,
    expectedScope: ProjectRequestScope,
    expectedSelection: JobSelectionTarget | undefined
  ): CommittedJobSelectionOutcome {
    if (ports.readJobCreate() !== committed) {
      return "unavailable-or-conflicted";
    }
    const currentSelection = ports.readSelectedJobTarget();
    const selectionChanged = !ports.jobSelectionChangeAllowed() || (
      currentSelection === undefined
        ? expectedSelection !== undefined
        : expectedSelection === undefined ||
          !sameJobSelectionTarget(currentSelection, expectedSelection)
    );
    const scope = ports.readCurrentProjectScope();
    if (
      scope === undefined ||
      !sameProjectRequestScope(scope, expectedScope) ||
      response.job.projectRef !== expectedScope.projectRef
    ) {
      return "unavailable-or-conflicted";
    }
    const selected = selectJobRead(
      jobSelectionTarget(expectedScope, response.job.jobRef),
      response
    );
    if (selected === undefined) return "unavailable-or-conflicted";
    if (selectionChanged && !ports.retainCreatedJobs) {
      return "selection-changed";
    }
    if (!ports.retainCreatedJobs) ports.cancelJobList();
    const change = ports.retainCreatedJobs
      ? ports.controller.recordCreatedJob(
          expectedScope,
          selected,
          selectionChanged ? "preserve" : "select"
        )
      : ports.controller.selectCandidate(selected, {
          resetList: ports.readJobList().status === "running"
        });
    if (change === undefined) return "unavailable-or-conflicted";
    if (selectionChanged) return "selection-changed";
    applySelectionChange(change);
    return change.current !== undefined &&
      change.current.observation !== "conflicted" &&
      change.current.target.selection === response.job.jobRef &&
      change.current.specification !== undefined
      ? { kind: "applied", target: change.current.target }
      : "unavailable-or-conflicted";
  }

  function applyCancellationConsequence(
    consequence: JobCancellationConsequence
  ): void {
    if (consequence.kind !== "merge-job-snapshot") return;
    if (shouldCancelJobList(consequence.scope, consequence.snapshot.jobRef)) {
      ports.cancelJobList();
    }
    applySelectionChange(ports.controller.mergeJobSnapshot(
      consequence.scope,
      consequence.snapshot
    ));
    ports.stateUpdateController.observe(
      jobRequestScope(consequence.scope, consequence.snapshot.jobRef),
      consequence.snapshot
    );
  }

  function shouldCancelJobList(
    scope: ProjectRequestScope,
    jobRef: JobRef
  ): boolean {
    const currentList = ports.readJobList();
    const currentListScope = jobListRequestScope(currentList);
    return (
      currentListScope !== undefined &&
      sameProjectRequestScope(currentListScope, scope) &&
      (!ports.retainCreatedJobs ||
        (jobListResponseForScope(currentList, scope)?.jobs.some(
          (job) => job.jobRef === jobRef
        ) ?? false))
    );
  }

  function applyCommittedDeletion(
    committed: Extract<JobDeletionState, { status: "committed" }>
  ): void {
    const scope = jobDeletionProjectScope(committed);
    if (shouldCancelJobList(scope, committed.jobRef)) ports.cancelJobList();
    applySelectionChange(
      ports.controller.removeJob(scope, committed.jobRef)
    );
  }

  function applyJobListSettlement({
    scope,
    settlement
  }: JobListReadSettlement, chain?: AutomaticEffectChain): void {
    if (chain !== undefined && !chain.scopeIsCurrent()) return;
    applySelectionChange(settlement.selection, chain);
    if (chain !== undefined && !chain.scopeIsCurrent()) return;
    if (ports.readJobList().status !== "success") return;

    const observedJobs = settlement.observedJobs;
    const descriptionUpdate = ports.readJobDescriptionUpdate();
    if (
      descriptionUpdate.status === "saved" ||
      descriptionUpdate.status === "unconfirmed"
    ) {
      const observedJob = observedJobs.find(
        (job) => job.jobRef === descriptionUpdate.jobRef
      );
      if (observedJob !== undefined) {
        ports.descriptionUpdateController.reconcileObservation(
          descriptionUpdate,
          observationScope(scope, observedJob.jobRef),
          observedJob.description
        );
        if (chain !== undefined && !chain.scopeIsCurrent()) return;
      }
    }

    ports.cancellationController.reconcileListObservation(
      scope,
      observedJobs,
      settlement.fullRefreshComplete
    );
    if (chain !== undefined && !chain.scopeIsCurrent()) return;
    for (const observedJob of observedJobs) {
      ports.stateUpdateController.observe(
        jobRequestScope(scope, observedJob.jobRef),
        observedJob
      );
      if (chain !== undefined && !chain.scopeIsCurrent()) return;
    }
    const soleSelection = ports.controller.selectSoleCompleteJob();
    if (soleSelection !== undefined) applySelectionChange(soleSelection, chain);
  }

  return Object.freeze({
    applySelectionChange,
    applyCommittedJobSelection,
    applyVerifiedJobSnapshot,
    applyCancellationConsequence,
    applyCommittedDeletion,
    applyJobListSettlement
  });
}

function observationScope(
  scope: ProjectRequestScope,
  jobRef: JobRef
): JobDescriptionUpdateTarget {
  return {
    apiOrigin: scope.apiOrigin,
    actorRef: scope.principalRef,
    projectRef: scope.projectRef,
    jobRef
  };
}
