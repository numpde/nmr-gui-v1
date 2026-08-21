/** Carries derived workspace facts and narrow commands without executing effects. */
import type { ForwardRefExoticComponent, RefAttributes } from "react";


import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { AnalysisProviderListItem } from "../../api/analysis-provider-list";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { JobRef } from "../../api/job-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import type { ProviderRef } from "../../api/provider-ref";
import type { DeveloperRequestHistoryEntry } from "../../diagnostics/developer-request-ledger";
import type { AuthenticationVerificationState } from "./authentication-verification-state";
import type { AnalysisKindDiscoveryState } from "./analysis-kind-discovery-state";
import type { AnalysisProviderDiscoveryState } from "./analysis-provider-discovery-state";
import type { AnalysisProviderRequestScope } from "./analysis-provider-request-scope";
import type { AnalysisResultState } from "./analysis-result-state";
import type { CredentialImportWorkflow } from "./credential-import-workflow";
import type { CredentialPersistenceState } from "./credential-persistence-state";
import type { DeveloperSnapshot } from "./developer-request-evidence";
import type { ExecutionAttemptListState } from "./execution-attempt-list-state";
import type { JobCancellationTarget } from "./job-cancellation-admission";
import type {
  JobCancellationNotTracked,
  JobCancellationPreparing,
  JobCancellationRunning
} from "./job-cancellation-workflow";
import type { JobCancellationObservation, JobCancellationRetryBlock, JobCancellationState } from "./job-cancellation-state";
import type { JobCreateStartAdmission } from "./job-create-start-admission";
import type {
  JobCreateAwaitingWorkflow,
  JobCreateEditingWorkflow,
  JobCreateRetryDecision,
  JobCreateSigningWorkflow,
  JobCreateWorkflow
} from "./job-create-workflow";
import type {
  JobDescriptionUpdateState,
  JobDescriptionUpdateTarget
} from "./job-description-update-workflow";
import type { JobListRefreshAdmission } from "./job-list-refresh-admission";
import type { JobListState } from "./job-list-state";
import type { JobProviderSelectionState, JobProviderSelectionWorkflow } from "./job-provider-selection-workflow";
import type { JobRequestScope } from "./job-request-scope";
import type {
  JobStateUpdateDismissible,
  JobStateUpdatePreparing,
  JobStateUpdateRunning,
  JobStateUpdateState
} from "./job-state-update-workflow";
import type { ProjectDiscoveryState } from "./project-discovery-state";
import type { ProjectRequestScope } from "./project-request-scope";
import type {
  SelectedJob,
  SelectedJobDetailReadState,
  SelectedJobState
} from "./selected-job-state";
import type { SigningCredentialFacts } from "./signing-credential-facts";
import type { CredentialImportViewHandle } from "./credential-import-view";

type ReadyToEdit = Extract<JobProviderSelectionWorkflow, { status: "ready" | "committed" | "rejected" | "observed" }>;
type Draft = Extract<JobProviderSelectionWorkflow, { status: "draft" }>;
type Preview = Extract<JobProviderSelectionWorkflow, { status: "preview-replace" | "preview-clear" }>;
type CancelableEdit = Draft | Preview | Extract<JobProviderSelectionWorkflow, { status: "preparation-failed" }>;
type JobCreateUserEditCandidate = Extract<JobCreateWorkflow, { tag: "editing" | "rejected" }>;
type JobCreateRetryCandidate = Extract<JobCreateWorkflow, { tag: "rejected" | "unconfirmed" }>;
type JobCreateStartNewCandidate = Extract<JobCreateWorkflow, { tag: "committed" }>;
type JobDescriptionUpdatePreparing = Extract<JobDescriptionUpdateState, { status: "preparing" }>;
type JobDescriptionUpdateStartCandidate = Extract<JobDescriptionUpdateState, { status: "idle" | "saved" | "observed" | "invalid" | "unconfirmed" }>;
type JobDescriptionUpdateUnconfirmed = Extract<JobDescriptionUpdateState, { status: "unconfirmed" }>;
type JobDescriptionUpdateNotTracked = Extract<JobDescriptionUpdateState, { status: "not-tracked" }>;
export type WorkspaceIdentitySnapshot = Readonly<{
  credential: SigningCredentialFacts | null;
  rememberedCredentials: readonly SigningCredentialFacts[];
  importWorkflow: CredentialImportWorkflow;
  persistence: CredentialPersistenceState;
  credentialChangeLocked: boolean;
  credentialLockedBySignedMutation: boolean;
  authenticationVerification: AuthenticationVerificationState;
}>;

