import { jobSelectionEditDisabledReason } from "./job-selection-presentation";
/** Binds shared Job workflow state and commands to the workspace view. */
import { jobSelectionEditCanBegin, jobSelectionEditIsActive } from "./job-selection-edit";
import type { JobDeletionBinding } from "./job-deletion-view";
import {
  type JobCreatePanelModel,
  jobCreatePanelModel,
  jobCreateStartView
} from "./job-create-panel-model";
import { jobCancellationPanelModel, type JobCancellationPanelModel } from "./job-cancellation-panel-model";
import {
  selectedJobDetailsPanelModel,
  type SelectedJobDetailsPanelModel
} from "./selected-job-details-panel-model";
import type { WorkspaceViewProps } from "./workspace-view";
import { credentialImportIsRunning } from "./credential-import-workflow";
import {
  scopedAnalysisKindSelectionTarget
} from "./analysis-kind-discovery-state";
import {
  analysisProviderItemsAreCompleteForScope,
  analysisProviderItemsForScope
} from "./analysis-provider-discovery-state";
import { jobProviderSelectionPanelModel, type JobProviderSelectionPanelModel } from "./job-provider-selection-panel-model";
import { jobProviderSelectionEditIsCancelable } from "./job-provider-selection-workflow";
import { selectedJobResourceSelection } from "./selected-job-state";
import type { AnalysisProviderListItem } from "../../api/analysis-provider-list";
import {
  jobStateUpdatePanelModel,
  type JobStateUpdateBinding
} from "./job-state-update-panel-model";

import type { ProviderRef } from "../../api/provider-ref";

export type JobCreatePanelActions = Readonly<{
  onDescriptionChange: (description: string) => void;
  onSpecificationChange: (specification: string) => void;
  onRetrySameSubmission: () => void;
  onCancelPreparation: () => void;
  onStopWaiting: () => void;
  onStartNewSubmission: () => void;
  onReadCommittedJob: () => boolean;
  onSubmit: () => void;
}>;

export type JobCreatePanelProps = Readonly<{
  contextChangeBlocked?: boolean;
  model: JobCreatePanelModel;
  actions: JobCreatePanelActions;
}>;

export type JobCancellationPanelActions = Readonly<{
  onBegin: () => void;
  onKeep: () => boolean;
  onConfirm: () => void;
  onRetry: () => void;
  onCancelPreparation: () => boolean;
  onStopWaiting: () => void;
  onPauseRecovery: () => void;
  onAcceptObservedCancellation: () => boolean;
  onResumeRecovery: () => void;
  onDiscardRecovery: () => boolean;
}>;

export type JobCancellationPanelProps = Readonly<{
  blocked?: boolean;
  model: JobCancellationPanelModel;
  actions: JobCancellationPanelActions;
}>;

export type SelectedJobDetailsPanelActions = Readonly<{
  onSaveDescription: (description: string) => void;
  onCancelDescriptionPreparation: () => void;
  onPauseDescriptionRecovery: () => void;
  onResumeDescriptionRecovery: () => void;
  onDiscardDescriptionRecovery: () => void;
  onReadSpecification: () => void;
}>;

export type SelectedJobDetailsPanelBinding = Readonly<{
  model: SelectedJobDetailsPanelModel;
  actions: SelectedJobDetailsPanelActions;
}>;

export type JobProviderSelectionPanelActions = Readonly<{
  onRead: () => void;
  onBeginEdit: () => void;
  onToggleProvider: (providerRef: ProviderRef, selected: boolean) => void;
  onClearDraft: () => void;
  onPreview: () => void;
  onCancelEdit: () => void;
  onConfirm: () => void;
}>;

export type JobProviderSelectionPanelBinding = Readonly<{
  model: JobProviderSelectionPanelModel;
  actions: JobProviderSelectionPanelActions;
}>;

export type JobProviderSelectionEditActions = Readonly<{
  onApplyEdit: () => void;
  onDiscardEdit: () => void;
}>;

export type JobProviderSelectionDirectory =
  | Readonly<{
      kind: "complete" | "incomplete";
      providers: readonly AnalysisProviderListItem[];
    }>
  | Readonly<{
      kind: "other-analysis";
      providers: readonly AnalysisProviderListItem[];
      jobAnalysisSelectable: boolean;
    }>;

export type JobProviderSelectionBinding = JobProviderSelectionPanelBinding &
  Readonly<{
    editActions: JobProviderSelectionEditActions;
    providerDirectory: JobProviderSelectionDirectory;
  }>;

type BeginJobProviderSelectionEdit =
  WorkspaceViewProps["commands"]["providerSelection"]["beginEdit"];

