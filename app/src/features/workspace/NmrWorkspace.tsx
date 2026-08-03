import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef
} from "react";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";

import {
  CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES,
  ClientSigningImportError,
  clientSigningDocumentFitsByteLimit,
  type ImportedSigningCredential
} from "../../auth/client-signing-credential";
import { redactText } from "../../diagnostics/redaction";
import {
  requireRfc9421SignedRequest,
  type Rfc9421SignedRequest
} from "../../auth/rfc9421-signing";
import {
  buildAuthenticationVerificationUrl
} from "../../api/authentication-verification";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import { createApiClient } from "../../api/client";
import type { PrincipalRef } from "../../api/principal-ref";
import { assertSignedRequestApiOrigin } from "../../api/signed-fetch-transport";
import {
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
  JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
  JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
  JOB_LIST_MAX_ITEMS,
  PROJECT_LIST_MAX_ITEMS,
  requireJobCreateSpecification
} from "../../api/contract";
import { buildJobCancellationUrl } from "../../api/job-cancellation";
import {
  jobCancellationHasTabLocalRecovery,
  jobCancellationProjectScope,
  jobCancellationLocksCredential,
  jobCancellationLocksProjectScope,
  type JobCancellationPreparing,
  type JobCancellationRunning,
  type JobCancellationState
} from "./job-cancellation-workflow";
import {
  type JobCancellationContext,
  type JobCancellationTarget
} from "./job-cancellation-controller";
import { useJobCancellationController } from "./use-job-cancellation-controller";
import {
  credentialSessionRequestScope,
  type CredentialImportAttempt,
  type CredentialSessionChange,
  type AdmittedSigningCredential
} from "./credential-session-controller";
import {
  authenticationVerificationEpoch,
  authenticationVerificationStateForEpoch
} from "./authentication-verification-state";
import {
  useAuthenticationVerificationController
} from "./use-authentication-verification-controller";
import {
  useCredentialSessionController
} from "./use-credential-session-controller";
import {
  useCredentialPersistence
} from "./credential-persistence";
import {
  AuthenticationVerificationPanel
} from "./AuthenticationVerificationPanel";
import {
  SigningPanel,
  type SigningPanelFocusTarget,
  type SigningPanelHandle
} from "./SigningPanel";
import { signingPanelModel } from "./signing-panel-model";
import { signingCredentialFacts } from "./signing-credential-facts";
import {
  buildJobCreateUrl,
  buildUnsignedJobCreateBody,
  type JobCreateResult
} from "../../api/job-create";
import type { JobRef } from "../../api/job-ref";
import {
  JobDescriptionError,
  type JobDescription,
  requireJobDescription
} from "../../api/job-description";
import {
  buildJobDescriptionUpdateUrl,
  buildUnsignedJobDescriptionUpdateBody,
  type JobDescriptionUpdateResult
} from "../../api/job-description-update";
import type { ProjectRef } from "../../api/project-ref";
import type { ProviderRef } from "../../api/provider-ref";
import { RequestInputError } from "../../api/request-input-error";
import {
  buildJobListUrl,
  type JobListResult
} from "../../api/job-list";
import { buildJobReadUrl, type JobReadResult } from "../../api/job-read";
import {
  buildJobProviderSelectionReadUrl,
  type JobProviderSelectionReadResult
} from "../../api/job-provider-selection-read";
import {
  buildJobProviderSelectionUpdateUrl,
  buildUnsignedJobProviderSelectionUpdateBody
} from "../../api/job-provider-selection-update";
import { buildProjectListUrl, type ProjectListResult } from "../../api/project-list";
import {
  buildAnalysisKindListUrl,
  type AnalysisKindListResult
} from "../../api/analysis-kind-list";
import {
  buildAnalysisProviderListUrl,
  type AnalysisProviderListResult
} from "../../api/analysis-provider-list";
import {
  buildJobAnalysisResultListUrl,
  type JobAnalysisResultListResult
} from "../../api/job-analysis-result-list";
import {
  buildJobAnalysisResultReadUrl,
  type JobAnalysisResultReadResult
} from "../../api/job-analysis-result-read";
import {
  buildJobExecutionAttemptListUrl,
  type JobExecutionAttemptListResult
} from "../../api/job-execution-attempt-list";
import type { ApiRuntimeConfig } from "../../config/runtime-config";
import {
  DEVELOPER_REQUEST_HISTORY_LIMIT,
  type DeveloperRequestHistoryEntry
} from "../../diagnostics/developer-request-ledger";
import {
  problemSummary
} from "../../api/problem-response";
import {
  AnalysisResultsPanel,
  type AnalysisResultsPanelProps
} from "./AnalysisResultsPanel";
import { analysisResultsPanelModel } from "./analysis-results-panel-model";
import {
  ExecutionAttemptsPanel,
  type ExecutionAttemptsPanelProps
} from "./ExecutionAttemptsPanel";
import { executionAttemptsPanelModel } from "./execution-attempts-panel-model";
import {
  AnalysisProviderDirectoryPanel,
  type AnalysisProviderDirectoryPanelProps
} from "./AnalysisProviderDirectoryPanel";
import {
  analysisProviderDirectoryPanelModel
} from "./analysis-provider-directory-panel-model";
import {
  JobListPanel,
  type JobListPanelProps
} from "./JobListPanel";
import {
  SelectedJobDetailsPanel,
  type SelectedJobDetailsPanelProps
} from "./SelectedJobDetailsPanel";
import {
  selectedJobDetailsPanelModel
} from "./selected-job-details-panel-model";
import {
  JobCancellationPanel,
  type JobCancellationPanelProps
} from "./JobCancellationPanel";
import {
  jobCancellationPanelModel
} from "./job-cancellation-panel-model";
import {
  jobListPanelModel,
  jobListRefreshView,
  type JobListRefreshBlockReason
} from "./job-list-panel-model";
import {
  JobProviderSelectionPanel,
  type JobProviderSelectionPanelProps
} from "./JobProviderSelectionPanel";
import { jobProviderSelectionPanelModel } from "./job-provider-selection-panel-model";
import { RelativeTime } from "../RelativeTime";
import {
  type AnalysisResultListReadTarget,
  analysisResultPageTarget,
  analysisResultReadRequestScope,
  analysisResultReadRetryTarget
} from "./analysis-result-state";
import {
  type ExecutionAttemptListReadTarget,
  executionAttemptPageTarget
} from "./execution-attempt-list-state";
import {
  committedJobCreateSnapshot,
  jobCreateCanChangeScope,
  jobCreateCanEdit,
  jobCreateDraft,
  jobCreateHasTabLocalRecovery,
  jobCreateLocksCredential,
  jobCreateMessage,
  type JobCreateAwaitingWorkflow,
  type JobCreateDraft,
  type JobCreateEditingWorkflow,
  type JobCreateRetryDecision,
  type JobCreateSigningWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "./job-create-workflow";
import type {
  JobCreateRetryCandidate,
  JobCreateResumeTrackingCandidate,
  JobCreateStartDifferentCandidate,
  JobCreateStartNewCandidate,
  JobCreateStopTrackingCandidate,
  JobCreateUserEditCandidate
} from "./job-create-controller";
import {
  type JobCreateObservationDecision
} from "./job-create-observation";
import {
  JobCreatePanel,
  type JobCreatePanelActions
} from "./JobCreatePanel";
import {
  jobCreatePanelModel,
  jobCreateStartView,
  type JobCreatePanelModel,
  type JobCreateStartBlockReason
} from "./job-create-panel-model";
import { useJobCreateController } from "./use-job-create-controller";
import {
  analysisKindPageTarget,
  type AnalysisKindReadTarget
} from "./analysis-kind-discovery-state";
import {
  analysisProviderPageTarget,
  type AnalysisProviderReadTarget
} from "./analysis-provider-discovery-state";
import { useAnalysisKindController } from "./use-analysis-kind-controller";
import { useAnalysisProviderController } from "./use-analysis-provider-controller";
import {
  admittedAnalysisProviderRequestScope
} from "./analysis-provider-request-scope";
import {
  jobListPageTarget,
  jobListRequestScope,
  type JobListReadTarget,
  type JobListState
} from "./job-list-state";
import {
  selectJobRead,
  selectedJobRequestTarget,
  selectJobSnapshot,
  type SelectedJob,
  type SelectedJobResourceSelection,
  type SelectedJobState
} from "./selected-job-state";
import { useJobDirectoryController } from "./use-job-directory-controller";
import {
  type JobDirectorySelectionChange,
} from "./job-directory-controller";
import { useAnalysisResultController } from "./use-analysis-result-controller";
import { useExecutionAttemptController } from "./use-execution-attempt-controller";
import { refreshTarget } from "./page-target";
import {
  admittedJobRequestScope,
  jobSelectionTarget,
  sameJobRequestScope,
  sameJobSelectionTarget,
  type JobRequestScope
} from "./job-request-scope";
import {
  jobDescriptionUpdateMatchesTarget,
  jobDescriptionUpdateHasTabLocalRecovery,
  jobDescriptionUpdateLocksContext,
  type JobDescriptionUpdateState,
  type JobDescriptionUpdateTarget
} from "./job-description-update-workflow";
import type {
  JobDescriptionUpdatePreparing,
  JobDescriptionUpdateRunning,
  JobDescriptionUpdateUnconfirmed,
  JobDescriptionUpdateNotTracked,
  JobDescriptionUpdateStartCandidate,
  JobDescriptionUpdateSettlementEvidence
} from "./job-description-update-controller";
import {
  jobProviderSelectionHasTabLocalRecovery,
  jobProviderSelectionMutationLocksContext,
  type JobProviderSelectionWorkflow
} from "./job-provider-selection-workflow";
import {
  useJobProviderSelectionController
} from "./use-job-provider-selection-controller";
import type {
  CancelableEdit as JobProviderSelectionCancelableEdit,
  Draft as JobProviderSelectionDraft,
  Preview as JobProviderSelectionPreview,
  ReadyToEdit as JobProviderSelectionReadyToEdit
} from "./job-provider-selection-controller";
import { useJobDescriptionUpdateController } from "./use-job-description-update-controller";
import {
  admittedProjectRequestScope,
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  projectDiscoveryRefreshRunning,
  projectPageTarget,
  type ProjectReadTarget
} from "./project-discovery-state";
import {
  type ProjectDirectorySelectionChange
} from "./project-directory-controller";
import { useProjectDirectoryController } from "./use-project-directory-controller";
import {
  ProjectScopePanel,
  type ProjectScopePanelProps
} from "./ProjectScopePanel";
import {
  projectScopePanelModel
} from "./project-scope-panel-model";
import {
  type SignedBodylessContext,
  type SignedRequestRun
} from "./signed-request-runtime";
import { useSignedRequestRuntime } from "./use-signed-request-runtime";
import type {
  SignedReadFailureState
} from "./discovery-failure";
import {
  developerSnapshotFromJobCancellationResult,
  developerSnapshotFromJobCreateResult,
  developerSnapshotFromJobDescriptionUpdateResult,
  developerSnapshotFromJobProviderSelectionUpdateResult,
  developerSnapshotFromReadUpdate,
  developerSnapshotFromResult,
  developerSnapshotHeading,
  developerSnapshotText,
  freezeDeveloperSnapshot,
  developerRequestSnapshot,
  jobCreateRenderSecrets,
  jobListRenderSecrets,
  paginationRenderSecrets,
  type DeveloperSnapshot,
  type JobCancellationDeveloperSnapshot,
  type JobCreateDeveloperSnapshot,
  type JobDescriptionUpdateDeveloperSnapshot,
} from "./developer-request-evidence";
import type { WorkspacePorts } from "./workspace-ports";

type NmrWorkspaceProps = {
  runtimeConfig: ApiRuntimeConfig;
  workspacePorts: WorkspacePorts;
};

type SigningReadiness = "credential-required" | "https-required" | "ready";

type JobListRefreshAdmission =
  | { status: "ready"; scope: ProjectRequestScope }
  | {
      status: "blocked";
      reason: JobListRefreshBlockReason;
    };

type JobCreateStartAdmission =
  | {
      status: "ready";
      credential: AdmittedSigningCredential;
      scope: ProjectRequestScope;
      workflow: JobCreateEditingWorkflow;
    }
  | {
      status: "blocked";
      reason: JobCreateStartBlockReason;
    };

type JobCreatePanelPresentation = Readonly<{
  model: JobCreatePanelModel;
  actions: JobCreatePanelActions;
}>;

type JobDescriptionUpdateStartAdmission =
  | {
      status: "ready";
      credential: ImportedSigningCredential;
      scope: JobRequestScope;
      selectedJob: SelectedJob;
      previousUpdate: JobDescriptionUpdateStartCandidate;
    }
  | { status: "blocked" };

type SignedJsonBodyContext<Method extends "PATCH" | "POST" | "PUT"> = {
  signedRequest: Rfc9421SignedRequest<Method, string>;
  renderSecrets: string[];
};

type SignedJobCreateContext = SignedJsonBodyContext<"POST">;

type SigningMaterialContext = {
  material: Awaited<ReturnType<WorkspacePorts["buildSigningMaterial"]>>;
  renderSecrets: string[];
};

export function NmrWorkspace({
  runtimeConfig,
  workspacePorts
}: NmrWorkspaceProps) {
  const apiClient = useMemo(
    () => createApiClient(runtimeConfig),
    [runtimeConfig.nmrApiOrigin]
  );
  const apiClientRef = useRef(apiClient);
  const {
    state: credentialSession,
    controller: credentialSessionController
  } = useCredentialSessionController();
  const {
    credential,
    revision: credentialRevision
  } = credentialSession;
  function readCredentialSession() {
    return credentialSessionController.read();
  }
  function readCredentialImportOpen() {
    return credentialSessionController.importIsOpen();
  }
  const signingPanelRef = useRef<SigningPanelHandle>(null);
  const fileReadAbortController = useRef<AbortController | null>(null);
  const {
    state: authenticationVerificationState,
    controller: authenticationVerificationController
  } = useAuthenticationVerificationController();
  const {
    state: projectDirectory,
    controller: projectDirectoryController
  } = useProjectDirectoryController();
  const {
    discovery: projectDiscovery,
    selection: projectSelection
  } = projectDirectory;
  const readProjectDiscovery = () => projectDirectoryController.read().discovery;
  const {
    state: analysisKindDiscovery,
    controller: analysisKindController
  } = useAnalysisKindController();
  const {
    state: analysisProviderDiscovery,
    controller: analysisProviderController
  } = useAnalysisProviderController();
  const readProjectSelection = () => projectDirectoryController.read().selection;
  const projectRef = projectSelection?.selection ?? null;
  function readCurrentCredentialScope() {
    return credentialSessionController.requestScope(
      apiClientRef.current.origin
    );
  }
  function readCurrentProjectScope() {
    return admittedProjectRequestScope(
      readCurrentCredentialScope(),
      readProjectSelection()
    );
  }

  const {
    state: jobDirectory,
    controller: jobDirectoryController
  } = useJobDirectoryController();
  const {
    list: jobList,
    selected: selectedJobState,
    detailRead: selectedJobRead
  } = jobDirectory;
  const readJobList = () => jobDirectoryController.read().list;
  const readSelectedJobState = () => jobDirectoryController.read().selected;
  const readSelectedJobRead = () => jobDirectoryController.read().detailRead;
  const {
    state: jobProviderSelectionState,
    controller: jobProviderSelectionController
  } = useJobProviderSelectionController();
  const {
    workflow: jobProviderSelection,
    recovery: jobProviderSelectionRecoveryState
  } = jobProviderSelectionState;
  const readJobProviderSelection = () =>
    jobProviderSelectionController.read().workflow;
  const jobSelection = selectedJobRequestTarget(selectedJobState);
  const {
    state: jobDescriptionUpdate,
    controller: jobDescriptionUpdateController
  } = useJobDescriptionUpdateController();
  const readJobDescriptionUpdate = jobDescriptionUpdateController.read;
  function clearResolvedJobDescriptionUpdate() {
    jobDescriptionUpdateController.clearResolvedFeedback();
  }
  function readCurrentJobScope() {
    return admittedJobRequestScope(
      readCurrentProjectScope(),
      selectedJobRequestTarget(readSelectedJobState())
    );
  }
  function readJobDescriptionUpdateTarget(): JobDescriptionUpdateTarget | null {
    return jobDescriptionUpdateTarget(readCurrentJobScope());
  }
  const {
    state: jobCancellation,
    controller: jobCancellationController
  } = useJobCancellationController();
  const readJobCancellation = jobCancellationController.read;
  function readJobCancellationContext(): JobCancellationContext {
    const currentCredential = readCredentialSession();
    const currentApiOrigin = apiClientRef.current.origin;
    return {
      apiOrigin: currentApiOrigin,
      actorRef: currentCredential.credential?.principalRef ?? null,
      scope: readCurrentProjectScope(),
      selectedJob: readSelectedJobState(),
      credentialReady: credentialCanSign(
        currentCredential.credential,
        currentApiOrigin
      ),
      credentialImportOpen: readCredentialImportOpen()
    };
  }
  const {
    state: executionAttempts,
    controller: executionAttemptController
  } = useExecutionAttemptController();
  const {
    state: analysisResultState,
    controller: analysisResultController
  } = useAnalysisResultController();
  const {
    state: jobCreateState,
    controller: jobCreateController
  } = useJobCreateController();
  const {
    workflow: jobCreate,
    observation: jobCreateObservation
  } = jobCreateState;
  const readJobCreate = () => jobCreateController.read().workflow;
  const readJobCreateObservation = () =>
    jobCreateController.read().observation;
  function readSelectedAnalysisKindRef() {
    return jobCreateDraft(readJobCreate()).analysisKindRef;
  }
  function readCurrentAnalysisProviderScope() {
    const projectScope = readCurrentProjectScope();
    if (projectScope === undefined) return undefined;
    const selectedAnalysisKindRef = readSelectedAnalysisKindRef();
    if (selectedAnalysisKindRef === null) return undefined;
    const selected = analysisKindController.selectionTarget(
      projectScope,
      selectedAnalysisKindRef
    );
    return admittedAnalysisProviderRequestScope(projectScope, selected);
  }
  function signedMutationLocksCredential(): boolean {
    return jobCreateLocksCredential(readJobCreate()) ||
      jobCancellationLocksCredential(readJobCancellation()) ||
      jobDescriptionUpdateLocksContext(readJobDescriptionUpdate()) ||
      jobProviderSelectionMutationLocksContext(readJobProviderSelection());
  }
  function credentialChangeIsLocked(): boolean {
    return signedMutationLocksCredential() || credentialPersistence.busy;
  }
  const {
    history: developerRequestHistory,
    runtime: signedRequests
  } = useSignedRequestRuntime();
  const unloadRecoveryListenerAttachedRef = useRef(false);
  const preventRecoveryLoss = useCallback((event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = "";
  }, []);
  const syncUnloadRecoveryListener = useCallback((required: boolean) => {
    if (unloadRecoveryListenerAttachedRef.current === required) return;
    if (required) {
      window.addEventListener("beforeunload", preventRecoveryLoss);
    } else {
      window.removeEventListener("beforeunload", preventRecoveryLoss);
    }
    unloadRecoveryListenerAttachedRef.current = required;
  }, [preventRecoveryLoss]);
  function armUnloadRecovery() {
    syncUnloadRecoveryListener(true);
  }
  const previousApiOrigin = useRef(apiClient.origin);
  // Keep generation guards because abort cannot roll back a mutation accepted by the server.
  // The latest handed-off action by allocation order owns the shared developer details panel;
  // individual result states are still guarded by their own generations.
  function recordCancellationHandoff(
    preparing: JobCancellationPreparing,
    snapshot: JobCancellationDeveloperSnapshot,
    request: SignedRequestRun<"job-cancellation">
  ): JobCancellationRunning | undefined {
    if (!signedRequests.isCurrent(request)) return undefined;
    const running = jobCancellationController.recordHandoff(preparing);
    if (running === undefined) return undefined;
    return signedRequests.publishHandoff(snapshot, request)
      ? running
      : undefined;
  }

  function publishCancellationSettlement(
    snapshot: JobCancellationDeveloperSnapshot,
    request: SignedRequestRun<"job-cancellation">
  ): boolean {
    return signedRequests.publishSettlement(snapshot, request);
  }

  function recordJobCreateHandoffRuntime(
    signing: JobCreateSigningWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">
  ): JobCreateAwaitingWorkflow | undefined {
    if (!signedRequests.isCurrent(request)) return undefined;
    const next = jobCreateController.recordHandoff(signing);
    if (next === undefined) return undefined;
    if (!signedRequests.publishHandoff(snapshot, request)) return undefined;
    return next;
  }

  function recordJobCreatePortFailureAndDetails(
    awaiting: JobCreateAwaitingWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">,
    message: string
  ): void {
    if (!signedRequests.isCurrent(request)) return;
    const outcome = jobCreateController.recordPortFailure(awaiting, message);
    if (outcome === undefined) return;
    signedRequests.publishSettlement(snapshot, request);
  }

  function recordJobCreateSettledAndDetails(
    awaiting: JobCreateAwaitingWorkflow,
    result: JobCreateResult,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">
  ): boolean {
    if (!signedRequests.isCurrent(request)) return false;
    const outcome = jobCreateController.recordSettled(awaiting, result);
    if (outcome === undefined) return false;
    return signedRequests.publishSettlement(snapshot, request);
  }

  const ports = workspacePorts;

  function applyCredentialSessionChange(change: CredentialSessionChange) {
    invalidateSignedResults("credential-change");
    if (change.credential !== null) {
      const current = readJobCreate();
      if (current.tag === "editing") {
        jobCreateController.ensureIdentity(current, ports.createJobSubmissionIdentity);
      }
    }
  }

  const credentialPersistence = useCredentialPersistence({
    apiOrigin: apiClient.origin,
    credential,
    store: ports.rememberedSigningCredentialStore,
    onRestore: (remembered) => {
      const change = credentialSessionController.installRestoredCredential(
        remembered
      );
      if (change === undefined) return false;
      applyCredentialSessionChange(change);
      return true;
    }
  });

  function invalidateSignedResults(
    reason: "credential-change" | "origin-change"
  ) {
    signedRequests.cancelAll();
    authenticationVerificationController.reset();
    projectDirectoryController.reset();
    analysisKindController.reset();
    analysisProviderController.reset();
    jobDirectoryController.reset();
    jobProviderSelectionController.resetForContext(reason);
    jobDescriptionUpdateController.resetForContext(reason);
    analysisResultController.reset();
    executionAttemptController.reset();
    jobCancellationController.resetForContext();
    jobCreateController.resetForContext(
      reason,
      ports.createJobSubmissionIdentity
    );
  }

  useEffect(() => {
    jobCancellationController.reconcileStopped(
      readJobCancellationContext(),
      readJobList()
    );
  }, [apiClient.origin, credential, credentialRevision, jobCancellation, jobList, projectRef]);

  useLayoutEffect(() => {
    apiClientRef.current = apiClient;
    if (previousApiOrigin.current === apiClient.origin) return;
    previousApiOrigin.current = apiClient.origin;
    invalidateSignedResults("origin-change");
  }, [apiClient.origin]);

  useEffect(() => {
    return () => {
      signedRequests.cancelAll();
      credentialSessionController.abandonActiveImport();
      abortActiveRequest(fileReadAbortController);
    };
  }, []);

  function projectSelectionChangeAllowed(): boolean {
    if (
      !jobCreateCanChangeScope(readJobCreate()) ||
      jobCancellationLocksProjectScope(readJobCancellation()) ||
      jobDescriptionUpdateLocksContext(readJobDescriptionUpdate()) ||
      jobProviderSelectionMutationLocksContext(readJobProviderSelection())
    ) {
      return false;
    }
    return true;
  }

  function applyProjectDirectorySelection(
    change: ProjectDirectorySelectionChange
  ) {
    if (!change.changed) return;
    const nextProjectRef = change.current?.selection ?? null;
    signedRequests.cancelMany([
      "job-list",
      "job-read",
      "job-provider-selection-read",
      "job-provider-selection-update",
      "job-description-update",
      "analysis-kind-list",
      "analysis-provider-list",
      "job-create",
      "execution-attempt-list",
      "result-list",
      "result-read"
    ]);
    jobDirectoryController.reset();
    jobProviderSelectionController.resetForContext("project-change");
    clearResolvedJobDescriptionUpdate();
    analysisResultController.reset();
    executionAttemptController.reset();
    jobCancellationController.clearFeedbackOutsideScope(undefined);
    analysisKindController.reset();
    analysisProviderController.reset();
    const currentJobCreate = readJobCreate();
    if (
      currentJobCreate.tag === "editing" ||
      currentJobCreate.tag === "rejected" ||
      currentJobCreate.tag === "committed" ||
      currentJobCreate.tag === "observed"
    ) {
      jobCreateController.setAnalysisKind(
        currentJobCreate,
        null,
        ports.createJobSubmissionIdentity
      );
    }
    if (nextProjectRef !== null) {
      const scope = readCurrentProjectScope();
      if (scope !== undefined) {
        void runAnalysisKindDiscovery(refreshTarget(scope));
        refreshJobs();
      }
    }
  }

  function selectDiscoveredProjectRef(projectRef: ProjectRef | null) {
    if (!projectSelectionChangeAllowed()) return;
    const scope = readCurrentCredentialScope();
    if (scope === undefined) return;
    const change = projectDirectoryController.selectRef(scope, projectRef);
    if (change !== undefined) applyProjectDirectorySelection(change);
  }

  function applyAnalysisKindRef(nextAnalysisKindRef: AnalysisKindRef | null) {
    if (!jobCreateCanChangeScope(readJobCreate())) {
      return;
    }
    signedRequests.cancelMany([
      "job-create",
      "analysis-provider-list"
    ]);
    analysisProviderController.reset();
    const current = readJobCreate();
    if (
      current.tag === "editing" ||
      current.tag === "rejected" ||
      current.tag === "committed" ||
      current.tag === "observed"
    ) {
      jobCreateController.setAnalysisKind(
        current,
        nextAnalysisKindRef,
        ports.createJobSubmissionIdentity
      );
    }
  }

  function selectAnalysisKindRef(analysisKindRef: AnalysisKindRef | null) {
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    const target = analysisKindController.selectionTarget(scope, analysisKindRef);
    if (target !== undefined) applyAnalysisKindRef(target.selection);
  }

  function refreshProjects() {
    if (!projectSelectionChangeAllowed()) return;
    const scope = readCurrentCredentialScope();
    if (scope !== undefined) {
      void runProjectDiscovery(refreshTarget(scope));
    }
  }

  function continueProjects() {
    if (!projectSelectionChangeAllowed()) return;
    const target = projectPageTarget(
      projectDirectoryController.read().discovery
    );
    if (target !== undefined) void runProjectDiscovery(target);
  }

  function refreshAnalysisKinds() {
    if (!jobCreateCanEdit(readJobCreate())) return;
    const scope = readCurrentProjectScope();
    if (scope !== undefined) {
      void runAnalysisKindDiscovery(refreshTarget(scope));
    }
  }

  function continueAnalysisKinds() {
    if (!jobCreateCanEdit(readJobCreate())) return;
    const target = analysisKindPageTarget(analysisKindController.read());
    if (target !== undefined) void runAnalysisKindDiscovery(target);
  }

  function refreshAnalysisProviders() {
    const scope = readCurrentAnalysisProviderScope();
    if (scope !== undefined) {
      void runAnalysisProviderDiscovery(refreshTarget(scope));
    }
  }

  function continueAnalysisProviders() {
    const target = analysisProviderPageTarget(
      analysisProviderController.read()
    );
    if (target !== undefined) void runAnalysisProviderDiscovery(target);
  }

  function refreshJobs() {
    const admission = jobListRefreshAdmission(
      readJobList(), readJobDescriptionUpdate(), readCurrentProjectScope()
    );
    if (admission.status === "ready") {
      void runJobListFromCurrentCredential(
        refreshTarget(admission.scope),
        admission
      );
    }
  }

  function continueJobs() {
    const target = jobListPageTarget(jobDirectoryController.read().list);
    if (target === undefined) return;
    const admission = jobListRefreshAdmission(
      readJobList(), readJobDescriptionUpdate(), readCurrentProjectScope()
    );
    if (admission.status === "ready") {
      void runJobListFromCurrentCredential(target, admission);
    }
  }

  function updateJobCreateSpecification(
    candidate: JobCreateUserEditCandidate,
    specification: string
  ) {
    if (readJobCreate() !== candidate) {
      return;
    }
    signedRequests.cancel("job-create");
    jobCreateController.editUserDraft(
      candidate,
      { specification },
      ports.createJobSubmissionIdentity
    );
  }

  function updateJobCreateDescription(
    candidate: JobCreateUserEditCandidate,
    description: string
  ) {
    if (readJobCreate() !== candidate) {
      return;
    }
    signedRequests.cancel("job-create");
    jobCreateController.editUserDraft(
      candidate,
      { description },
      ports.createJobSubmissionIdentity
    );
  }

  function startNewJobSubmission(candidate: JobCreateStartNewCandidate) {
    if (readJobCreate() !== candidate) return;
    signedRequests.cancel("job-create");
    signedRequests.cancel("job-create-observation");
    jobCreateController.startNew(
      candidate,
      ports.createJobSubmissionIdentity()
    );
  }

  function resetCredentialFileInput() {
    signingPanelRef.current?.resetFileInput();
  }

  function requestCredentialFocus(target: SigningPanelFocusTarget) {
    signingPanelRef.current?.requestFocus(target);
  }

  function cancelCredentialImport() {
    if (credentialChangeIsLocked()) return;
    const credentialPresent = readCredentialSession().credential !== null;
    abortActiveRequest(fileReadAbortController);
    if (credentialSessionController.cancelImport() === undefined) return;
    resetCredentialFileInput();
    requestCredentialFocus(credentialPresent ? "replace" : "paste");
  }

  function beginCredentialImport() {
    if (credentialChangeIsLocked()) return;
    if (credentialSessionController.openImport() === undefined) return;
    resetCredentialFileInput();
    requestCredentialFocus("paste");
  }

  function finishCredentialImportFailure(
    attempt: CredentialImportAttempt,
    message: string
  ) {
    if (credentialSessionController.failImport(attempt, message) === undefined) {
      return;
    }
    resetCredentialFileInput();
    requestCredentialFocus("paste");
  }

  async function importCredentialText(
    jsonText: string,
    existingAttempt?: CredentialImportAttempt
  ) {
    if (credentialChangeIsLocked()) return;
    let attempt: CredentialImportAttempt | undefined;
    if (existingAttempt === undefined) {
      credentialPersistence.supersedeRestore();
      attempt = credentialSessionController.beginImport(jsonText);
    } else if (credentialSessionController.ownsImport(existingAttempt)) {
      attempt = credentialSessionController.replaceImportDraft(
        existingAttempt,
        jsonText
      ) === undefined
        ? undefined
        : existingAttempt;
    }
    if (attempt === undefined) return;
    try {
      if (!clientSigningDocumentFitsByteLimit(jsonText)) {
        credentialSessionController.rejectImport(
          attempt,
          credentialDocumentTooLargeMessage()
        );
        resetCredentialFileInput();
        requestCredentialFocus("paste");
        return;
      }
      const imported = await ports.importClientSigningJson(jsonText);
      if (!credentialSessionController.ownsImport(attempt)) return;
      const change = credentialSessionController.completeImport(
        attempt,
        imported
      );
      if (change === undefined || change.credential === null) return;
      applyCredentialSessionChange(change);
      resetCredentialFileInput();
      requestCredentialFocus("replace");
      void credentialPersistence.keepSessionOnly(change.credential);
    } catch (error) {
      finishCredentialImportFailure(
        attempt,
        safeCredentialImportError(error)
      );
    }
  }

  async function handleCredentialFileSelected(file: File | undefined) {
    if (credentialChangeIsLocked()) return;
    if (file === undefined) return;
    credentialPersistence.supersedeRestore();
    abortActiveRequest(fileReadAbortController);
    if (file.size > CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES) {
      credentialSessionController.rejectOpenImport(
        credentialDocumentTooLargeMessage()
      );
      resetCredentialFileInput();
      requestCredentialFocus("paste");
      return;
    }
    const attempt = credentialSessionController.beginImport("");
    if (attempt === undefined) return;
    const fileReadController = new AbortController();
    fileReadAbortController.current = fileReadController;
    let jsonText: string;
    try {
      jsonText = await readBlobText(file, fileReadController.signal);
    } catch {
      if (!credentialSessionController.ownsImport(attempt)) return;
      finishCredentialImportFailure(
        attempt,
        safeCredentialImportError(new Error("Credential file could not be read."))
      );
      return;
    } finally {
      releaseActiveRequest(fileReadAbortController, fileReadController);
    }
    if (!credentialSessionController.ownsImport(attempt)) return;
    await importCredentialText(jsonText, attempt);
  }

  function updateCredentialJsonDraft(nextValue: string): boolean {
    if (credentialChangeIsLocked()) return false;
    const currentImport = credentialSessionController.read().importWorkflow;
    if (currentImport.status !== "editing") return false;
    credentialPersistence.supersedeRestore();
    if (!clientSigningDocumentFitsByteLimit(nextValue)) {
      credentialSessionController.rejectOpenImport(
        credentialDocumentTooLargeMessage()
      );
      return false;
    }
    return credentialSessionController.editImportDraft(nextValue) !== undefined;
  }

  function handleCredentialTextPaste(jsonText: string): boolean {
    if (jsonText === "") return false;
    if (
      credentialChangeIsLocked() ||
      credentialSessionController.read().importWorkflow.status !== "editing"
    ) return false;
    if (updateCredentialJsonDraft(jsonText)) {
      void importCredentialText(jsonText);
    }
    return true;
  }

  function importCredentialJsonDraft() {
    const draft = credentialSessionController.draftForSubmission();
    if (credentialChangeIsLocked() || draft === undefined) return;
    void importCredentialText(draft);
  }

  async function forgetCredential() {
    if (credentialChangeIsLocked()) return;
    const candidate = credentialSessionController.read().credential;
    if (candidate === null) return;
    // Keep the live credential until durable deletion succeeds; otherwise a
    // reload could restore authority that the UI claimed to have forgotten.
    if (!await credentialPersistence.forget()) return;
    const change = credentialSessionController.forgetCredential(candidate);
    if (change === undefined) return;
    applyCredentialSessionChange(change);
    resetCredentialFileInput();
    requestCredentialFocus("paste");
  }

  function rememberCurrentCredential() {
    const current = readCredentialSession().credential;
    if (current === null || credentialChangeIsLocked()) return;
    void credentialPersistence.remember(current);
  }

  async function verifyAuthentication() {
    const session = readCredentialSession();
    const currentApiClient = apiClientRef.current;
    const epoch = authenticationVerificationEpoch(
      currentApiClient.origin,
      session.revision
    );
    const scope = credentialSessionController.requestScope(
      currentApiClient.origin
    );
    if (
      !credentialCanSign(
        session.credential,
        currentApiClient.origin
      ) ||
      scope === undefined
    ) {
      signedRequests.cancel("authentication-verification");
      authenticationVerificationController.recordInvalid(
        epoch,
        "Enter a valid HTTPS signing credential before verifying authentication."
      );
      return;
    }

    const credential = session.credential;
    const attempt = authenticationVerificationController.begin(scope);
    if (attempt === undefined) return;
    const request = signedRequests.begin("authentication-verification");
    await signedRequests.executeRead({
      request,
      ownsRequest: () => authenticationVerificationController.owns(
        attempt,
        readCurrentCredentialScope()
      ),
      prepare: () => buildSignedBodylessContext<"GET">({
        credential,
        url: buildAuthenticationVerificationUrl(currentApiClient),
        expectedApiOrigin: currentApiClient.origin,
        ports
      }),
      invoke: (signed, signal) => ports.runAuthenticationVerification({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: currentApiClient.origin,
        signal
      }),
      accept: (result, signed) => {
        const settled = authenticationVerificationController.recordResult(
          attempt,
          readCurrentCredentialScope(),
          result,
          signed.renderSecrets
        );
        if (settled === undefined) {
          throw new Error(
            "Authentication verification lost its active attempt."
          );
        }
        return developerSnapshotFromResult(result, signed.renderSecrets);
      },
      fail: (phase) => {
        const settled = authenticationVerificationController.recordFailure(
          attempt,
          readCurrentCredentialScope(),
          phase
        );
        if (settled === undefined) {
          throw new Error(
            "Authentication verification lost its active attempt."
          );
        }
      }
    });
  }

  async function runProjectDiscovery(target: ProjectReadTarget) {
    const currentCredential = readCredentialSession();
    const scope = readCurrentCredentialScope();
    if (
      !credentialCanSign(currentCredential.credential, apiClientRef.current.origin) ||
      scope === undefined
    ) {
      return;
    }
    const credential = currentCredential.credential;
    const attempt = projectDirectoryController.beginRead(scope, target);
    if (attempt === undefined) return;
    const cursor = attempt.running.loadingCursor;
    const request = signedRequests.begin("project-list");
    await signedRequests.executeRead({
      request,
      ownsRequest: () => projectDirectoryController.ownsRead(attempt),
      prepare: () => {
        const url = buildProjectListUrl(apiClientRef.current, {
          limit: PROJECT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return buildSignedBodylessContext<"GET">({
          credential,
          url,
          expectedApiOrigin: scope.apiOrigin,
          ports,
          scopeSecrets: paginationRenderSecrets([], cursor)
        });
      },
      invoke: (signed, signal) => ports.runProjectList({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, signed) => {
        const settlement = projectDirectoryController.completeRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, signed.renderSecrets),
          {
            allowAutomaticSelectionChange: projectSelectionChangeAllowed()
          }
        );
        if (settlement === undefined) {
          throw new Error("Project-list settlement lost its active read attempt.");
        }
        applyProjectDirectorySelection(settlement.selection);
        return developerSnapshotFromReadUpdate(
          result,
          settlement.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase) => {
        const settlement = projectDirectoryController.completeRead(
          attempt,
          {
            status: "invalid",
            message: phase === "preparation"
              ? "Project list could not be signed."
              : "Project list could not be loaded."
          },
          {
            allowAutomaticSelectionChange: projectSelectionChangeAllowed()
          }
        );
        if (settlement === undefined) {
          throw new Error("Project-list failure lost its active read attempt.");
        }
        applyProjectDirectorySelection(settlement.selection);
      }
    });
  }

  async function runAnalysisKindDiscovery(target: AnalysisKindReadTarget) {
    const { credential: currentCredential } = readCredentialSession();
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    if (
      !credentialCanSign(currentCredential, apiClientRef.current.origin)
    ) {
      return;
    }
    const attempt = analysisKindController.beginRead(scope, target);
    if (attempt === undefined) return;
    const cursor = attempt.running.loadingCursor;
    const request = signedRequests.begin("analysis-kind-list");
    await signedRequests.executeRead({
      request,
      ownsRequest: () => analysisKindController.ownsRead(
        attempt,
        readCurrentProjectScope()
      ),
      prepare: () => {
        const url = buildAnalysisKindListUrl(apiClientRef.current, {
          projectRef: scope.projectRef,
          limit: ANALYSIS_KIND_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return buildSignedBodylessContext<"GET">({
          credential: currentCredential,
          url,
          expectedApiOrigin: scope.apiOrigin,
          ports,
          scopeSecrets: paginationRenderSecrets(
            jobListRenderSecrets(scope.projectRef),
            cursor
          )
        });
      },
      invoke: (signed, signal) => ports.runAnalysisKindList({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      sensitiveQueryNames: ["project_ref"],
      accept: (result, signed) => {
        const settlement = analysisKindController.completeRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, signed.renderSecrets),
          {
            currentScope: readCurrentProjectScope(),
            selectedAnalysisKindRef: readSelectedAnalysisKindRef(),
            allowSelectionChange: jobCreateCanChangeScope(readJobCreate())
          }
        );
        if (settlement === undefined) {
          throw new Error(
            "Analysis-kind settlement lost its active read attempt."
          );
        }
        if (settlement.selectionRecommendation !== null) {
          applyAnalysisKindRef(
            settlement.selectionRecommendation.next
          );
        }
        return developerSnapshotFromReadUpdate(
          result,
          settlement.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase) => {
        const settlement = analysisKindController.completeRead(
          attempt,
          {
            status: "invalid",
            message: phase === "preparation"
              ? "Analysis kinds could not be signed."
              : "Analysis kinds could not be loaded."
          },
          {
            currentScope: readCurrentProjectScope(),
            selectedAnalysisKindRef: readSelectedAnalysisKindRef(),
            allowSelectionChange: jobCreateCanChangeScope(readJobCreate())
          }
        );
        if (settlement === undefined) {
          throw new Error(
            "Analysis-kind failure lost its active read attempt."
          );
        }
        if (settlement.selectionRecommendation !== null) {
          applyAnalysisKindRef(
            settlement.selectionRecommendation.next
          );
        }
      }
    });
  }

  async function runAnalysisProviderDiscovery(
    target: AnalysisProviderReadTarget
  ) {
    const { credential: currentCredential } = readCredentialSession();
    const scope = readCurrentAnalysisProviderScope();
    if (
      scope === undefined ||
      !credentialCanSign(currentCredential, apiClientRef.current.origin)
    ) return;
    const attempt = analysisProviderController.beginRead(scope, target);
    if (attempt === undefined) return;
    const cursor = attempt.running.loadingCursor;
    const request = signedRequests.begin("analysis-provider-list");
    await signedRequests.executeRead({
      request,
      ownsRequest: () => analysisProviderController.ownsRead(
        attempt,
        readCurrentAnalysisProviderScope()
      ),
      prepare: () => {
        const url = buildAnalysisProviderListUrl(apiClientRef.current, {
          projectRef: scope.projectRef,
          analysisKindRef: scope.analysisKindRef,
          limit: ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return buildSignedBodylessContext<"GET">({
          credential: currentCredential,
          url,
          expectedApiOrigin: scope.apiOrigin,
          ports,
          scopeSecrets: paginationRenderSecrets(
            [scope.projectRef, scope.analysisKindRef],
            cursor
          )
        });
      },
      invoke: (signed, signal) => ports.runAnalysisProviderList({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      sensitiveQueryNames: ["project_ref", "analysis_kind_ref"],
      accept: (result, signed) => {
        const currentScope = readCurrentAnalysisProviderScope();
        const update = analysisProviderController.completeRead(
          attempt,
          currentScope,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, signed.renderSecrets)
        );
        if (update === undefined) {
          throw new Error(
            "Analysis-provider settlement lost its active read attempt."
          );
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase) => {
        const currentScope = readCurrentAnalysisProviderScope();
        const update = analysisProviderController.completeRead(
          attempt,
          currentScope,
          {
            status: "invalid",
            message: phase === "preparation"
              ? "Analysis providers could not be signed."
              : "Analysis providers could not be loaded."
          }
        );
        if (update === undefined) {
          throw new Error(
            "Analysis-provider failure lost its active read attempt."
          );
        }
      }
    });
  }

  async function runJobListFromCurrentCredential(
    target: JobListReadTarget,
    admission: Extract<JobListRefreshAdmission, { status: "ready" }>
  ) {
    const { credential: currentCredential } = readCredentialSession();
    const { scope } = admission;
    if (
      !credentialCanSign(currentCredential, apiClientRef.current.origin)
    ) {
      return;
    }
    const attempt = jobDirectoryController.beginListRead(scope, target);
    if (attempt === undefined) return;
    const cursor = attempt.running.loadingCursor;
    const request = signedRequests.begin("job-list");
    await signedRequests.executeRead({
      request,
      prepare: () => {
        const url = buildJobListUrl(apiClientRef.current, {
          projectRef: scope.projectRef,
          limit: JOB_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return buildSignedBodylessContext<"GET">({
          credential: currentCredential,
          url,
          expectedApiOrigin: scope.apiOrigin,
          ports,
          scopeSecrets: paginationRenderSecrets(
            jobListRenderSecrets(scope.projectRef),
            cursor
          )
        });
      },
      invoke: (signed, signal) => ports.runJobList({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      sensitiveQueryNames: ["project_ref"],
      ownsRequest: () => jobDirectoryController.ownsListRead(attempt),
      accept: (result, signed) => {
        const settlement = jobDirectoryController.completeListRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, signed.renderSecrets)
        );
        if (settlement === undefined) {
          throw new Error("Job-list success lost its active read attempt.");
        }
        applyJobDirectorySelection(settlement.selection);
        const nextJobList = readJobList();
        if (nextJobList.status === "success") {
          const freshJobs = settlement.observedJobs;
          const descriptionUpdate = readJobDescriptionUpdate();
          if (
            descriptionUpdate.status === "unconfirmed" ||
            descriptionUpdate.status === "saved"
          ) {
            const freshJob = freshJobs.find(
              (job) => job.jobRef === descriptionUpdate.jobRef
            );
            if (freshJob !== undefined) {
              jobDescriptionUpdateController.reconcileObservation(
                descriptionUpdate,
                {
                  apiOrigin: scope.apiOrigin,
                  actorRef: scope.principalRef,
                  projectRef: scope.projectRef,
                  jobRef: freshJob.jobRef
                },
                freshJob.description
              );
            }
          }
          jobCancellationController.reconcileListObservation(
            scope,
            freshJobs,
            settlement.fullRefreshComplete
          );
          const soleSelection = jobDirectoryController.selectSoleCompleteJob();
          if (soleSelection !== undefined) {
            applyJobDirectorySelection(soleSelection);
          }
        }
        return developerSnapshotFromReadUpdate(
          result,
          settlement.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase, error) => {
        const message = phase === "preparation"
          ? safeSignedActionError(error, "Job list could not be signed.")
          : "Job list could not be loaded.";
        const settlement = jobDirectoryController.completeListRead(
          attempt,
          { status: "invalid", message }
        );
        if (settlement === undefined) {
          throw new Error("Job-list failure lost its active read attempt.");
        }
      }
    });
  }

  async function updateSelectedJobDescription(rawDescription: string) {
    const currentCredential = readCredentialSession();
    const admission = jobDescriptionUpdateStartAdmission({
      credential: currentCredential.credential,
      credentialImportOpen: readCredentialImportOpen(),
      scope: readCurrentJobScope(),
      selectedJob: readSelectedJobState(),
      jobList: readJobList(),
      update: readJobDescriptionUpdate()
    });
    if (admission.status === "blocked") return;
    const {
      credential,
      scope,
      selectedJob: selected,
      previousUpdate
    } = admission;
    const selectedJob = selected.snapshot;
    const retryAnchor = previousUpdate.status === "unconfirmed"
      ? previousUpdate
      : null;
    if (
      retryAnchor !== null &&
      (!jobDescriptionUpdateMatchesTarget(
          retryAnchor,
          readJobDescriptionUpdateTarget()
        ) ||
        retryAnchor.description !== rawDescription)
    ) {
      jobDescriptionUpdateController.recordRetryMismatch(
        retryAnchor,
        "The earlier description is still unconfirmed. Retry that exact value or refresh Jobs before sending a different edit."
      );
      return;
    }

    let description: JobDescription;
    try {
      description = requireJobDescription("Job description", rawDescription);
    } catch (error) {
      if (previousUpdate.status === "unconfirmed") {
        jobDescriptionUpdateController.recordRetryMismatch(
          previousUpdate,
          error instanceof Error ? error.message : "Job description is invalid."
        );
        return;
      }
      jobDescriptionUpdateController.recordInvalidInput(previousUpdate, {
        jobRef: scope.jobRef,
        attemptedDescription: rawDescription,
        message: error instanceof Error
          ? error.message
          : "Job description is invalid."
      });
      return;
    }
    if (description === selectedJob.description && previousUpdate.status !== "unconfirmed") {
      if (
        previousUpdate.status === "saved" ||
        previousUpdate.status === "observed" ||
        previousUpdate.status === "invalid"
      ) {
        jobDescriptionUpdateController.clearResolved(previousUpdate);
      }
      return;
    }
    const attempt = {
      apiOrigin: scope.apiOrigin,
      actorRef: scope.principalRef,
      projectRef: scope.projectRef,
      jobRef: scope.jobRef,
      description
    };
    const preparing = jobDescriptionUpdateController.beginPreparation(
      previousUpdate,
      attempt
    );
    if (preparing === undefined) return;
    const request = signedRequests.begin("job-description-update");
    let handoff: Readonly<{
      workflow: JobDescriptionUpdateRunning;
      snapshot: JobDescriptionUpdateDeveloperSnapshot;
    }> | null = null;
    let renderSecrets: string[] = [scope.jobRef, description];
    try {
      const url = buildJobDescriptionUpdateUrl(apiClientRef.current, {
        jobRef: scope.jobRef
      });
      const body = buildUnsignedJobDescriptionUpdateBody({ description });
      const signed = await buildSignedJsonBodyContext({
        method: "PATCH",
        credential,
        url,
        body,
        expectedApiOrigin: scope.apiOrigin,
        ports,
        scopeSecrets: [scope.jobRef, description]
      });
      renderSecrets = signed.renderSecrets;
      if (!signedRequests.isCurrent(request)) return;
      const handoffCredential = readCredentialSession();
      const handoffScope = readCurrentJobScope();
      if (
        readJobDescriptionUpdate() !== preparing ||
        handoffCredential.credential !== currentCredential.credential ||
        handoffCredential.revision !== currentCredential.revision ||
        handoffScope === undefined ||
        !sameJobRequestScope(handoffScope, scope) ||
        !credentialCanSign(handoffCredential.credential, scope.apiOrigin)
      ) {
        const failure = jobDescriptionUpdateController.recordPreparationFailure(
          preparing,
          retryAnchor === null
            ? "The selected Job or signing credential changed before the description update was sent. No request was sent."
            : "The selected Job or signing credential changed before the retry was sent. No request was sent."
        );
        if (failure === undefined) {
          throw new Error("Description preparation lost its active candidate.");
        }
        return;
      }
      const running = jobDescriptionUpdateController.recordHandoff(preparing);
      if (running === undefined) {
        throw new Error("Description handoff lost its active preparation.");
      }
      const requestSnapshot = developerRequestSnapshot({
        owner: request.lease.owner,
        method: signed.signedRequest.method,
        url: signed.signedRequest.url,
        headers: signed.signedRequest.headers,
        secrets: signed.renderSecrets
      });
      handoff = { workflow: running, snapshot: requestSnapshot };
      if (!signedRequests.publishHandoff(requestSnapshot, request)) return;
      armUnloadRecovery();
      const result: JobDescriptionUpdateResult =
        await ports.runJobDescriptionUpdate({
          signedRequest: signed.signedRequest,
          expectedApiOrigin: scope.apiOrigin,
          expectedJob: selectedJob,
          signal: request.lease.signal
        });
      if (!signedRequests.isCurrent(request)) return;
      const settledSnapshot = freezeDeveloperSnapshot({
        ...requestSnapshot,
        ...developerSnapshotFromJobDescriptionUpdateResult(
          result,
          signed.renderSecrets
        )
      });
      const evidence: JobDescriptionUpdateSettlementEvidence = result.status === "success"
        ? { kind: "success", description: result.response.job.description }
        : result.status === "rejected"
          ? {
              kind: "rejected",
              httpStatus: result.httpStatus,
              summary: redactText(problemSummary(result.problem), signed.renderSecrets)
            }
          : { kind: "unconfirmed", message: result.message };
      const settled = jobDescriptionUpdateController.recordResult(running, evidence);
      if (settled === undefined) {
        throw new Error("Description settlement lost its active request.");
      }
      if (!signedRequests.publishSettlement(settledSnapshot, request)) return;
      if (result.status === "success") {
        applyJobDirectorySelection(
          jobDirectoryController.mergeJobSnapshot(result.response.job)
        );
      }
    } catch (error) {
      if (!signedRequests.isCurrent(request)) return;
      const currentHandoff = handoff;
      if (currentHandoff === null) {
        const message = safeSignedActionError(
          error,
          "Description update could not be prepared. No request was sent."
        );
        const failure = jobDescriptionUpdateController.recordPreparationFailure(
          preparing,
          message
        );
        if (failure === undefined) {
          throw new Error("Description preparation failure lost its active candidate.");
        }
      } else {
        const message =
          "The API may have received the description update, but no outcome was received. The description may already have changed. Retry the same value.";
        const failedSnapshot = freezeDeveloperSnapshot({
          ...currentHandoff.snapshot,
          outcome: {
            kind: "client",
            cause: "port-failure",
            message: redactText(message, renderSecrets)
          }
        });
        const settled = jobDescriptionUpdateController.recordResult(
          currentHandoff.workflow,
          { kind: "unconfirmed", message }
        );
        if (settled !== undefined) {
          signedRequests.publishSettlement(failedSnapshot, request);
        } else {
          throw new Error("Description port failure lost its active request.");
        }
      }
    } finally {
      signedRequests.release(request);
    }
  }

  function stopTrackingDescriptionUpdate(
    candidate: JobDescriptionUpdateUnconfirmed
  ) {
    jobDescriptionUpdateController.stopTracking(candidate);
  }

  function cancelDescriptionUpdatePreparation(
    candidate: JobDescriptionUpdatePreparing
  ) {
    if (readJobDescriptionUpdate() !== candidate) return;
    signedRequests.cancel("job-description-update");
    jobDescriptionUpdateController.cancelPreparation(candidate);
  }

  function resumeTrackingDescriptionUpdate(
    candidate: JobDescriptionUpdateNotTracked
  ) {
    const target = readJobDescriptionUpdateTarget();
    jobDescriptionUpdateController.resumeTracking(candidate, target);
  }

  function discardDescriptionUpdateRecovery(
    candidate: JobDescriptionUpdateNotTracked
  ) {
    jobDescriptionUpdateController.discardRecovery(candidate);
  }

  function applyJobDirectorySelection(change: JobDirectorySelectionChange) {
    if (
      change.detailReadInvalidated &&
      !change.enteredConflict &&
      !change.targetChanged
    ) {
      signedRequests.cancel("job-read");
    }
    if (change.targetChanged) {
      signedRequests.cancelMany([
        "job-read",
        "job-provider-selection-read",
        "job-provider-selection-update",
        "job-description-update",
        "execution-attempt-list",
        "result-list",
        "result-read"
      ]);
      jobProviderSelectionController.resetForContext("job-change");
      clearResolvedJobDescriptionUpdate();
      jobCancellationController.clearFeedbackOutsideScope(
        readCurrentJobScope()
      );
      analysisResultController.reset();
      executionAttemptController.reset();
      if (change.detailCandidate !== null) {
        void readSelectedJobDetails(change.detailCandidate);
      }
      const scope = readCurrentJobScope();
      if (scope !== undefined) {
        void runAnalysisResultListForSelectedJob(refreshTarget(scope));
      }
      return;
    }
    if (change.enteredConflict) {
      signedRequests.cancelMany(["execution-attempt-list", "result-list", "result-read"]);
      executionAttemptController.reset();
      analysisResultController.reset();
    }
    if (change.detailReadInvalidated && change.detailCandidate !== null) {
      void readSelectedJobDetails(change.detailCandidate);
    }
  }

  function selectRetainedJobRef(jobRef: JobRef) {
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    if (
      jobDescriptionUpdateLocksContext(readJobDescriptionUpdate()) ||
      jobProviderSelectionMutationLocksContext(readJobProviderSelection())
    ) return;
    const change = jobDirectoryController.selectFromListRef(scope, jobRef);
    if (change !== undefined) applyJobDirectorySelection(change);
  }

  async function readSelectedJobDetails(candidate: SelectedJob) {
    const current = readSelectedJobState();
    const currentCredential = readCredentialSession().credential;
    const currentScope = readCurrentProjectScope();
    if (
      current === undefined ||
      current.specification !== undefined ||
      current.observation === "conflicted" ||
      !sameJobSelectionTarget(current.target, candidate.target) ||
      readSelectedJobRead().status === "running" ||
      currentCredential === null ||
      currentScope === undefined ||
      !credentialCanSign(currentCredential, candidate.target.scope.apiOrigin) ||
      !sameProjectRequestScope(candidate.target.scope, currentScope)
    ) return;

    const attempt = jobDirectoryController.beginDetailRead(candidate);
    if (attempt === undefined) return;
    const request = signedRequests.begin("job-read");
    const ownsRequest = () => jobDirectoryController.ownsDetailRead(attempt);
    await signedRequests.executeRead({
      request,
      ownsRequest,
      prepare: () => {
        const url = buildJobReadUrl(apiClientRef.current, {
          jobRef: candidate.target.selection
        });
        return buildSignedBodylessContext<"GET">({
          credential: currentCredential,
          url,
          expectedApiOrigin: candidate.target.scope.apiOrigin,
          ports,
          scopeSecrets: [candidate.target.selection]
        });
      },
      invoke: (signed, signal) => ports.runJobRead({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: candidate.target.scope.apiOrigin,
        signal
      }),
      accept: (result, signed) => {
        if (result.status !== "success") {
          const recorded = jobDirectoryController.recordDetailFailure(
            attempt,
            redactedReadFailureMessage(result, signed.renderSecrets)
          );
          if (recorded === undefined) {
            throw new Error("Job-detail failure lost its active read attempt.");
          }
          return developerSnapshotFromResult(result, signed.renderSecrets);
        }
        const settlement = jobDirectoryController.recordDetailSuccess(
          attempt,
          result.response
        );
        if (settlement === undefined) {
          throw new Error("Job-detail success lost its active read attempt.");
        }
        applyJobDirectorySelection(settlement.selection);
        return settlement.rejection !== null
          ? developerSnapshotFromReadUpdate(
              result,
              settlement.rejection,
              signed.renderSecrets
            )
          : developerSnapshotFromResult(result, signed.renderSecrets);
      },
      fail: (phase, error) => {
        const recorded = jobDirectoryController.recordDetailFailure(
          attempt,
          phase === "preparation"
            ? safeSignedActionError(error, "Job details could not be signed.")
            : "Job details could not be loaded."
        );
        if (recorded === undefined) {
          throw new Error("Job-detail failure lost its active read attempt.");
        }
      }
    });
  }

  async function readSelectedJobProviderSelection() {
    const currentCredential = readCredentialSession().credential;
    const scope = readCurrentJobScope();
    if (
      scope === undefined ||
      !credentialCanSign(currentCredential, apiClientRef.current.origin)
    ) return;
    const reading = jobProviderSelectionController.beginRead(scope);
    if (reading === undefined) return;
    const request = signedRequests.begin("job-provider-selection-read");
    await signedRequests.executeRead({
      request,
      ownsRequest: () => readJobProviderSelection() === reading,
      prepare: () => buildSignedBodylessContext<"GET">({
        credential: currentCredential,
        url: buildJobProviderSelectionReadUrl(apiClientRef.current, {
          jobRef: scope.jobRef
        }),
        expectedApiOrigin: scope.apiOrigin,
        ports,
        scopeSecrets: [scope.jobRef]
      }),
      invoke: (signed, signal) => ports.runJobProviderSelectionRead({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, signed) => {
        jobProviderSelectionController.recordRead(
          reading,
          result.status === "success"
            ? result
            : {
                message: redactedReadFailureMessage(
                  result,
                  signed.renderSecrets
                )
              }
        );
        return developerSnapshotFromResult(result, signed.renderSecrets);
      },
      fail: (phase, error) => {
        jobProviderSelectionController.recordRead(reading, {
          message: phase === "preparation"
            ? safeSignedActionError(
                error,
                "Provider selection could not be signed."
              )
            : "Provider selection could not be loaded."
        });
      }
    });
  }

  function beginSelectedJobProviderSelectionEdit(
    candidate: JobProviderSelectionReadyToEdit
  ) {
    return jobProviderSelectionController.beginEdit(candidate) !== undefined;
  }

  function setSelectedJobProviderSelectionDraft(
    candidate: JobProviderSelectionDraft,
    providerRefs: readonly ProviderRef[]
  ) {
    return jobProviderSelectionController.replaceDraft(candidate, providerRefs) !== undefined;
  }

  function previewSelectedJobProviderSelection(candidate: JobProviderSelectionDraft) {
    return jobProviderSelectionController.previewDraft(candidate) !== undefined;
  }

  function cancelSelectedJobProviderSelectionEdit(
    candidate: JobProviderSelectionCancelableEdit
  ) {
    return jobProviderSelectionController.cancelEdit(candidate) !== undefined;
  }

  function confirmSelectedJobProviderSelection(candidate: JobProviderSelectionPreview) {
    const preparing = jobProviderSelectionController.confirmPreview(candidate);
    if (preparing === undefined) return;
    void runSelectedJobProviderSelectionUpdate(preparing);
  }

  /**
   * Hands off exactly the previewed provider set once. A lost outcome after
   * handoff remains unconfirmed and requires explicit GET; this path never retries.
   */
  async function runSelectedJobProviderSelectionUpdate(
    preparing: Extract<JobProviderSelectionWorkflow, { status: "preparing" }>
  ) {
    const credentialContext = readCredentialSession();
    const credential = credentialContext.credential;
    if (!credentialCanSign(credential, preparing.scope.apiOrigin)) {
      jobProviderSelectionController.recordPreparationFailure(
        preparing,
        "Provider selection could not be signed. No request was sent."
      );
      return;
    }
    const request = signedRequests.begin("job-provider-selection-update");
    let running: Extract<
      JobProviderSelectionWorkflow,
      { status: "running" }
    > | undefined;
    let requestSnapshot: ReturnType<typeof developerRequestSnapshot> | undefined;
    try {
      const body = buildUnsignedJobProviderSelectionUpdateBody({
        providerRefs: preparing.intendedProviderRefs
      });
      const signed = await buildSignedJsonBodyContext({
        method: "PUT",
        credential,
        url: buildJobProviderSelectionUpdateUrl(apiClientRef.current, {
          jobRef: preparing.scope.jobRef
        }),
        body,
        expectedApiOrigin: preparing.scope.apiOrigin,
        ports,
        scopeSecrets: [
          preparing.scope.jobRef,
          ...preparing.intendedProviderRefs
        ]
      });
      if (!signedRequests.isCurrent(request)) return;
      const currentCredential = readCredentialSession();
      const currentScope = readCurrentJobScope();
      if (
        currentCredential.credential !== credential ||
        currentCredential.revision !== credentialContext.revision ||
        currentScope === undefined ||
        !sameJobRequestScope(currentScope, preparing.scope)
      ) {
        jobProviderSelectionController.recordPreparationFailure(
          preparing,
          "The selected Job or signing credential changed before the provider selection update was sent. No request was sent."
        );
        return;
      }
      running = jobProviderSelectionController.recordHandoff(preparing);
      if (running === undefined) return;
      requestSnapshot = developerRequestSnapshot({
        owner: request.lease.owner,
        method: signed.signedRequest.method,
        url: signed.signedRequest.url,
        headers: signed.signedRequest.headers,
        secrets: signed.renderSecrets
      });
      if (!signedRequests.publishHandoff(requestSnapshot, request)) return;
      armUnloadRecovery();
      const result = await ports.runJobProviderSelectionUpdate({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: preparing.scope.apiOrigin,
        signal: request.lease.signal
      });
      if (!signedRequests.isCurrent(request)) return;
      const next = jobProviderSelectionController.recordUpdateResult(
        running,
        result
      );
      if (next === undefined) return;
      if (!signedRequests.publishSettlement({
        ...requestSnapshot,
        ...developerSnapshotFromJobProviderSelectionUpdateResult(
          result,
          signed.renderSecrets
        )
      }, request)) return;
    } catch (error) {
      if (!signedRequests.isCurrent(request)) return;
      if (running === undefined) {
        jobProviderSelectionController.recordPreparationFailure(
          preparing,
          safeSignedActionError(
            error,
            "Provider selection could not be prepared. No request was sent."
          )
        );
      } else {
        const next = jobProviderSelectionController.recordPortFailure(
          running,
          "The API may have received the provider selection update, but no outcome was received. The provider selection may already have changed. Load the current provider selection before making another change."
        );
        if (next !== undefined && requestSnapshot !== undefined) {
          signedRequests.publishSettlement({
            ...requestSnapshot,
            outcome: {
              kind: "client",
              cause: "port-failure",
              message:
                "The API may have received the provider selection update, but no outcome was received. The provider selection may already have changed."
            }
          }, request);
        }
      }
    } finally {
      signedRequests.release(request);
    }
  }

  function beginJobCancellation(target: JobCancellationTarget): boolean {
    return jobCancellationController.begin(
      readJobCancellationContext(),
      target
    ) !== undefined;
  }

  function keepSelectedJob(candidate: JobCancellationState): boolean {
    return candidate.status === "confirming" &&
      jobCancellationController.dismissConfirmation(candidate) !== undefined;
  }

  function confirmJobCancellation(candidate: JobCancellationState): boolean {
    if (readJobCancellation() !== candidate) return false;
    const preparing = jobCancellationController.prepare(
      readJobCancellationContext()
    );
    if (preparing === undefined) return false;
    void cancelJob(preparing);
    return true;
  }

  function retryJobCancellation(candidate: JobCancellationState): boolean {
    if (readJobCancellation() !== candidate) return false;
    const preparing = jobCancellationController.prepareRetry(
      readJobCancellationContext()
    );
    if (preparing === undefined) return false;
    void cancelJob(preparing);
    return true;
  }

  async function cancelJob(
    preparing: JobCancellationPreparing
  ) {
    const currentCredential = readCredentialSession();
    const credentialForRequest = currentCredential.credential;
    const currentApiClient = apiClientRef.current;
    const credentialReady = credentialCanSign(
      credentialForRequest,
      currentApiClient.origin
    );
    const failPreparation = (initialMessage: string, retryMessage: string) => {
      jobCancellationController.recordPreparationFailure(
        preparing,
        { initial: initialMessage, retry: retryMessage }
      );
    };
    if (preparing.apiOrigin !== currentApiClient.origin) {
      failPreparation(
        "The API origin changed. Refresh Jobs before starting a new cancellation.",
        "The earlier cancellation remains unconfirmed. Restore its API origin before retrying."
      );
      return;
    }
    if (
      credentialForRequest === null ||
      !credentialReady
    ) {
      failPreparation(
        "Import a valid signing credential before cancelling a Job.",
        "The earlier cancellation remains unconfirmed. Import its signing credential under an HTTPS API origin before retrying."
      );
      return;
    }
    if (credentialForRequest.principalRef !== preparing.actorRef) {
      failPreparation(
        "The signing credential changed before cancellation. No request was sent. Start again with the current credential.",
        `The earlier cancellation remains unconfirmed. Import a credential for ${preparing.actorRef} before retrying.`
      );
      return;
    }
    const currentCancellationScope = readCurrentProjectScope();
    if (
      currentCredential.revision !== preparing.credentialRevision ||
      currentCancellationScope === undefined ||
      !sameProjectRequestScope(
        currentCancellationScope,
        jobCancellationProjectScope(preparing)
      )
    ) {
      failPreparation(
        "The selected Job changed before cancellation. No request was sent. Refresh jobs and start again.",
        "The earlier cancellation remains unconfirmed. Restore its Project and signing principal before retrying."
      );
      return;
    }

    const request = signedRequests.begin("job-cancellation");
    let handoff: Readonly<{
      workflow: JobCancellationRunning;
      snapshot: JobCancellationDeveloperSnapshot;
    }> | null = null;
    try {
      const url = buildJobCancellationUrl(currentApiClient, preparing.jobRef);
      const signed = await buildSignedBodylessContext<"PUT">({
        method: "PUT",
        credential: credentialForRequest,
        url,
        expectedApiOrigin: preparing.apiOrigin,
        ports,
        scopeSecrets: [preparing.jobRef]
      });
      if (!signedRequests.isCurrent(request)) return;
      const handoffCredential = readCredentialSession();
      const handoffProjectScope = readCurrentProjectScope();
      if (
        jobCancellationController.admitPrepared(
          readJobCancellationContext(),
          preparing
        ) === undefined ||
        readCredentialImportOpen() ||
        apiClientRef.current.origin !== currentApiClient.origin ||
        handoffCredential.revision !== currentCredential.revision ||
        handoffCredential.revision !== preparing.credentialRevision ||
        handoffCredential.credential !== credentialForRequest ||
        !credentialCanSign(
          handoffCredential.credential,
          currentApiClient.origin
        ) ||
        handoffProjectScope === undefined ||
        !sameProjectRequestScope(
          handoffProjectScope,
          jobCancellationProjectScope(preparing)
        )
      ) {
        failPreparation(
          "The selected Job or signing credential changed before the cancellation was sent. No request was sent. Refresh jobs and start again.",
          "The earlier cancellation remains unconfirmed. Its retry was not sent because the selected Job or signing credential changed."
        );
        return;
      }
      const requestSnapshot = developerRequestSnapshot({
        owner: request.lease.owner,
        method: signed.signedRequest.method,
        url: signed.signedRequest.url,
        headers: signed.signedRequest.headers,
        secrets: signed.renderSecrets
      });
      const running = recordCancellationHandoff(
        preparing,
        requestSnapshot,
        request
      );
      if (running === undefined) return;
      handoff = { workflow: running, snapshot: requestSnapshot };
      armUnloadRecovery();
      const result = await ports.runJobCancellation({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: running.apiOrigin,
        expectedActorRef: preparing.actorRef,
        signal: request.lease.signal
      });
      if (!signedRequests.isCurrent(request)) return;
      const next = jobCancellationController.recordResult(running, result);
      if (next === undefined) {
        throw new Error("Job cancellation lost its active running attempt.");
      }
      if (!publishCancellationSettlement({
          ...requestSnapshot,
          ...developerSnapshotFromJobCancellationResult(
            result,
            signed.renderSecrets
          )
        }, request)) return;
      if (next.status === "committed") {
        const cancellationScope = jobCancellationProjectScope(preparing);
        const currentList = readJobList();
        const currentListScope = jobListRequestScope(currentList);
        if (
          currentListScope !== undefined &&
          sameProjectRequestScope(currentListScope, cancellationScope)
        ) {
          signedRequests.cancel("job-list");
        }
        applyJobDirectorySelection(
          jobDirectoryController.markJobCancelled(
            cancellationScope,
            preparing.jobRef
          )
        );
      }
    } catch (error) {
      if (!signedRequests.isCurrent(request)) return;
      if (handoff !== null) {
        if (readJobCancellation() !== handoff.workflow) throw error;
        const failed = jobCancellationController.recordPortFailure(
          handoff.workflow
        );
        if (failed === undefined) {
          throw new Error("Job cancellation lost its active running attempt.");
        }
        const outcome = {
          kind: "client" as const,
          cause: "port-failure" as const,
          message:
            "The API may have received the cancellation, but no outcome was received. The Job may already be cancelled."
        };
        publishCancellationSettlement(
          { ...handoff.snapshot, outcome },
          request
        );
      } else {
        failPreparation(
          safeSignedActionError(
            error,
            "Cancellation could not be prepared. No request was sent."
          ),
          "The earlier cancellation remains unconfirmed; its retry could not be prepared."
        );
      }
    } finally {
      signedRequests.release(request);
    }
  }

  function cancelJobCancellationPreparation(
    candidate: JobCancellationState
  ): boolean {
    if (
      candidate.status !== "preparing" ||
      readJobCancellation() !== candidate
    ) return false;
    signedRequests.cancel("job-cancellation");
    const cancelled = jobCancellationController.cancelPreparation(candidate);
    if (cancelled === undefined) {
      throw new Error("Job cancellation lost its preparing attempt.");
    }
    return true;
  }

  function stopWaitingForJobCancellation(
    candidate: JobCancellationState
  ): boolean {
    const runtime = readJobCancellation();
    if (candidate.status !== "running" || runtime !== candidate) return false;
    signedRequests.cancel("job-cancellation");
    const stopped = jobCancellationController.stopWaiting(candidate);
    if (stopped === undefined) {
      throw new Error("Job cancellation lost its active running attempt.");
    }
    return true;
  }

  function stopTrackingJobCancellation(candidate: JobCancellationState): boolean {
    if (
      candidate.status !== "unconfirmed" ||
      readJobCancellation() !== candidate
    ) return false;
    return jobCancellationController.stopTracking(candidate) !== undefined;
  }

  function acceptCancelledJobWithoutReceipt(
    candidate: JobCancellationState
  ): boolean {
    if (candidate.status !== "unconfirmed") return false;
    return jobCancellationController.acceptWithoutReceipt(
      candidate,
      readJobCancellationContext(),
      readJobList()
    ) !== undefined;
  }

  function resumeTrackingJobCancellation(
    candidate: JobCancellationState
  ): boolean {
    if (candidate.status !== "not-tracked") return false;
    const currentCredential = readCredentialSession();
    return jobCancellationController.resumeTracking(
      candidate,
      {
        apiOrigin: apiClientRef.current.origin,
        actorRef: currentCredential.credential?.principalRef ?? null,
        credentialImportOpen: readCredentialImportOpen()
      }
    ) !== undefined;
  }

  async function runExecutionAttemptListForSelectedJob(
    target: ExecutionAttemptListReadTarget
  ) {
    const currentCredential = readCredentialSession();
    const scope = readCurrentJobScope();
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(currentCredential.credential, currentApiClient.origin) ||
      scope === undefined
    ) return;
    const credential = currentCredential.credential;
    const attempt = executionAttemptController.beginRead(scope, target);
    if (attempt === undefined) return;
    const cursor = attempt.running.loadingCursor;
    const request = signedRequests.begin("execution-attempt-list");
    await signedRequests.executeRead({
      request,
      ownsRequest: () => executionAttemptController.ownsRead(attempt),
      prepare: () => {
        const url = buildJobExecutionAttemptListUrl(currentApiClient, {
          jobRef: scope.jobRef,
          limit: JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return buildSignedBodylessContext<"GET">({
          credential,
          url,
          expectedApiOrigin: scope.apiOrigin,
          ports,
          scopeSecrets: paginationRenderSecrets([scope.jobRef], cursor)
        });
      },
      invoke: (signed, signal) => ports.runJobExecutionAttemptList({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, signed) => {
        const update = executionAttemptController.completeRead(
          attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                cause: result.status === "malformed-success" ||
                    result.status === "response-too-large"
                  ? "malformed-response"
                  : "request-failure",
                message: redactedReadFailureMessage(result, signed.renderSecrets)
              }
        );
        if (update === undefined) {
          throw new Error(
            "Execution-attempt success lost its active read attempt."
          );
        }
        const outcome = developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          signed.renderSecrets
        );
        return outcome;
      },
      fail: (phase, error) => {
        const responseProcessingFailed = phase === "response-processing";
        const message = phase === "preparation"
          ? safeSignedActionError(
              error,
              "Execution-attempt request could not be prepared."
            )
          : responseProcessingFailed
            ? "Execution-attempt response could not be processed."
            : "Execution-attempt request failed after handoff.";
        const update = executionAttemptController.completeRead(attempt, {
          status: "error",
          cause: responseProcessingFailed
            ? "response-processing-failure"
            : "request-failure",
          message
        });
        if (update === undefined) {
          throw new Error(
            "Execution-attempt failure lost its active read attempt."
          );
        }
      }
    });
  }

  function refreshExecutionAttempts() {
    const scope = readCurrentJobScope();
    if (scope !== undefined) {
      void runExecutionAttemptListForSelectedJob(refreshTarget(scope));
    }
  }

  function continueExecutionAttempts() {
    const current = executionAttemptController.read();
    const target = executionAttemptPageTarget(current);
    if (target !== undefined) {
      void runExecutionAttemptListForSelectedJob(target);
      return;
    }
    if (current.status === "error" && current.retryCursor !== undefined) {
      retryExecutionAttempts();
    }
  }

  function retryExecutionAttempts() {
    const current = executionAttemptController.read();
    const target = executionAttemptPageTarget(current);
    if (
      current.status === "error" &&
      current.cause === "request-failure" &&
      current.retryCursor !== undefined &&
      target !== undefined
    ) {
      void runExecutionAttemptListForSelectedJob(target);
      return;
    }
    refreshExecutionAttempts();
  }

  async function runAnalysisResultListForSelectedJob(
    target: AnalysisResultListReadTarget
  ) {
    const currentCredential = readCredentialSession();
    const scope = readCurrentJobScope();
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(currentCredential.credential, currentApiClient.origin) ||
      scope === undefined
    ) return;
    const credential = currentCredential.credential;
    const started = analysisResultController.beginListRead(scope, target);
    if (started === undefined) return;
    const { attempt } = started;
    const cursor = attempt.running.loadingCursor;
    const request = signedRequests.begin("result-list");
    if (started.resultReadInvalidated) {
      signedRequests.cancel("result-read");
    }
    await signedRequests.executeRead({
      request,
      ownsRequest: () => analysisResultController.ownsListRead(attempt),
      prepare: () => {
        const url = buildJobAnalysisResultListUrl(currentApiClient, {
          jobRef: scope.jobRef,
          limit: JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return buildSignedBodylessContext<"GET">({
          credential,
          url,
          expectedApiOrigin: scope.apiOrigin,
          ports,
          scopeSecrets: paginationRenderSecrets([scope.jobRef], cursor)
        });
      },
      invoke: (signed, signal) => ports.runJobAnalysisResultList({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, signed) => {
        const update = analysisResultController.completeListRead(
          attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, signed.renderSecrets)
              }
        );
        if (update === undefined) {
          throw new Error("AnalysisResult-list success lost its active read attempt.");
        }
        if (update.resultReadInvalidated) {
          signedRequests.cancel("result-read");
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase, error) => {
        const message = phase === "preparation"
          ? safeSignedActionError(error, "Results could not be requested.")
          : "Results could not be requested.";
        const update = analysisResultController.completeListRead(attempt, {
          status: "error",
          message
        });
        if (update === undefined) {
          throw new Error("AnalysisResult-list failure lost its active read attempt.");
        }
      }
    });
  }

  function refreshAnalysisResults() {
    const scope = readCurrentJobScope();
    if (scope !== undefined) {
      void runAnalysisResultListForSelectedJob(refreshTarget(scope));
    }
  }

  function continueAnalysisResults() {
    const target = analysisResultPageTarget(analysisResultController.read().list);
    if (target !== undefined) {
      void runAnalysisResultListForSelectedJob(target);
    }
  }

  function retrySelectedAnalysisResult() {
    const current = analysisResultController.read();
    const target = analysisResultReadRetryTarget(current.list, current.read);
    if (target !== undefined) {
      void openAnalysisResultRef(target.item.analysisResultRef);
    }
  }

  async function openAnalysisResultRef(analysisResultRef: AnalysisResultRef) {
    const scope = readCurrentJobScope();
    if (scope === undefined) return;
    const currentCredential = readCredentialSession();
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(currentCredential.credential, currentApiClient.origin)
    ) return;
    const credential = currentCredential.credential;
    const attempt = analysisResultController.beginResultReadRef(scope, analysisResultRef);
    if (attempt === undefined) return;
    const request = signedRequests.begin("result-read");
    const { item } = attempt;
    const attemptScope = analysisResultReadRequestScope(attempt.running);
    if (attemptScope === undefined) {
      throw new Error("AnalysisResult read attempt lost its request scope.");
    }
    const jobRef = attemptScope.jobRef;
    const expected = {
      jobRef,
      analysisResultRef: item.analysisResultRef,
      executionAttemptRef: item.executionAttemptRef,
      resultSchemaId: item.resultSchemaId,
      resultFingerprint: item.resultFingerprint,
      resultByteLength: item.resultByteLength,
      createdAt: item.createdAt
    };
    await signedRequests.executeRead({
      request,
      ownsRequest: () => analysisResultController.ownsResultRead(attempt),
      prepare: () => {
        const url = buildJobAnalysisResultReadUrl(currentApiClient, {
          jobRef,
          analysisResultRef: item.analysisResultRef
        });
        return buildSignedBodylessContext<"GET">({
          credential,
          url,
          expectedApiOrigin: attemptScope.apiOrigin,
          ports,
          scopeSecrets: [
            jobRef,
            item.analysisResultRef,
            item.executionAttemptRef,
            item.resultFingerprint
          ]
        });
      },
      invoke: (signed, signal) => ports.runJobAnalysisResultRead(
        {
          signedRequest: signed.signedRequest,
          expectedApiOrigin: attemptScope.apiOrigin,
          signal
        },
        expected
      ),
      accept: (result, signed) => {
        const update = analysisResultController.completeResultRead(
          attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, signed.renderSecrets)
              }
        );
        if (update === undefined) {
          throw new Error("AnalysisResult read lost its active read attempt.");
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase, error) => {
        const message = phase === "preparation"
          ? safeSignedActionError(error, "Selected result could not be read.")
          : "Selected result could not be read.";
        const update = analysisResultController.completeResultRead(attempt, {
          status: "error",
          message
        });
        if (update === undefined) {
          throw new Error("AnalysisResult read failure lost its active read attempt.");
        }
      }
    });
  }

  function submitJobCreate(candidate: JobCreateWorkflow) {
    const currentCredential = readCredentialSession();
    const currentApiClient = apiClientRef.current;
    const liveProjectScope = readCurrentProjectScope();
    const candidateAnalysisKindSelectionAdmitted =
      candidate.tag === "editing" &&
      liveProjectScope !== undefined &&
      candidate.draft.analysisKindRef !== null &&
      analysisKindController.selectionTarget(
        liveProjectScope,
        candidate.draft.analysisKindRef
      ) !== undefined;
    const admission = jobCreateStartAdmission({
      workflow: candidate,
      currentWorkflow: readJobCreate(),
      credential: currentCredential.credential,
      credentialImportOpen: readCredentialImportOpen(),
      apiOrigin: currentApiClient.origin,
      projectLoading: projectDiscoveryRefreshRunning(readProjectDiscovery()),
      scope: liveProjectScope,
      analysisKindSelectionAdmitted: candidateAnalysisKindSelectionAdmitted
    });
    if (admission.status === "blocked") return;
    let prepared: PreparedJobCreateAttempt;
    try {
      prepared = prepareJobCreateContext({
        actorRef: admission.credential.principalRef,
        apiClient: currentApiClient,
        draft: admission.workflow.draft,
        projectRef: admission.scope.projectRef
      });
    } catch (error) {
      if (admission.workflow.tag === "editing") {
        jobCreateController.recordPreparationFailure(
          admission.workflow,
          safeJobCreateActionError(error)
        );
      }
      return;
    }
    if (admission.workflow.tag !== "editing") {
      throw new Error("Job-create admission produced a non-editing workflow.");
    }
    const signing = jobCreateController.beginSigning(admission.workflow, prepared);
    if (signing === undefined) {
      throw new Error("Job-create signing lost its editable candidate.");
    }
    void executeJobCreateSigning(signing);
  }

  function retrySameJobSubmission(candidate: JobCreateRetryCandidate) {
    const current = currentJobCreateRetryDecision();
    if (
      current.status !== "ready" ||
      current.workflow !== candidate
    ) return;
    signedRequests.cancel("job-create-observation");
    const signing = jobCreateController.beginRetry(candidate, {
      apiOrigin: apiClientRef.current.origin,
      actorRef: readCredentialSession().credential?.principalRef ?? null,
      credentialImportOpen: readCredentialImportOpen()
    });
    if (signing === undefined) return;
    void executeJobCreateSigning(signing);
  }

  async function executeJobCreateSigning(
    signing: JobCreateSigningWorkflow
  ) {
    const request = signedRequests.begin("job-create");
    const credentialContext = readCredentialSession();
    const currentCredential = credentialContext.credential;
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(currentCredential, currentApiClient.origin)
    ) {
      jobCreateController.recordSigningFailure(
        signing,
        "Enter a valid HTTPS signing credential before creating a job. No request was sent."
      );
      signedRequests.release(request);
      return;
    }
    if (currentCredential.principalRef !== signing.attempt.actorRef) {
      jobCreateController.recordSigningFailure(
        signing,
        `Import a credential for ${signing.attempt.actorRef} before continuing. No request was sent.`
      );
      signedRequests.release(request);
      return;
    }

    let signedJobCreate: SignedJobCreateContext;
    try {
      signedJobCreate = await buildSignedJobCreateContext({
        credential: currentCredential,
        prepared: signing.attempt,
        expectedApiOrigin: currentApiClient.origin,
        ports
      });
    } catch (error) {
      if (!signedRequests.isCurrent(request)) return;
      jobCreateController.recordSigningFailure(
        signing,
        safeJobCreateActionError(error)
      );
      signedRequests.release(request);
      return;
    }
    if (!signedRequests.isCurrent(request)) return;

    const requestSnapshot = developerRequestSnapshot({
      owner: request.lease.owner,
      method: signedJobCreate.signedRequest.method,
      url: signedJobCreate.signedRequest.url,
      headers: signedJobCreate.signedRequest.headers,
      secrets: signedJobCreate.renderSecrets
    });
    const awaiting = recordJobCreateHandoffRuntime(
      signing,
      requestSnapshot,
      request
    );
    if (awaiting === undefined) {
      signedRequests.release(request);
      return;
    }
    let result: JobCreateResult;
    try {
      armUnloadRecovery();
      result = await ports.runJobCreate({
        signedRequest: signedJobCreate.signedRequest,
        expectedApiOrigin: currentApiClient.origin,
        expectedActorRef: signing.attempt.actorRef,
        signal: request.lease.signal
      });
    } catch {
      if (!signedRequests.isCurrent(request)) return;
      const failureMessage =
        "The API may have received the submission, but no outcome was received. The Job may have been created. Retry the same submission.";
      const failureSnapshot: JobCreateDeveloperSnapshot = {
        ...requestSnapshot,
        outcome: {
          kind: "client",
          cause: "port-failure",
          message:
            "The API may have received the submission, but no outcome was received. The Job may have been created."
        }
      };
      recordJobCreatePortFailureAndDetails(
        awaiting,
        failureSnapshot,
        request,
        failureMessage
      );
      return;
    } finally {
      signedRequests.release(request);
    }
    if (!signedRequests.isCurrent(request)) return;

    const recorded = recordJobCreateSettledAndDetails(
      awaiting,
      result,
      {
        ...requestSnapshot,
        ...developerSnapshotFromJobCreateResult(
          result,
          signedJobCreate.renderSecrets
        )
      },
      request
    );
    if (!recorded) return;
  }

  /**
   * Hands the committed receipt to the selected-Job workflow only on request;
   * that established workflow then performs its normal detail and result reads.
   */
  function openCommittedJob() {
    const current = readJobCreate();
    if (current.tag !== "committed") return;
    const scope = readCurrentProjectScope();
    const snapshot = committedJobCreateSnapshot(current);
    if (
      scope === undefined ||
      scope.projectRef !== current.response.projectRef ||
      snapshot === undefined
    ) return;
    signedRequests.cancel("job-list");
    applyJobDirectorySelection(
      jobDirectoryController.selectCandidate(
        selectJobSnapshot(scope, snapshot),
        { resetList: true }
      )
    );
  }

  function currentJobCreateObservationDecision(): JobCreateObservationDecision {
    const currentCredential = readCredentialSession();
    const currentApiOrigin = apiClientRef.current.origin;
    return jobCreateController.observationDecision({
      apiOrigin: currentApiOrigin,
      actorRef: currentCredential.credential?.principalRef ?? null,
      credentialImportOpen: readCredentialImportOpen(),
      credentialReady:
        credentialCanSign(currentCredential.credential, currentApiOrigin)
    });
  }

  function currentJobCreateRetryDecision(): JobCreateRetryDecision {
    const currentCredential = readCredentialSession();
    return jobCreateController.retryDecision({
      apiOrigin: apiClientRef.current.origin,
      actorRef: currentCredential.credential?.principalRef ?? null,
      credentialImportOpen: readCredentialImportOpen()
    });
  }

  async function checkJobCreateReference(
    candidate: JobCreateObservationDecision
  ) {
    const decision = currentJobCreateObservationDecision();
    const currentCredential = readCredentialSession().credential;
    const currentApiClient = apiClientRef.current;
    if (
      candidate.status !== "ready" ||
      decision.status !== "ready" ||
      decision.attempt !== candidate.attempt ||
      currentCredential === null ||
      readJobCreateObservation().status === "running"
    ) return;
    const { attempt } = decision;
    const request = signedRequests.begin("job-create-observation");
    const observation = jobCreateController.beginObservation(decision, {
      apiOrigin: currentApiClient.origin,
      actorRef: currentCredential.principalRef,
      credentialImportOpen: readCredentialImportOpen(),
      credentialReady: credentialCanSign(currentCredential, currentApiClient.origin)
    });
    if (observation === undefined) {
      signedRequests.release(request);
      return;
    }
    const ownsRequest = () => jobCreateController.ownsObservation(observation);
    await signedRequests.executeRead({
      request,
      ownsRequest,
      prepare: () => {
        const url = buildJobReadUrl(currentApiClient, {
          jobRef: attempt.draft.identity.jobRef
        });
        return buildSignedBodylessContext<"GET">({
          credential: currentCredential,
          url,
          expectedApiOrigin: currentApiClient.origin,
          ports,
          scopeSecrets: [
            attempt.actorRef,
            attempt.projectRef,
            attempt.draft.identity.jobRef,
            attempt.draft.identity.operationRef
          ]
        });
      },
      invoke: (signed, signal) => ports.runJobRead({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: currentApiClient.origin,
        signal
      }),
      accept: (result, signed) => {
        if (result.status !== "success") {
          jobCreateController.recordObservationFailure(observation, {
            ...(result.status === "problem"
              ? { httpStatus: result.httpStatus }
              : {}),
            message: redactedReadFailureMessage(result, signed.renderSecrets)
          });
          return developerSnapshotFromResult(result, signed.renderSecrets);
        }
        const observed = jobCreateController.recordObservationSuccess(
          observation,
          result.response
        );
        if (observed?.tag === "observed") {
          const scope = readCurrentProjectScope();
          if (scope?.projectRef === observed.snapshot.projectRef) {
            const selected = selectJobRead(
              jobSelectionTarget(scope, attempt.draft.identity.jobRef),
              result.response
            );
            if (selected !== undefined) {
              applyJobDirectorySelection(
                jobDirectoryController.selectCandidate(selected)
              );
            }
          }
        }
        return observed?.tag === "collision"
          ? developerSnapshotFromReadUpdate(result, {
              cause: "aggregation-conflict",
              responseStatus: result.httpStatus,
              message: jobCreateMessage(observed)
            }, signed.renderSecrets)
          : developerSnapshotFromResult(result, signed.renderSecrets);
      },
      fail: (phase, error) => {
          jobCreateController.recordObservationFailure(observation, {
            message: phase === "preparation"
              ? safeSignedActionError(
                  error,
                  "Job reference could not be checked."
                )
              : "Job reference could not be checked."
          });
      }
    });
  }

  function cancelJobCreatePreparation(candidate: JobCreateSigningWorkflow) {
    if (readJobCreate() !== candidate) return;
    signedRequests.cancel("job-create");
    jobCreateController.recordSigningFailure(
      candidate,
      candidate.resume.tag === "editing"
        ? "Preparation cancelled. Nothing was sent."
        : "Retry preparation cancelled."
    );
  }

  function stopWaitingForJobSubmission(candidate: JobCreateAwaitingWorkflow) {
    if (readJobCreate() !== candidate) return;
    signedRequests.cancel("job-create");
    jobCreateController.stopWaiting(candidate);
  }

  function stopTrackingJobSubmission(candidate: JobCreateStopTrackingCandidate) {
    if (readJobCreate() !== candidate) return;
    signedRequests.cancel("job-create-observation");
    jobCreateController.stopTracking(candidate);
  }

  function resumeTrackingJobSubmission(candidate: JobCreateResumeTrackingCandidate) {
    const currentCredential = readCredentialSession().credential;
    if (readJobCreate() !== candidate) return;
    jobCreateController.resumeTracking(candidate, {
      apiOrigin: apiClientRef.current.origin,
      actorRef: currentCredential?.principalRef ?? null,
      credentialImportOpen: readCredentialImportOpen()
    });
  }

  function startDifferentJobSubmission(candidate: JobCreateStartDifferentCandidate) {
    if (readJobCreate() !== candidate) return;
    const nextIdentity = ports.createJobSubmissionIdentity();
    signedRequests.cancel("job-create");
    signedRequests.cancel("job-create-observation");
    jobCreateController.startDifferent(candidate, nextIdentity);
  }

  const signingReadiness = credentialSigningReadiness(
    credential,
    apiClient.origin
  );
  const currentCredentialScope = credentialSessionRequestScope(
    credentialSession,
    apiClient.origin
  );
  const currentAuthenticationVerificationEpoch =
    authenticationVerificationEpoch(
      apiClient.origin,
      credentialRevision
    );
  const authenticationVerification =
    authenticationVerificationStateForEpoch(
      authenticationVerificationState,
      currentAuthenticationVerificationEpoch
    );
  const credentialLockedBySignedMutation = signedMutationLocksCredential();
  const credentialChangeLocked = credentialLockedBySignedMutation ||
    credentialPersistence.busy;
  const signingModel = signingPanelModel({
    credential: signingCredentialFacts(credential),
    importWorkflow: credentialSession.importWorkflow,
    persistence: credentialPersistence.state,
    credentialChangeLocked,
    credentialLockedBySignedMutation
  });
  const credentialImportOpen = signingModel.importOpen;
  const currentProjectScope = admittedProjectRequestScope(
    currentCredentialScope,
    projectSelection
  );
  const currentJobScope = admittedJobRequestScope(
    currentProjectScope,
    jobSelection
  );
  const currentCancellationContext: JobCancellationContext = {
    apiOrigin: apiClient.origin,
    actorRef: credential?.principalRef ?? null,
    scope: currentProjectScope,
    selectedJob: selectedJobState,
    credentialReady: credentialCanSign(credential, apiClient.origin),
    credentialImportOpen
  };
  const cancellationTarget = jobCancellationController.target(
    currentCancellationContext
  );
  const cancellationConfirmable = jobCancellationController.canPrepare(
    currentCancellationContext
  );
  const jobCreateObservationAdmission = jobCreateController.observationDecision({
      apiOrigin: apiClient.origin,
      actorRef: credential?.principalRef ?? null,
      credentialImportOpen,
      credentialReady: signingReadiness === "ready"
    });
  const jobCreateRetry = jobCreateController.retryDecision({
    apiOrigin: apiClient.origin,
    actorRef: credential?.principalRef ?? null,
    credentialImportOpen
  });
  const cancellationRetryBlock = jobCancellationController.retryBlock(
    currentCancellationContext
  );
  const cancellationObservation = jobCancellationController.currentObservation(
    currentCancellationContext,
    jobList
  );
  const tabLocalMutationRecovery =
    jobCreateHasTabLocalRecovery(jobCreate) ||
    jobCancellationHasTabLocalRecovery(jobCancellation) ||
    jobDescriptionUpdateHasTabLocalRecovery(jobDescriptionUpdate) ||
    jobProviderSelectionHasTabLocalRecovery(jobProviderSelection) ||
    jobProviderSelectionRecoveryState !== null;
  useLayoutEffect(() => {
    syncUnloadRecoveryListener(tabLocalMutationRecovery);
  }, [tabLocalMutationRecovery, syncUnloadRecoveryListener]);
  useLayoutEffect(
    () => () => syncUnloadRecoveryListener(false),
    [syncUnloadRecoveryListener]
  );
  useEffect(() => {
    if (
      jobCreateObservationAdmission.status === "ready" &&
      jobCreate.tag === "unconfirmed" &&
      jobCreateObservation.status === "idle"
    ) {
      void checkJobCreateReference(jobCreateObservationAdmission);
    }
  }, [
    jobCreateObservation,
    jobCreateObservationAdmission,
    jobCreate.tag
  ]);
  const currentJobCreateDraft = jobCreateDraft(jobCreate);
  const currentAnalysisKindSelection =
    currentProjectScope === undefined ||
      currentJobCreateDraft.analysisKindRef === null
      ? undefined
      : analysisKindController.selectionTarget(
          currentProjectScope,
          currentJobCreateDraft.analysisKindRef
        );
  const analysisKindSelectionAdmitted =
    jobCreate.tag === "editing" &&
    currentAnalysisKindSelection !== undefined;
  const currentAnalysisProviderScope = admittedAnalysisProviderRequestScope(
    currentProjectScope,
    currentAnalysisKindSelection
  );
  const projectScopeModel = projectScopePanelModel({
    projectDiscovery,
    analysisKindDiscovery,
    selectedProjectRef: projectRef,
    selectedAnalysisKindRef: currentJobCreateDraft.analysisKindRef,
    projectSelectionLocked:
      !jobCreateCanChangeScope(jobCreate) ||
      jobCancellationLocksProjectScope(jobCancellation) ||
      jobDescriptionUpdateLocksContext(jobDescriptionUpdate) ||
      jobProviderSelectionMutationLocksContext(jobProviderSelection),
    analysisKindSelectionDisabled: !jobCreateCanEdit(jobCreate),
    frozenRecoveryProjectRef:
      (jobCreate.tag === "unconfirmed" || jobCreate.tag === "not-tracked") &&
      projectRef === null
        ? jobCreate.attempt.projectRef
        : null
  });
  const projectScopePanel: ProjectScopePanelProps = {
    model: projectScopeModel,
    actions: {
      onRefreshProjects: refreshProjects,
      onContinueProjects: continueProjects,
      onSelectProject: selectDiscoveredProjectRef,
      onRefreshAnalysisKinds: refreshAnalysisKinds,
      onContinueAnalysisKinds: continueAnalysisKinds,
      onSelectAnalysisKind: selectAnalysisKindRef
    }
  };
  const analysisProviderPanel: AnalysisProviderDirectoryPanelProps = {
    model: analysisProviderDirectoryPanelModel({
      state: analysisProviderDiscovery,
      currentScope: currentAnalysisProviderScope
    }),
    actions: {
      onRefresh: refreshAnalysisProviders,
      onContinue: continueAnalysisProviders
    }
  };
  const jobListPanel: JobListPanelProps = {
    model: jobListPanelModel({
      state: jobList,
      currentScope: currentProjectScope,
      selectedJobRef: selectedJobState?.target.selection ?? null,
      selectionDisabled:
        jobDescriptionUpdateLocksContext(jobDescriptionUpdate) ||
        jobProviderSelectionMutationLocksContext(jobProviderSelection),
      selectedProjectRef: projectRef,
      refresh: jobListRefreshView(jobListRefreshAdmission(
        jobList,
        jobDescriptionUpdate,
        currentProjectScope
      ))
    }),
    actions: {
      onRefresh: refreshJobs,
      onContinue: continueJobs,
      onSelect: selectRetainedJobRef
    }
  };
  const renderedJobCreateStart = jobCreateStartView(jobCreateStartAdmission({
    workflow: jobCreate,
    currentWorkflow: jobCreate,
    credential,
    credentialImportOpen,
    apiOrigin: apiClient.origin,
    projectLoading: projectDiscoveryRefreshRunning(projectDiscovery),
    scope: currentProjectScope,
    analysisKindSelectionAdmitted
  }));
  const jobCreateModel = jobCreatePanelModel({
    workflow: jobCreate,
    retry: jobCreateRetry,
    observation: jobCreateObservation,
    observationDecision: jobCreateObservationAdmission,
    start: renderedJobCreateStart,
    selectedProjectRef: projectRef,
    currentProjectRef: currentProjectScope?.projectRef ?? null,
    apiOrigin: apiClient.origin,
    currentPrincipalRef: credential?.principalRef ?? null,
    credentialImportOpen
  });
  const jobCreatePanel: JobCreatePanelPresentation = {
    model: jobCreateModel,
    actions: {
      onDescriptionChange: (description) => {
        if (jobCreate.tag === "editing" || jobCreate.tag === "rejected") {
          updateJobCreateDescription(jobCreate, description);
        }
      },
      onSpecificationChange: (specification) => {
        if (jobCreate.tag === "editing" || jobCreate.tag === "rejected") {
          updateJobCreateSpecification(jobCreate, specification);
        }
      },
      onRetrySameSubmission: () => {
        if (jobCreate.tag === "rejected" || jobCreate.tag === "unconfirmed") {
          retrySameJobSubmission(jobCreate);
        }
      },
      onCheckReference: () => {
        void checkJobCreateReference(jobCreateObservationAdmission);
      },
      onCancelPreparation: () => {
        if (jobCreate.tag === "signing") cancelJobCreatePreparation(jobCreate);
      },
      onStopWaiting: () => {
        if (jobCreate.tag === "awaiting-confirmation") stopWaitingForJobSubmission(jobCreate);
      },
      onStopTracking: () => {
        if (jobCreate.tag === "unconfirmed") stopTrackingJobSubmission(jobCreate);
      },
      onResumeTracking: () => {
        if (jobCreate.tag === "not-tracked") resumeTrackingJobSubmission(jobCreate);
      },
      onStartDifferentSubmission: () => {
        if (jobCreate.tag === "not-tracked" || jobCreate.tag === "collision") {
          startDifferentJobSubmission(jobCreate);
        }
      },
      onStartNewSubmission: () => {
        if (jobCreate.tag === "committed" || jobCreate.tag === "observed") {
          startNewJobSubmission(jobCreate);
        }
      },
      onOpenCreatedJob: openCommittedJob,
      onSubmit: () => submitJobCreate(jobCreate)
    }
  };
  const descriptionUpdateDisabled = jobDescriptionUpdateStartAdmission({
    credential,
    credentialImportOpen,
    scope: currentJobScope,
    selectedJob: selectedJobState,
    jobList,
    update: jobDescriptionUpdate
  }).status === "blocked";
  const currentDescriptionTarget = jobDescriptionUpdateTarget(currentJobScope);
  const renderedDescriptionUpdate = jobDescriptionUpdate;
  const jobScopedPanels = () => {
    const selectedJobDetailsPanel: SelectedJobDetailsPanelProps = {
      model: selectedJobDetailsPanelModel({
      selectedJob: selectedJobState,
      detailRead: selectedJobRead,
      descriptionUpdate: renderedDescriptionUpdate,
      descriptionTarget: currentDescriptionTarget,
      descriptionUpdateBlocked: descriptionUpdateDisabled
    }),
    actions: {
      onSaveDescription: (description) => {
        void updateSelectedJobDescription(description);
      },
      onCancelDescriptionPreparation: () => {
        if (renderedDescriptionUpdate.status === "preparing") {
          cancelDescriptionUpdatePreparation(renderedDescriptionUpdate);
        }
      },
      onPauseDescriptionRecovery: () => {
        if (renderedDescriptionUpdate.status === "unconfirmed") {
          stopTrackingDescriptionUpdate(renderedDescriptionUpdate);
        }
      },
      onResumeDescriptionRecovery: () => {
        if (renderedDescriptionUpdate.status === "not-tracked") {
          resumeTrackingDescriptionUpdate(renderedDescriptionUpdate);
        }
      },
      onDiscardDescriptionRecovery: () => {
        if (renderedDescriptionUpdate.status === "not-tracked") {
          discardDescriptionUpdateRecovery(renderedDescriptionUpdate);
        }
      },
      onReadSpecification: () => {
        const selected = readSelectedJobState();
        if (selected !== undefined) void readSelectedJobDetails(selected);
      }
      }
    };
    const renderedCancellation = jobCancellation;
    const renderedCancellationTarget = cancellationTarget;
    const jobCancellationPanel: JobCancellationPanelProps = {
      model: jobCancellationPanelModel({
      selectedJob: selectedJobState,
      state: renderedCancellation,
      beginAvailable: renderedCancellationTarget !== undefined,
      confirmationAllowed: cancellationConfirmable,
      retryBlock: cancellationRetryBlock,
      observation: cancellationObservation,
      currentApiOrigin: apiClient.origin,
      currentPrincipalRef: credential?.principalRef ?? null,
      credentialImportOpen
    }),
      actions: {
      onBegin: () => {
        if (renderedCancellationTarget !== undefined) {
          return beginJobCancellation(renderedCancellationTarget);
        }
        return false;
      },
      onKeep: () => {
        if (renderedCancellation.status === "confirming") {
          return keepSelectedJob(renderedCancellation);
        }
        return false;
      },
      onConfirm: () => {
        if (renderedCancellation.status === "confirming") {
          return confirmJobCancellation(renderedCancellation);
        }
        return false;
      },
      onRetry: () => {
        if (renderedCancellation.status === "unconfirmed") {
          return retryJobCancellation(renderedCancellation);
        }
        return false;
      },
      onCancelPreparation: () => {
        if (renderedCancellation.status === "preparing") {
          return cancelJobCancellationPreparation(renderedCancellation);
        }
        return false;
      },
      onStopWaiting: () => {
        if (renderedCancellation.status === "running") {
          return stopWaitingForJobCancellation(renderedCancellation);
        }
        return false;
      },
      onPauseRecovery: () => {
        if (renderedCancellation.status === "unconfirmed") {
          return stopTrackingJobCancellation(renderedCancellation);
        }
        return false;
      },
      onDiscardReceiptRecovery: () => {
        if (renderedCancellation.status === "unconfirmed") {
          return acceptCancelledJobWithoutReceipt(renderedCancellation);
        }
        return false;
      },
      onResumeRecovery: () => {
        if (renderedCancellation.status === "not-tracked") {
          return resumeTrackingJobCancellation(renderedCancellation);
        }
        return false;
      },
      onDiscardRecovery: () => {
        if (renderedCancellation.status === "not-tracked") {
          return jobCancellationController.discardRecovery(
            renderedCancellation
          ) !== undefined;
        }
        return false;
      }
      }
    };
    const renderedProviderSelection = jobProviderSelection;
    const selectedJobResourceSelection: SelectedJobResourceSelection =
      selectedJobState?.observation === "conflicted"
        ? { identityConflictJobRef: selectedJobState.target.selection }
        : currentJobScope === undefined
          ? {}
          : { currentJobScope };
    const jobProviderSelectionPanel: JobProviderSelectionPanelProps = {
      model: jobProviderSelectionPanelModel({
        state: jobProviderSelectionState,
        selection: selectedJobResourceSelection,
        availableProviders: currentAnalysisProviderScope === undefined ||
            selectedJobState === undefined ||
            selectedJobState.snapshot.analysisKindRef !== currentAnalysisProviderScope.analysisKindRef
          ? []
          : analysisProviderController.itemsForScope(currentAnalysisProviderScope)
      }),
      actions: {
        onRead: () => { void readSelectedJobProviderSelection(); },
        onBeginEdit: () => {
          if (renderedProviderSelection.status === "ready" ||
              renderedProviderSelection.status === "committed" ||
              renderedProviderSelection.status === "rejected" ||
              renderedProviderSelection.status === "observed") {
            beginSelectedJobProviderSelectionEdit(renderedProviderSelection);
          }
        },
        onToggleProvider: (providerRef, selected) => {
          if (renderedProviderSelection.status !== "draft") return;
          const next = selected
            ? [...renderedProviderSelection.draftProviderRefs, providerRef]
            : renderedProviderSelection.draftProviderRefs.filter((ref) => ref !== providerRef);
          setSelectedJobProviderSelectionDraft(renderedProviderSelection, next);
        },
        onClearDraft: () => {
          if (renderedProviderSelection.status === "draft") {
            setSelectedJobProviderSelectionDraft(renderedProviderSelection, []);
          }
        },
        onPreview: () => {
          if (renderedProviderSelection.status === "draft") {
            previewSelectedJobProviderSelection(renderedProviderSelection);
          }
        },
        onCancelEdit: () => {
          if (renderedProviderSelection.status === "draft" ||
              renderedProviderSelection.status === "preview-replace" ||
              renderedProviderSelection.status === "preview-clear" ||
              renderedProviderSelection.status === "preparation-failed") {
            cancelSelectedJobProviderSelectionEdit(renderedProviderSelection);
          }
        },
        onConfirm: () => {
          if (renderedProviderSelection.status === "preview-replace" ||
              renderedProviderSelection.status === "preview-clear") {
            confirmSelectedJobProviderSelection(renderedProviderSelection);
          }
        }
      }
    };
    const executionAttemptsPanel: ExecutionAttemptsPanelProps = {
      model: executionAttemptsPanelModel({
        state: executionAttempts,
        selection: selectedJobResourceSelection
      }),
      actions: {
        onRefresh: refreshExecutionAttempts,
        onContinue: continueExecutionAttempts
      }
    };
    const analysisResultsPanel: AnalysisResultsPanelProps = {
      model: analysisResultsPanelModel({
        state: analysisResultState,
        selection: selectedJobResourceSelection
      }),
      actions: {
        onRefresh: refreshAnalysisResults,
        onContinue: continueAnalysisResults,
        onOpen: (analysisResultRef) => {
          void openAnalysisResultRef(analysisResultRef);
        },
        onRetryRead: retrySelectedAnalysisResult
      }
    };
    return Object.freeze({
      selectedJobDetailsPanel,
      jobCancellationPanel,
      jobProviderSelectionPanel,
      executionAttemptsPanel,
      analysisResultsPanel
    });
  };
  return (
    <div className="workspace-sections">
      <SigningPanel
        ref={signingPanelRef}
        model={signingModel}
        actions={{
          onRemember: rememberCurrentCredential,
          onKeepSessionOnly: () => {
            const current = credentialSessionController.read().credential;
            if (current !== null) {
              void credentialPersistence.keepSessionOnly(current);
            }
          },
          onBeginReplacement: beginCredentialImport,
          onForget: () => void forgetCredential(),
          onFileSelected: (file) => void handleCredentialFileSelected(file),
          onDraftChanged: updateCredentialJsonDraft,
          onCredentialTextPasted: handleCredentialTextPaste,
          onImportDraft: importCredentialJsonDraft,
          onCancelImport: cancelCredentialImport
        }}
      />
      <AuthenticationVerificationPanel
        state={authenticationVerification}
        onVerify={() => void verifyAuthentication()}
      />
      {tabLocalMutationRecovery ? (
        <p className="message-warning" role="alert">
          Recovery information for an unfinished change is stored only in this
          tab. Reloading or closing the tab discards it.
        </p>
      ) : null}
      {/* Keep workflow and request state mounted when only its view fails. */}
      <FeatureErrorBoundary
        failureMessage="Any request already in progress continues, and recovery information is preserved."
        label="Workspace controls"
        retryLabel="Try again"
      >
        <WorkspaceControls
        signingReadiness={signingReadiness}
        projectScopePanel={projectScopePanel}
        analysisProviderPanel={analysisProviderPanel}
        jobListPanel={jobListPanel}
        jobScopedPanels={jobScopedPanels}
        jobCreatePanel={jobCreatePanel}
        developerRequestHistory={developerRequestHistory}
        />
      </FeatureErrorBoundary>
    </div>
  );
}

function WorkspaceControls({
  signingReadiness,
  projectScopePanel,
  analysisProviderPanel,
  jobListPanel,
  jobScopedPanels,
  jobCreatePanel,
  developerRequestHistory
}: {
  signingReadiness: SigningReadiness;
  projectScopePanel: ProjectScopePanelProps;
  analysisProviderPanel: AnalysisProviderDirectoryPanelProps;
  jobListPanel: JobListPanelProps;
  jobScopedPanels: () => Readonly<{
    selectedJobDetailsPanel: SelectedJobDetailsPanelProps;
    jobCancellationPanel: JobCancellationPanelProps;
    jobProviderSelectionPanel: JobProviderSelectionPanelProps;
    executionAttemptsPanel: ExecutionAttemptsPanelProps;
    analysisResultsPanel: AnalysisResultsPanelProps;
  }>;
  jobCreatePanel: JobCreatePanelPresentation;
  developerRequestHistory: readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
}) {
  const latestDeveloperRequest = developerRequestHistory[0];
  const earlierDeveloperRequests = developerRequestHistory.slice(1);

  if (signingReadiness === "credential-required") {
    return null;
  }

  if (signingReadiness === "https-required") {
    return <p role="alert">Signed requests require an HTTPS API origin.</p>;
  }

  const {
    selectedJobDetailsPanel,
    jobCancellationPanel,
    jobProviderSelectionPanel,
    executionAttemptsPanel,
    analysisResultsPanel
  } = jobScopedPanels();
  return (
    <>
      <ProjectScopePanel
        model={projectScopePanel.model}
        actions={projectScopePanel.actions}
      />
      <JobCreatePanel
        model={jobCreatePanel.model}
        actions={jobCreatePanel.actions}
      />
      <AnalysisProviderDirectoryPanel
        model={analysisProviderPanel.model}
        actions={analysisProviderPanel.actions}
      />
      <JobListPanel model={jobListPanel.model} actions={jobListPanel.actions} />
      <section className="workspace-panel" aria-label="Selected Job">
        <SelectedJobDetailsPanel
          model={selectedJobDetailsPanel.model}
          actions={selectedJobDetailsPanel.actions}
        />
        <JobCancellationPanel
          model={jobCancellationPanel.model}
          actions={jobCancellationPanel.actions}
        />
      </section>
      <JobProviderSelectionPanel
        model={jobProviderSelectionPanel.model}
        actions={jobProviderSelectionPanel.actions}
      />
      <ExecutionAttemptsPanel
        model={executionAttemptsPanel.model}
        actions={executionAttemptsPanel.actions}
      />
      <AnalysisResultsPanel
        model={analysisResultsPanel.model}
        actions={analysisResultsPanel.actions}
      />
      <details className="developer-panel">
        <summary>Developer details</summary>
        <div className="developer-panel-body">
          <div className="developer-panel-explanation">
            <p>
              Up to {DEVELOPER_REQUEST_HISTORY_LIMIT} redacted signed-request records
              are retained in this tab; request and response bodies are excluded.
            </p>
          </div>
          <label className="preview-block">
            <span>
              Latest request and response details
              {latestDeveloperRequest === undefined ? null : (
                <> · <RelativeTime timestamp={latestDeveloperRequest.startedAt} /></>
              )}
            </span>
            <textarea
              readOnly
              aria-label="Request and response details"
              value={developerSnapshotText(latestDeveloperRequest?.snapshot ?? null)}
            />
          </label>
          <section
            className="developer-request-section"
            aria-labelledby="developer-request-history-heading"
          >
            <div className="developer-request-heading">
              <h3 id="developer-request-history-heading">Request history</h3>
              <span>
                {developerRequestHistory.length} / {DEVELOPER_REQUEST_HISTORY_LIMIT} retained
              </span>
            </div>
            <div className="developer-request-history">
              {earlierDeveloperRequests.length === 0 ? (
                <p className="developer-history-empty">
                  {developerRequestHistory.length === 0
                    ? "No signed request attempts are retained."
                    : "The latest request above is the only retained request."}
                </p>
              ) : earlierDeveloperRequests.map((entry, index) => (
                <label className="preview-block" key={entry.requestRunId}>
                  <span>
                    {developerSnapshotHeading(entry.snapshot)} ·{" "}
                    <RelativeTime timestamp={entry.startedAt} />
                  </span>
                  <textarea
                    readOnly
                    aria-label={`Earlier request and response details ${index + 1}`}
                    value={developerSnapshotText(entry.snapshot)}
                  />
                </label>
              ))}
            </div>
          </section>
        </div>
      </details>
    </>
  );
}

function credentialCanSign(
  credential: ImportedSigningCredential | null,
  apiOrigin: string
): credential is ImportedSigningCredential {
  return credential !== null && !apiOrigin.startsWith("http://");
}

function jobDescriptionUpdateTarget(
  scope: JobRequestScope | undefined
): JobDescriptionUpdateTarget | null {
  return scope === undefined
    ? null
    : Object.freeze({
        apiOrigin: scope.apiOrigin,
        actorRef: scope.principalRef,
        projectRef: scope.projectRef,
        jobRef: scope.jobRef
      });
}

function credentialSigningReadiness(
  credential: ImportedSigningCredential | null,
  apiOrigin: string
): SigningReadiness {
  if (credential === null) return "credential-required";
  return credentialCanSign(credential, apiOrigin) ? "ready" : "https-required";
}

function jobCreateStartAdmission({
  workflow,
  currentWorkflow,
  credential,
  credentialImportOpen,
  apiOrigin,
  projectLoading,
  scope,
  analysisKindSelectionAdmitted
}: {
  workflow: JobCreateWorkflow;
  currentWorkflow: JobCreateWorkflow;
  credential: AdmittedSigningCredential | null;
  credentialImportOpen: boolean;
  apiOrigin: string;
  projectLoading: boolean;
  scope: ProjectRequestScope | undefined;
  analysisKindSelectionAdmitted: boolean;
}): JobCreateStartAdmission {
  if (workflow !== currentWorkflow || workflow.tag !== "editing") {
    return { status: "blocked", reason: "workflow-unavailable" };
  }
  if (credentialImportOpen) {
    return { status: "blocked", reason: "credential-import" };
  }
  if (!credentialCanSign(credential, apiOrigin)) {
    return { status: "blocked", reason: "credential-required" };
  }
  if (projectLoading) {
    return { status: "blocked", reason: "project-loading" };
  }
  if (scope === undefined) {
    return { status: "blocked", reason: "project-required" };
  }
  if (!analysisKindSelectionAdmitted) {
    return { status: "blocked", reason: "analysis-kind-required" };
  }
  return { status: "ready", credential, scope, workflow };
}

function jobDescriptionUpdateStartAdmission({
  credential,
  credentialImportOpen,
  scope,
  selectedJob,
  jobList,
  update
}: {
  credential: ImportedSigningCredential | null;
  credentialImportOpen: boolean;
  scope: JobRequestScope | undefined;
  selectedJob: SelectedJobState;
  jobList: JobListState;
  update: JobDescriptionUpdateState;
}): JobDescriptionUpdateStartAdmission {
  if (
    credentialImportOpen ||
    scope === undefined ||
    selectedJob === undefined ||
    selectedJob.observation !== "current" ||
    selectedJob.target.selection !== scope.jobRef ||
    !sameProjectRequestScope(selectedJob.target.scope, scope) ||
    !credentialCanSign(credential, scope.apiOrigin) ||
    jobList.status === "running" ||
    update.status === "preparing" ||
    update.status === "running" ||
    update.status === "not-tracked"
  ) {
    return { status: "blocked" };
  }
  return {
    status: "ready",
    credential,
    scope,
    selectedJob,
    previousUpdate: update
  };
}

/** Admit a Job-list refresh only when its scope and mutation context are stable. */
function jobListRefreshAdmission(
  jobList: JobListState,
  descriptionUpdate: JobDescriptionUpdateState,
  scope: ProjectRequestScope | undefined
): JobListRefreshAdmission {
  if (scope === undefined) {
    return { status: "blocked", reason: "project-required" };
  }
  if (jobList.status === "running") {
    return { status: "blocked", reason: "list-running" };
  }
  if (
    descriptionUpdate.status === "preparing" ||
    descriptionUpdate.status === "running"
  ) {
    return { status: "blocked", reason: "description-mutating" };
  }
  return { status: "ready", scope };
}

async function buildSignedBodylessContext<Method extends "GET" | "PUT">({
  method = "GET" as Method,
  credential,
  url,
  expectedApiOrigin,
  ports,
  scopeSecrets = []
}: {
  method?: Method;
  credential: ImportedSigningCredential;
  url: string;
  expectedApiOrigin: string;
  ports: WorkspacePorts;
  scopeSecrets?: string[];
}): Promise<SignedBodylessContext<Method>> {
  const signingMaterial = await buildSigningMaterialContext({
    method,
    credentialId: credential.credentialId,
    url,
        ports
  });
  const signedRequest = requireSignedRequestCorrelation(
    await ports.signSigningMaterial(
      credential,
      signingMaterial.material
    ),
    { method, url, body: undefined }
  );
  assertSignedRequestApiOrigin(signedRequest.url, expectedApiOrigin);
  return {
    signedRequest,
    renderSecrets: [
      ...signingMaterial.renderSecrets,
      ...scopeSecrets
    ]
  };
}

function prepareJobCreateContext({
  actorRef,
  apiClient,
  draft,
  projectRef
}: {
  actorRef: PrincipalRef;
  apiClient: ReturnType<typeof createApiClient>;
  draft: JobCreateDraft;
  projectRef: ProjectRef;
}): PreparedJobCreateAttempt {
  const specification = requireJobCreateSpecification(draft.specification);
  if (draft.identity === null) {
    throw new RequestInputError({ code: "job-create-identity-missing" });
  }
  if (draft.analysisKindRef === null) {
    throw new RequestInputError({
      code: "job-create-analysis-kind-missing"
    });
  }
  const { jobRef, operationRef } = draft.identity;
  let description: JobDescription;
  try {
    description = requireJobDescription("Job description", draft.description);
  } catch (error) {
    if (!(error instanceof JobDescriptionError)) throw error;
    throw new RequestInputError({
      code: "job-create-description-invalid",
      reason: error.kind
    });
  }
  const body = buildUnsignedJobCreateBody({
    jobRef,
    operationRef,
    projectRef,
    analysisKindRef: draft.analysisKindRef,
    description,
    specification
  });
  const url = buildJobCreateUrl(apiClient);
  return {
    actorRef,
    draft: {
      ...draft,
      identity: draft.identity,
      analysisKindRef: draft.analysisKindRef,
      specification
    },
    projectRef,
    body,
    url
  };
}

async function buildSignedJobCreateContext({
  credential,
  prepared,
  expectedApiOrigin,
  ports
}: {
  credential: ImportedSigningCredential;
  prepared: PreparedJobCreateAttempt;
  expectedApiOrigin: string;
  ports: WorkspacePorts;
}): Promise<SignedJobCreateContext> {
  const { body, url } = prepared;
  const signed = await buildSignedJsonBodyContext({
    method: "POST",
    credential,
    url,
    body,
    expectedApiOrigin,
    ports
  });
  return {
    signedRequest: signed.signedRequest,
    renderSecrets: jobCreateRenderSecrets({
      signingSecrets: signed.renderSecrets,
      attempt: prepared
    })
  };
}

async function buildSignedJsonBodyContext<Method extends "PATCH" | "POST" | "PUT">({
  method,
  credential,
  url,
  body,
  expectedApiOrigin,
  ports,
  scopeSecrets = []
}: {
  method: Method;
  credential: ImportedSigningCredential;
  url: string;
  body: string;
  expectedApiOrigin: string;
  ports: WorkspacePorts;
  scopeSecrets?: string[];
}): Promise<SignedJsonBodyContext<Method>> {
  const signingMaterial = await buildSigningMaterialContext({
    method,
    credentialId: credential.credentialId,
    url,
    body,
    contentType: "application/json",
    ports
  });
  const signedRequest = requireSignedRequestCorrelation(
    await ports.signSigningMaterial(
      credential,
      signingMaterial.material
    ),
    { method, url, body }
  );
  assertSignedRequestApiOrigin(signedRequest.url, expectedApiOrigin);
  return {
    signedRequest,
    renderSecrets: [
      ...signingMaterial.renderSecrets,
      ...scopeSecrets,
      body
    ]
  };
}

function requireSignedRequestCorrelation<
  Method extends "GET" | "PATCH" | "POST" | "PUT",
  Body extends string | undefined
>(
  value: Rfc9421SignedRequest,
  expected: Readonly<{ method: Method; url: string; body: Body }>
): Rfc9421SignedRequest<Method, Body> {
  const signedRequest = requireRfc9421SignedRequest(value);
  if (
    signedRequest.method !== expected.method ||
    signedRequest.url !== expected.url ||
    signedRequest.body !== expected.body
  ) {
    throw new Error(
      `Signed ${expected.method} request changed its method, URL, or body.`
    );
  }
  return signedRequest as Rfc9421SignedRequest<Method, Body>;
}

async function buildSigningMaterialContext({
  method = "GET",
  credentialId,
  url,
  body,
  contentType,
  ports
}: {
  method?: "GET" | "PATCH" | "POST" | "PUT";
  credentialId: string;
  url: string;
  body?: string;
  contentType?: string;
  ports: WorkspacePorts;
}): Promise<SigningMaterialContext> {
  const material = await ports.buildSigningMaterial({
    method,
    url,
    credentialId,
    ...(body === undefined ? {} : { body }),
    ...(contentType === undefined ? {} : { contentType })
  });

  return {
    material,
    renderSecrets: [credentialId]
  };
}

function abortActiveRequest(controller: { current: AbortController | null }) {
  controller.current?.abort();
  controller.current = null;
}

function releaseActiveRequest(
  controller: { current: AbortController | null },
  expectedController: AbortController
) {
  if (controller.current === expectedController) {
    controller.current = null;
  }
}

function readBlobText(blob: Blob, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => {
      signal?.removeEventListener("abort", abortReader);
    };
    const abortReader = () => {
      reader.abort();
    };
    if (signal?.aborted) {
      reject(new Error("Credential file read was aborted."));
      return;
    }
    signal?.addEventListener("abort", abortReader, { once: true });
    reader.onload = () => {
      cleanup();
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Credential file could not be read."));
      }
    };
    reader.onerror = () => {
      cleanup();
      reject(reader.error ?? new Error("Credential file could not be read."));
    };
    reader.onabort = () => {
      cleanup();
      reject(new Error("Credential file read was aborted."));
    };
    try {
      reader.readAsText(blob);
    } catch (error) {
      // FileReader may reject the handoff synchronously before any terminal
      // event can remove the abort listener.
      cleanup();
      reject(error);
    }
  });
}

function safeCredentialImportError(error: unknown): string {
  if (error instanceof ClientSigningImportError) {
    return error.message;
  }
  return "User signing credential import failed. The document could not be imported.";
}

function credentialDocumentTooLargeMessage(): string {
  return new ClientSigningImportError("document-too-large").message;
}

function safeSignedActionError(error: unknown, fallback: string): string {
  return error instanceof RequestInputError ? error.message : fallback;
}

function safeJobCreateActionError(error: unknown): string {
  const message = safeSignedActionError(
    error,
    "Job creation could not be prepared."
  );
  return `${message} No request was sent.`;
}

function discoveryFailureFromResult(
  result: Exclude<
    | ProjectListResult
    | AnalysisKindListResult
    | AnalysisProviderListResult
    | JobListResult,
    { status: "success" }
  >,
  secrets: readonly string[]
): SignedReadFailureState {
  if (result.status === "network-error" || result.status === "timeout") {
    return { status: result.status, message: redactText(result.message, secrets) };
  }
  if (result.status === "response-too-large") {
    return {
      status: result.status,
      httpStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    };
  }
  if (result.status === "authentication-failure") {
    return {
      status: result.status,
      httpStatus: result.httpStatus,
      title: redactText(problemSummary(result.problem), secrets)
    };
  }
  return {
    status: result.status,
    httpStatus: result.httpStatus,
    title: redactText(problemSummary(result.problem), secrets)
  };
}

function redactedReadFailureMessage(
  result: Exclude<
    | JobReadResult
    | JobProviderSelectionReadResult
    | JobExecutionAttemptListResult
    | JobAnalysisResultListResult
    | JobAnalysisResultReadResult,
    { status: "success" }
  >,
  secrets: readonly string[]
): string {
  const message = "message" in result
    ? result.message
    : `${problemSummary(result.problem)} (${result.httpStatus})`;
  return redactText(message, secrets);
}