export type WorkspaceIdentityCommands = Readonly<{
  remember: () => void;
  removeSavedCopy: () => void;
  useRememberedCredential: (
    credentialId: SigningCredentialFacts["credentialId"],
    publicKeyFingerprint: SigningCredentialFacts["publicKeyFingerprint"]
  ) => boolean;
  loadProjectsForCredential: (
    credentialId: SigningCredentialFacts["credentialId"],
    publicKeyFingerprint: SigningCredentialFacts["publicKeyFingerprint"]
  ) => boolean;
  removeRememberedCredential: (
    credentialId: SigningCredentialFacts["credentialId"],
    publicKeyFingerprint: SigningCredentialFacts["publicKeyFingerprint"]
  ) => void;
  beginReplacement: () => void;
  forget: () => void;
  selectFile: (file: File | undefined) => void;
  changeDraft: (value: string) => void;
  pasteCredentialText: (value: string) => boolean;
  importDraft: () => void;
  cancelImport: () => void;
  verifyAuthentication: () => void;
}>;

export type WorkspaceSnapshot = Readonly<{
  identity: WorkspaceIdentitySnapshot;
  tabLocalMutationRecovery: boolean;
  signingReadiness: "credential-required" | "https-required" | "ready";
  projectScope: Readonly<{
    projectDiscovery: ProjectDiscoveryState;
    analysisKindDiscovery: AnalysisKindDiscoveryState;
    selectedProjectRef: ProjectRef | null;
    selectedAnalysisKindRef: AnalysisKindRef | null;
    projectSelectionLocked: boolean;
    analysisKindSelectionDisabled: boolean;
    frozenRecoveryProjectRef: ProjectRef | null;
  }>;
  jobCreate: Readonly<{
    workflow: JobCreateWorkflow;
    retry: JobCreateRetryDecision;
    start: JobCreateStartAdmission;
    selectedProjectRef: ProjectRef | null;
    currentProjectRef: ProjectRef | null;
  }>;
  analysisProvider: Readonly<{
    state: AnalysisProviderDiscoveryState;
    currentScope: AnalysisProviderRequestScope | undefined;
  }>;
  jobList: Readonly<{
    state: JobListState;
    currentScope: ProjectRequestScope | undefined;
    selectedJobRef: JobRef | null;
    selectionDisabled: boolean;
    selectedProjectRef: ProjectRef | null;
    refresh: JobListRefreshAdmission;
  }>;
  jobScoped: Readonly<{
    selectedJob: SelectedJobState;
    selectedJobRead: SelectedJobDetailReadState;
    descriptionUpdate: JobDescriptionUpdateState;
    descriptionTarget: JobDescriptionUpdateTarget | null;
    descriptionUpdateBlocked: boolean;
    currentJobScope: JobRequestScope | undefined;
    cancellation: WorkspaceCancellationSnapshot;
    deletion: import("./job-deletion-state").JobDeletionState;
    stateUpdate: JobStateUpdateState;
    providerSelection: Readonly<{
      state: JobProviderSelectionState;
      availableProviders: readonly AnalysisProviderListItem[];
    }>;
    executionAttempts: ExecutionAttemptListState;
    analysisResults: AnalysisResultState;
  }>;
  developerRequestHistory: readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
}>;

export type WorkspaceCancellationSnapshot = Readonly<{
  state: JobCancellationState;
  target: JobCancellationTarget | undefined;
  confirmationAllowed: boolean;
  retryBlock: JobCancellationRetryBlock | null;
  observation: JobCancellationObservation | undefined;
  currentApiOrigin: string;
  currentPrincipalRef: PrincipalRef | null;
}>;

