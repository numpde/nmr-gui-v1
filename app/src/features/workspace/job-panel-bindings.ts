/** Binds shared Job workflow state and commands to their existing panels. */
import type { JobCreatePanelProps } from "./JobCreatePanel";
import type { JobCancellationPanelProps } from "./JobCancellationPanel";
import type { JobDeletionBinding } from "./job-deletion-view";
import {
  jobCreatePanelModel,
  jobCreateStartView
} from "./job-create-panel-model";
import { jobCancellationPanelModel } from "./job-cancellation-panel-model";
import type { SelectedJobDetailsPanelProps } from "./SelectedJobDetailsPanel";
import {
  selectedJobDetailsPanelModel,
  type SelectedJobDetailsPanelModel
} from "./selected-job-details-panel-model";
import type { WorkspaceViewProps } from "./workspace-view";
import { credentialImportIsRunning } from "./credential-import-workflow";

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
      onReadCommittedJob: () => {
        if (workflow.tag === "committed") {
          return commands.jobCreate.readCommitted(workflow);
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

export function jobCancellationPanelProps({
  snapshot,
  commands
}: WorkspaceViewProps): JobCancellationPanelProps {
  const cancellation = snapshot.jobScoped.cancellation;
  const state = cancellation.state;
  const { target, ...modelInput } = cancellation;
  return {
    model: jobCancellationPanelModel({
      ...modelInput,
      selectedJob: snapshot.jobScoped.selectedJob,
      state,
      beginAvailable: target !== undefined,
      credentialImportRunning: credentialImportIsRunning(
        snapshot.identity.importWorkflow
      )
    }),
    actions: {
      onBegin: () => target === undefined
        ? false
        : commands.cancellation.begin(target),
      onKeep: () => state.status === "confirming"
        ? commands.cancellation.keep(state)
        : false,
      onConfirm: () => state.status === "confirming"
        ? commands.cancellation.confirm(state)
        : false,
      onRetry: () => state.status === "unconfirmed"
        ? commands.cancellation.retry(state)
        : false,
      onCancelPreparation: () => state.status === "preparing"
        ? commands.cancellation.cancelPreparation(state)
        : false,
      onStopWaiting: () => state.status === "running"
        ? commands.cancellation.stopWaiting(state)
        : false,
      onPauseRecovery: () => state.status === "unconfirmed"
        ? commands.cancellation.pause(state)
        : false,
      onAcceptObservedCancellation: () => state.status === "unconfirmed"
        ? commands.cancellation.acceptObserved(state)
        : false,
      onResumeRecovery: () => state.status === "not-tracked"
        ? commands.cancellation.resume(state)
        : false,
      onDiscardRecovery: () => state.status === "not-tracked"
        ? commands.cancellation.discard(state)
        : false
    }
  };
}

export function jobDeletionBinding({
  snapshot,
  commands
}: WorkspaceViewProps): JobDeletionBinding {
  return {
    state: snapshot.jobScoped.deletion,
    candidate: snapshot.jobScoped.selectedJob?.observation === "current"
      ? snapshot.jobScoped.selectedJob
      : undefined,
    actions: {
      onDelete: commands.deletion.delete,
      onRetry: commands.deletion.retry,
      onCancelPreparation: commands.deletion.cancelPreparation,
      onStopWaiting: commands.deletion.stopWaiting,
      onDiscardRecovery: commands.deletion.discardRecovery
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
