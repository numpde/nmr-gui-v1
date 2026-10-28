import type { WorkspaceRefreshResources } from "./workspace-refresh-resources";
import type { CredentialInvitationState } from "./credential-invitation";
import type { UploadDescriptionState, UploadDescriptionAttempt } from "./upload-description-state";
import type { UploadDownloadState } from "./upload-download-state";
import type { SelectedUploadState, SelectedUploadTarget } from "./selected-upload-state";
import type { UploadDeletionState, UploadDeletionTarget, UploadDeletionAttempt, UploadDeletionRecovery } from "./upload-deletion-state";
import type { JobUploadSetState, JobUploadSetEdit, JobUploadSetReady, JobUploadSetRecovery } from "./job-upload-set-state";
import type { UploadMetadata, UploadRef } from "../../api/upload-metadata";
import type { UploadTransferState, UploadTransferRecovery } from "./upload-transfer-state";
import type { UploadDirectoryState, UploadReadTarget } from "./upload-directory-state";
/** Carries derived workspace facts and narrow commands without executing effects. */
import type { ForwardRefExoticComponent, RefAttributes } from "react";


import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { JobRef } from "../../api/job-ref";
import type { JobListItem } from "../../api/job-list";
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
import type { JobCancellationTarget } from "./job-cancellation-controller";
import type {
  JobCancellationNotTracked,
  JobCancellationPreparing,
  JobCancellationRunning
} from "./job-cancellation-state";
import type { JobCancellationObservation, JobCancellationRetryBlock, JobCancellationState } from "./job-cancellation-state";
import type { JobCreateStartAdmission } from "./job-create-start-admission";
import type {
  JobCreateAwaitingWorkflow,
  JobCreateDerivationCandidate,
  JobCreateDiscardCandidate,
  JobCreateEditingWorkflow,
  JobCreateRetryDecision,
  JobCreateSigningWorkflow,
  JobCreateWorkflow
} from "./job-create-workflow";
import type {
  JobDescriptionUpdateState,
  JobDescriptionUpdateTarget
} from "./job-description-update-state";
import type { JobListState } from "./job-list-state";
import type {
  JobProviderSelectionCancelableEdit,
  JobProviderSelectionDraft,
  JobProviderSelectionPreview,
  JobProviderSelectionReadyToEdit,
  JobProviderSelectionState
} from "./job-provider-selection-workflow";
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
import type { Notification } from "../../ui/notification-queue";


type ReadyToEdit = JobProviderSelectionReadyToEdit;
type Draft = JobProviderSelectionDraft;
type Preview = JobProviderSelectionPreview;
type CancelableEdit = JobProviderSelectionCancelableEdit;
type JobCreateUserEditCandidate = Extract<JobCreateWorkflow, { tag: "editing" | "rejected" }>;
type JobCreateRetryCandidate = Extract<JobCreateWorkflow, { tag: "rejected" | "unconfirmed" }>;
type JobCreateStartNewCandidate = Extract<JobCreateWorkflow, { tag: "committed" }>;
type JobDescriptionUpdatePreparing = Extract<JobDescriptionUpdateState, { status: "preparing" }>;
type JobDescriptionUpdateStartCandidate = Extract<JobDescriptionUpdateState, { status: "idle" | "saved" | "observed" | "invalid" | "unconfirmed" }>;
type JobDescriptionUpdateUnconfirmed = Extract<JobDescriptionUpdateState, { status: "unconfirmed" }>;
type JobDescriptionUpdateNotTracked = Extract<JobDescriptionUpdateState, { status: "not-tracked" }>;
export type WorkspaceIdentitySnapshot = Readonly<{
  invitation?: CredentialInvitationState;
  contextKey: string;
  credential: SigningCredentialFacts | null;
  rememberedCredentials: readonly SigningCredentialFacts[];
  importWorkflow: CredentialImportWorkflow;
  persistence: CredentialPersistenceState;
  credentialChangeLocked: boolean;
  credentialLockedBySignedMutation: boolean;
  authenticationVerification: AuthenticationVerificationState;
}>;

export type WorkspaceIdentityCommands = Readonly<{
  activateInvitation?: () => void;
  dismissInvitation?: () => void;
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
  uploadDescription: UploadDescriptionState;
  uploadDownload: UploadDownloadState;
  selectedUpload: SelectedUploadState;
  uploads: UploadDirectoryState;
  uploadTransfer: UploadTransferState;
  uploadDeletion: UploadDeletionState;
  apiOrigin: string;
  notifications: readonly Notification[];
  identity: WorkspaceIdentitySnapshot;
  tabLocalMutationRecovery: boolean;
  signingReadiness: "credential-required" | "https-required" | "ready";
  projectScope: Readonly<{
    currentScope: ProjectRequestScope | undefined;
    projectDiscovery: ProjectDiscoveryState;
    analysisKindDiscovery: AnalysisKindDiscoveryState;
    selectedProjectRef: ProjectRef | null;
    selectedAnalysisKindRef: AnalysisKindRef | null;
    projectSelectionLocked: boolean;
    analysisKindSelectionDisabled: boolean;
    analysisKindReadDisabled: boolean;
    frozenRecoveryProjectRef: ProjectRef | null;
  }>;
  jobCreate: Readonly<{
    workflow: JobCreateWorkflow;
    retry: JobCreateRetryDecision;
    start: JobCreateStartAdmission;
  }>;
  analysisProvider: Readonly<{
    state: AnalysisProviderDiscoveryState;
    currentScope: AnalysisProviderRequestScope | undefined;
  }>;
  jobList: Readonly<{
    state: JobListState;
    items: readonly JobListItem[];
    selectionDisabled: boolean;
  }>;
  jobScoped: Readonly<{
    uploadSet: JobUploadSetState;
    manualReadStatus: SelectedJobManualReadStatus;
    selectedJob: SelectedJobState;
    selectedJobRead: SelectedJobDetailReadState;
    descriptionUpdate: JobDescriptionUpdateState;
    descriptionTarget: JobDescriptionUpdateTarget | null;
    descriptionUpdateBlocked: boolean;
    currentJobScope: JobRequestScope | undefined;
    cancellation: WorkspaceCancellationSnapshot;
    deletion: import("./job-deletion-state").JobDeletionState;
    stateUpdate: JobStateUpdateState;
    providerSelection: JobProviderSelectionState;
    executionAttempts: ExecutionAttemptListState;
    analysisResults: AnalysisResultState;
  }>;
  developerRequestHistory: readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
}>;