export function jobCreatePanelProps({
  snapshot,
  commands
}: WorkspaceViewProps): JobCreatePanelProps {
  const workflow = snapshot.jobCreate.workflow;
  return {
    contextChangeBlocked: jobSelectionEditIsActive(snapshot.jobScoped.providerSelection.workflow, snapshot.jobScoped.uploadSet),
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
        commands.jobCreate.activateDraft();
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
}: WorkspaceViewProps): SelectedJobDetailsPanelBinding {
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
    blocked: jobSelectionEditIsActive(snapshot.jobScoped.providerSelection.workflow, snapshot.jobScoped.uploadSet),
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

export function jobProviderSelectionPanelProps({
  snapshot,
  commands,
  beginEdit,
  beginEditAllowed: analysisAllowsEdit
}: WorkspaceViewProps & Readonly<{
  beginEdit: BeginJobProviderSelectionEdit;
  beginEditAllowed: boolean;
}>): JobProviderSelectionBinding {
  const selectedJob = snapshot.jobScoped.selectedJob;
  const beginEditAllowed = analysisAllowsEdit && jobSelectionEditCanBegin(snapshot.jobScoped);
  const mutationDisabledReason = jobSelectionEditDisabledReason(selectedJob);
  const mutationAllowed = mutationDisabledReason === undefined;
  const currentJobScope = snapshot.jobScoped.currentJobScope;
  const workflow = snapshot.jobScoped.providerSelection.workflow;
  const selectedResource = selectedJobResourceSelection(
    selectedJob,
    currentJobScope
  );
  const providerScope = snapshot.analysisProvider.currentScope;
  const directoryApplicable = providerScope !== undefined &&
    selectedJob !== undefined &&
    selectedJob.snapshot.analysisKindRef === providerScope.analysisKindRef;
  const directoryProviders = providerScope === undefined
    ? []
    : analysisProviderItemsForScope(
        snapshot.analysisProvider.state,
        providerScope
      );
  const projectScope = snapshot.projectScope.currentScope;
  const jobAnalysisSelectionTarget = selectedJob === undefined ||
      projectScope === undefined
    ? undefined
    : scopedAnalysisKindSelectionTarget(
        snapshot.projectScope.analysisKindDiscovery,
        projectScope,
        selectedJob.snapshot.analysisKindRef
      );
  const jobAnalysisSelectable = jobAnalysisSelectionTarget !== undefined &&
    !snapshot.projectScope.analysisKindSelectionDisabled;
  const providerDirectory: JobProviderSelectionDirectory =
    directoryApplicable && providerScope !== undefined
      ? {
          kind: analysisProviderItemsAreCompleteForScope(
            snapshot.analysisProvider.state,
            providerScope
          ) ? "complete" : "incomplete",
          providers: directoryProviders
        }
      : {
          kind: "other-analysis",
          providers: directoryProviders,
          jobAnalysisSelectable
        };
  const availableProviders = providerDirectory.kind === "other-analysis"
    ? []
    : providerDirectory.providers;
  return {
    providerDirectory,
    model: jobProviderSelectionPanelModel({
      state: snapshot.jobScoped.providerSelection,
      selection: selectedResource,
      availableProviders,
      mutationDisabledReason
    }),
    actions: {
      onRead: commands.providerSelection.read,
      onBeginEdit: () => {
        if (
          mutationAllowed && beginEditAllowed &&
          (
            workflow.status === "ready" || workflow.status === "committed" ||
            workflow.status === "rejected" || workflow.status === "observed"
          )
        ) beginEdit(workflow);
      },
      onToggleProvider: (providerRef, selected) => {
        if (mutationAllowed && workflow.status === "draft") {
          commands.providerSelection.toggle(workflow, providerRef, selected);
        }
      },
      onClearDraft: () => {
        if (mutationAllowed && workflow.status === "draft") {
          commands.providerSelection.clear(workflow);
        }
      },
      onPreview: () => {
        if (mutationAllowed && workflow.status === "draft") {
          commands.providerSelection.preview(workflow);
        }
      },
      onCancelEdit: () => {
        if (jobProviderSelectionEditIsCancelable(workflow)) {
          commands.providerSelection.cancel(workflow);
        }
      },
      onConfirm: () => {
        if (
          mutationAllowed &&
          (
            workflow.status === "preview-replace" ||
            workflow.status === "preview-clear"
          )
        ) commands.providerSelection.confirm(workflow);
      }
    },
    editActions: {
      onApplyEdit: () => {
        if (mutationAllowed && jobProviderSelectionEditIsCancelable(workflow)) {
          commands.providerSelection.applyEdit(workflow);
        }
      },
      onDiscardEdit: () => {
        if (jobProviderSelectionEditIsCancelable(workflow)) {
          commands.providerSelection.discardEdit(workflow);
        }
      }
    }
  };
}

export function jobDeletionBinding({
  snapshot,
  commands
}: WorkspaceViewProps): JobDeletionBinding {
  return {
    blocked: jobSelectionEditIsActive(snapshot.jobScoped.providerSelection.workflow, snapshot.jobScoped.uploadSet),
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

export function jobStateUpdateBinding({
  snapshot,
  commands
}: WorkspaceViewProps): JobStateUpdateBinding {
  const selectedJob = snapshot.jobScoped.selectedJob;
  return {
    blocked: jobSelectionEditIsActive(snapshot.jobScoped.providerSelection.workflow, snapshot.jobScoped.uploadSet),
    model: jobStateUpdatePanelModel(
      snapshot.jobScoped.stateUpdate,
      selectedJob
    ),
    actions: {
      onUpdate: commands.stateUpdate.update,
      onRefresh: commands.selectedJob.refresh,
      onCancelPreparation: commands.stateUpdate.cancelPreparation,
      onStopWaiting: commands.stateUpdate.stopWaiting,
      onDiscard: commands.stateUpdate.discard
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