export type WorkspaceCommands = Readonly<{
  identity: WorkspaceIdentityCommands;
  projectScope: Readonly<{
    refreshProjects: () => void;
    continueProjects: () => void;
    selectProject: (projectRef: ProjectRef | null) => void;
    refreshAnalysisKinds: () => void;
    continueAnalysisKinds: () => void;
    selectAnalysisKind: (analysisKindRef: AnalysisKindRef | null) => void;
  }>;
  analysisProvider: Readonly<{
    refresh: () => void;
    continue: () => void;
  }>;
  jobList: Readonly<{
    refresh: () => void;
    continue: () => void;
    select: (jobRef: JobRef) => void;
  }>;
  jobCreate: Readonly<{
    editDescription: (candidate: JobCreateUserEditCandidate, value: string) => void;
    editSpecification: (candidate: JobCreateUserEditCandidate, value: string) => void;
    retry: (candidate: JobCreateRetryCandidate) => void;
    cancelPreparation: (candidate: JobCreateSigningWorkflow) => void;
    stopWaiting: (candidate: JobCreateAwaitingWorkflow) => void;
    startNew: (candidate: JobCreateStartNewCandidate) => void;
    openCommitted: (candidate: Extract<JobCreateWorkflow, { tag: "committed" }>) => boolean;
    submit: (candidate: JobCreateEditingWorkflow) => void;
  }>;
  selectedJob: Readonly<{
    saveDescription: (selected: SelectedJob, update: JobDescriptionUpdateStartCandidate, value: string) => void;
    cancelPreparation: (candidate: JobDescriptionUpdatePreparing) => void;
    pauseRecovery: (candidate: JobDescriptionUpdateUnconfirmed) => void;
    resumeRecovery: (candidate: JobDescriptionUpdateNotTracked) => void;
    discardRecovery: (candidate: JobDescriptionUpdateNotTracked) => void;
    readSpecification: (candidate: SelectedJob) => void;
    refresh: (candidate: SelectedJob) => void;
  }>;
  stateUpdate: Readonly<{
    update: (candidate: SelectedJob) => void;
    cancelPreparation: (candidate: JobStateUpdatePreparing) => boolean;
    stopWaiting: (candidate: JobStateUpdateRunning) => boolean;
    discard: (candidate: JobStateUpdateDismissible) => boolean;
  }>;
  deletion: Readonly<{
    delete: (candidate: SelectedJob) => void;
    retry: (candidate: import("./job-deletion-state").JobDeletionUnconfirmed) => void;
    cancelPreparation: (candidate: import("./job-deletion-state").JobDeletionPreparing) => void;
    stopWaiting: (candidate: import("./job-deletion-state").JobDeletionRunning) => void;
    discardRecovery: (candidate: import("./job-deletion-state").JobDeletionUnconfirmed) => void;
  }>;
  cancellation: Readonly<{
    begin: (target: JobCancellationTarget) => boolean;
    keep: (candidate: JobCancellationState) => boolean;
    confirm: (candidate: JobCancellationState) => boolean;
    retry: (candidate: JobCancellationState) => boolean;
    cancelPreparation: (candidate: JobCancellationPreparing) => boolean;
    stopWaiting: (candidate: JobCancellationRunning) => boolean;
    pause: (candidate: JobCancellationState) => boolean;
    acceptObserved: (candidate: JobCancellationState) => boolean;
    resume: (candidate: JobCancellationState) => boolean;
    discard: (candidate: JobCancellationNotTracked) => boolean;
  }>;
  providerSelection: Readonly<{
    read: () => void;
    beginEdit: (candidate: ReadyToEdit) => void;
    toggle: (candidate: Draft, providerRef: ProviderRef, selected: boolean) => void;
    clear: (candidate: Draft) => void;
    preview: (candidate: Draft) => void;
    cancel: (candidate: CancelableEdit) => void;
    confirm: (candidate: Preview) => void;
  }>;
  executionAttempts: Readonly<{ refresh: () => void; continue: () => void }>;
  analysisResults: Readonly<{
    refresh: () => void;
    continue: () => void;
    open: (ref: AnalysisResultRef) => void;
    retryRead: () => void;
  }>;
}>;

export type WorkspaceViewProps = Readonly<{
  snapshot: WorkspaceSnapshot;
  commands: WorkspaceCommands;
}>;

export type WorkspaceView = ForwardRefExoticComponent<
  WorkspaceViewProps & RefAttributes<CredentialImportViewHandle>
>;
