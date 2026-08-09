import type { JobCancellationController } from "./job-cancellation-controller";
import type {
  JobDirectoryController,
  JobDirectorySelectionChange
} from "./job-directory-controller";
import type { JobDescriptionUpdateController } from "./job-description-update-controller";
import type { JobDescriptionUpdateState } from "./job-description-update-state";
import type { JobListState } from "./job-list-state";
import type { JobListReadSettlement } from "./coordinators/job-list-read-coordinator";

export type JobListSettlementConsequence = Readonly<{
  apply: (consequence: JobListReadSettlement) => void;
}>;

export type JobListSettlementConsequencePorts = Readonly<{
  readJobList: () => JobListState;
  readJobDescriptionUpdate: () => JobDescriptionUpdateState;
  applySelectionChange: (change: JobDirectorySelectionChange) => void;
  descriptionUpdateController: Pick<
    JobDescriptionUpdateController,
    "reconcileObservation"
  >;
  cancellationController: Pick<
    JobCancellationController,
    "reconcileListObservation"
  >;
  jobDirectoryController: Pick<
    JobDirectoryController,
    "selectSoleCompleteJob"
  >;
}>;

/** Apply cross-feature observations produced by one accepted Job-list result. */
export function createJobListSettlementConsequence(
  ports: JobListSettlementConsequencePorts
): JobListSettlementConsequence {
  function apply({ scope, settlement }: JobListReadSettlement): void {
    // Selection can change the workspace context. Every observation below must
    // therefore be admitted against state reread after that transition.
    ports.applySelectionChange(settlement.selection);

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
          {
            apiOrigin: scope.apiOrigin,
            actorRef: scope.principalRef,
            projectRef: scope.projectRef,
            jobRef: observedJob.jobRef
          },
          observedJob.description
        );
      }
    }

    ports.cancellationController.reconcileListObservation(
      scope,
      observedJobs,
      settlement.fullRefreshComplete
    );

    const soleSelection =
      ports.jobDirectoryController.selectSoleCompleteJob();
    if (soleSelection !== undefined) {
      ports.applySelectionChange(soleSelection);
    }
  }

  return Object.freeze({ apply });
}
