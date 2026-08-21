/** Binds shared Job workflow state and commands to their existing panels. */
import type { JobCreatePanelProps } from "./JobCreatePanel";
import {
  jobCreatePanelModel,
  jobCreateStartView
} from "./job-create-panel-model";
import type { SelectedJobDetailsPanelProps } from "./SelectedJobDetailsPanel";
import {
  selectedJobDetailsPanelModel,
  type SelectedJobDetailsPanelModel
} from "./selected-job-details-panel-model";
import type { WorkspaceViewProps } from "./workspace-view";

export function jobCreatePanelProps({
  snapshot,
  commands
}: WorkspaceViewProps): JobCreatePanelProps {
  const workflow = snapshot.jobCreate.workflow;
  return {
    model: jobCreatePanelModel({
      ...snapshot.jobCreate,
      selectedProjectRef: snapshot.projectScope.selectedProjectRef,
      currentProjectRef:
        snapshot.projectScope.currentScope?.projectRef ?? null,
      start: jobCreateStartView(snapshot.jobCreate.start)
    }),
    actions: {
      onDescriptionChange: (value) => {
        if (workflow.tag === "editing" || workflow.tag === "rejected") {
          commands.jobCreate.editDescription(workflow, value);
        }
      },
      onSpecificationChange: (value) => {
        if (workflow.tag === "editing" || workflow.tag === "rejected") {
          commands.jobCreate.editSpecification(workflow, value);
        }
      },
      onRetrySameSubmission: () => {
        if (workflow.tag === "rejected" || workflow.tag === "unconfirmed") {
          commands.jobCreate.retry(workflow);
        }
      },
      onCancelPreparation: () => {
        if (workflow.tag === "signing") {
          commands.jobCreate.cancelPreparation(workflow);
        }
      },
      onStopWaiting: () => {
        if (workflow.tag === "awaiting-confirmation") {
          commands.jobCreate.stopWaiting(workflow);
        }
      },
      onStartNewSubmission: () => {
        if (workflow.tag === "committed") {
          commands.jobCreate.startNew(workflow);
        }
      },
      onOpenCreatedJob: () => {
        if (workflow.tag === "committed") {
          return commands.jobCreate.openCommitted(workflow);
        }
        return false;
      },
      onSubmit: () => {
        if (workflow.tag === "editing") commands.jobCreate.submit(workflow);
      }
    }
  };
}

export function selectedJobDetailsPanelProps({
  snapshot,
  commands
}: WorkspaceViewProps): SelectedJobDetailsPanelProps {
  const selectedJob = snapshot.jobScoped.selectedJob;
  return {
    model: selectedJobDetailsModel(snapshot),
    actions: {
      onSaveDescription: (value) => {
        const update = snapshot.jobScoped.descriptionUpdate;
        if (
          selectedJob !== undefined &&
          (update.status === "idle" || update.status === "saved" ||
            update.status === "observed" || update.status === "invalid" ||
            update.status === "unconfirmed")
        ) {
          commands.selectedJob.saveDescription(selectedJob, update, value);
        }
      },
      onCancelDescriptionPreparation: () => {
        const update = snapshot.jobScoped.descriptionUpdate;
        if (update.status === "preparing") {
          commands.selectedJob.cancelPreparation(update);
        }
      },
      onPauseDescriptionRecovery: () => {
        const update = snapshot.jobScoped.descriptionUpdate;
        if (update.status === "unconfirmed") {
          commands.selectedJob.pauseRecovery(update);
        }
      },
      onResumeDescriptionRecovery: () => {
        const update = snapshot.jobScoped.descriptionUpdate;
        if (update.status === "not-tracked") {
          commands.selectedJob.resumeRecovery(update);
        }
      },
      onDiscardDescriptionRecovery: () => {
        const update = snapshot.jobScoped.descriptionUpdate;
        if (update.status === "not-tracked") {
          commands.selectedJob.discardRecovery(update);
        }
      },
      onReadSpecification: () => {
        if (selectedJob !== undefined) {
          commands.selectedJob.readSpecification(selectedJob);
        }
      }
    }
  };
}

function selectedJobDetailsModel(
  snapshot: WorkspaceViewProps["snapshot"]
): SelectedJobDetailsPanelModel {
  return selectedJobDetailsPanelModel({
    selectedJob: snapshot.jobScoped.selectedJob,
    detailRead: snapshot.jobScoped.selectedJobRead,
    descriptionUpdate: snapshot.jobScoped.descriptionUpdate,
    descriptionTarget: snapshot.jobScoped.descriptionTarget,
    descriptionUpdateBlocked: snapshot.jobScoped.descriptionUpdateBlocked
  });
}