export type SelectedJobManualReadStatus =
  | "unavailable"
  | "automatic-loading"
  | "blocked"
  | "ready";

export type WorkspaceCancellationSnapshot = Readonly<{
  state: JobCancellationState;
  target: JobCancellationTarget | undefined;
  confirmationAllowed: boolean;
  retryBlock: JobCancellationRetryBlock | null;
  observation: JobCancellationObservation | undefined;
  currentApiOrigin: string;
  currentPrincipalRef: PrincipalRef | null;
}>;

import type { ProjectUsageController } from "./project-usage-controller";

export type WorkspaceCommands = Readonly<{
  projectUsage: Readonly<{ controller: ProjectUsageController; refresh: () => void }>;
  resources: WorkspaceRefreshResources;
  jobUploadSet: Readonly<{
    read: (job: SelectedJob) => void;
    beginEdit: (candidate: JobUploadSetReady, job: SelectedJob) => boolean;
    save: (candidate: JobUploadSetEdit, job: SelectedJob) => void;
    cancelEdit: (candidate: JobUploadSetEdit) => void;
    attach: (candidate: JobUploadSetEdit, job: SelectedJob, upload: UploadMetadata) => void;
    restore: (candidate: JobUploadSetEdit, job: SelectedJob, ref: UploadRef) => void;
    detach: (candidate: JobUploadSetEdit, job: SelectedJob, ref: UploadRef) => void;
    discardRecovery: (candidate: JobUploadSetRecovery) => void;
  }>;
  uploadDeletion: Readonly<{
    start: (target: UploadDeletionTarget) => void;
    retry: (candidate: UploadDeletionRecovery) => void;
    interrupt: (candidate: UploadDeletionAttempt) => void;
    discard: (candidate: UploadDeletionRecovery) => void;
  }>;
  uploadTransfer: Readonly<{
    start: (scope: ProjectRequestScope, file: File, description: string) => void;
    retry: (candidate: UploadTransferRecovery) => void;
    retryAfterDiagnosis: (candidate: UploadTransferRecovery) => void;
    discard: (candidate: UploadTransferRecovery) => void;
  }>;
  uploadDescription: Readonly<{
    save: (target: SelectedUploadTarget, description: string) => void;
    discard: (candidate: UploadDescriptionAttempt) => void;
    interrupt: (candidate: UploadDescriptionAttempt) => void;
  }>;
  uploadDownload: Readonly<{ start: (target: SelectedUploadTarget) => void; cancel: () => void; }>;
  selectedUpload: Readonly<{ select: (target: SelectedUploadTarget) => void; refresh: (target: SelectedUploadTarget) => void }>;
  uploads: Readonly<{ read: (target: UploadReadTarget) => void }>;
  notifications: Readonly<{
    reportIssue: (message: string) => void;
    dismiss: (notificationId: string) => void;
  }>;
  identity: WorkspaceIdentityCommands;
  projectScope: Readonly<{
    refreshProjects: () => void;
    continueProjects: () => void;
    selectProject: (projectRef: ProjectRef | null) => void;
    refreshAnalysisKinds: () => void;
    refreshAnalysisKindsPreservingProviderEdit: () => void;
    continueAnalysisKinds: () => void;
    selectAnalysisKind: (analysisKindRef: AnalysisKindRef | null) => void;
    selectAnalysisKindPreservingProviderEdit: (
      analysisKindRef: AnalysisKindRef | null
    ) => void;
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
    activateDraft: () => void;
    editDescription: (candidate: JobCreateUserEditCandidate, value: string) => void;
    editSpecification: (candidate: JobCreateUserEditCandidate, value: string) => void;
    retry: (candidate: JobCreateRetryCandidate) => void;
    cancelPreparation: (candidate: JobCreateSigningWorkflow) => void;
    stopWaiting: (candidate: JobCreateAwaitingWorkflow) => void;
    startNew: (candidate: JobCreateStartNewCandidate) => void;
    startFromSelected: (
      candidate: JobCreateDerivationCandidate,
      selected: SelectedJob
    ) => boolean;
    discardDraft: (candidate: JobCreateDiscardCandidate) => boolean;
    readCommitted: (candidate: Extract<JobCreateWorkflow, { tag: "committed" }>) => boolean;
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
    beginEdit: (candidate: ReadyToEdit) => boolean;
    beginEditForJobAnalysis: (candidate: ReadyToEdit) => boolean;
    toggle: (candidate: Draft, providerRef: ProviderRef, selected: boolean) => void;
    clear: (candidate: Draft) => void;
    preview: (candidate: Draft) => void;
    cancel: (candidate: CancelableEdit) => void;
    confirm: (candidate: Preview) => void;
    applyEdit: (candidate: CancelableEdit) => void;
    discardEdit: (candidate: CancelableEdit) => void;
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
