import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef
} from "react";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";

import {
  type ImportedSigningCredential
} from "../../auth/client-signing-credential";
import { redactText } from "../../diagnostics/redaction";
import {
  buildAuthenticationVerificationUrl
} from "../../api/authentication-verification";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import { createApiClient } from "../../api/client";
import {
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  ANALYSIS_PROVIDER_LIST_MAX_ITEMS,
  JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
  JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
  JOB_LIST_MAX_ITEMS,
  PROJECT_LIST_MAX_ITEMS
} from "../../api/contract";
import {
  jobCancellationHasTabLocalRecovery,
  jobCancellationLocksCredential,
  jobCancellationLocksProjectScope,
  type JobCancellationState
} from "./job-cancellation-workflow";
import {
  type JobCancellationContext,
  type JobCancellationTarget
} from "./job-cancellation-controller";
import { useJobCancellationController } from "./use-job-cancellation-controller";
import {
  credentialSessionRequestScope,
  type CredentialSessionChange,
  type AdmittedSigningCredential
} from "./credential-session-controller";
import {
  createCredentialImportRuntime,
  type CredentialImportRuntime
} from "./credential-import-runtime";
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
import type { JobRef } from "../../api/job-ref";
import type { ProjectRef } from "../../api/project-ref";
import type { ProviderRef } from "../../api/provider-ref";
import { RequestInputError } from "../../api/request-input-error";
import {
  buildJobListUrl,
  type JobListResult
} from "../../api/job-list";
import { buildJobReadUrl, type JobReadResult } from "../../api/job-read";
import type { JobProviderSelectionReadResult } from "../../api/job-provider-selection-read";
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
  problemSummary
} from "../../api/problem-response";
import {
  WorkspaceProjection,
  type WorkspaceProjectionCommands,
  type WorkspaceProjectionSnapshot
} from "./WorkspaceProjection";
import {
  jobListRefreshView,
  type JobListRefreshBlockReason
} from "./job-list-panel-model";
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
  type JobCreateEditingWorkflow,
  type JobCreateSigningWorkflow,
  type JobCreateWorkflow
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
  jobCreateStartView,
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
  sameJobSelectionTarget,
  type JobRequestScope
} from "./job-request-scope";
import {
  jobDescriptionUpdateHasTabLocalRecovery,
  jobDescriptionUpdateLocksContext,
  type JobDescriptionUpdateState,
  type JobDescriptionUpdateTarget
} from "./job-description-update-workflow";
import type {
  JobDescriptionUpdatePreparing,
  JobDescriptionUpdateUnconfirmed,
  JobDescriptionUpdateNotTracked,
  JobDescriptionUpdateStartCandidate
} from "./job-description-update-controller";
import {
  jobProviderSelectionHasTabLocalRecovery,
  jobProviderSelectionMutationLocksContext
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
import { useSignedRequestRuntime } from "./use-signed-request-runtime";
import {
  useTabLocalRecoveryGuard
} from "./use-tab-local-recovery-guard";
import {
  createSignedRequestPreparer,
} from "./signed-request-preparation";
import {
  planAnalysisKindChange,
  planApiOriginChange,
  planCredentialChange,
  planProjectChange,
  planSelectedJobChange
} from "./workspace-context-transition";
import {
  createWorkspaceContextTransitionExecutor
} from "./workspace-context-transition-executor";
import {
  createJobCreateCoordinator,
  type JobCreateCoordinatorPorts
} from "./coordinators/job-create-coordinator";
import {
  createJobDescriptionUpdateCoordinator,
  type JobDescriptionUpdateCoordinatorPorts
} from "./coordinators/job-description-update-coordinator";
import {
  createJobCancellationCoordinator,
  type JobCancellationConsequence,
  type JobCancellationCoordinatorPorts
} from "./coordinators/job-cancellation-coordinator";
import {
  createJobProviderSelectionCoordinator,
  type JobProviderSelectionCoordinatorPorts
} from "./coordinators/job-provider-selection-coordinator";
import type {
  SignedReadFailureState
} from "./discovery-failure";
import {
  developerSnapshotFromReadUpdate,
  developerSnapshotFromResult
} from "./developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  jobListRenderSecrets,
  paginationRenderSecrets
} from "./developer-request-secrets";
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

type JobDescriptionUpdateStartAdmission =
  | {
      status: "ready";
      credential: ImportedSigningCredential;
      scope: JobRequestScope;
      selectedJob: SelectedJob;
      previousUpdate: JobDescriptionUpdateStartCandidate;
    }
  | { status: "blocked" };

export function NmrWorkspace({
  runtimeConfig,
  workspacePorts
}: NmrWorkspaceProps) {
  const apiClient = useMemo(
    () => createApiClient(runtimeConfig),
    [runtimeConfig.nmrApiOrigin]
  );
  const signedRequestPreparer = useMemo(
    () => createSignedRequestPreparer({
      buildSigningMaterial: workspacePorts.buildSigningMaterial,
      signSigningMaterial: workspacePorts.signSigningMaterial
    }),
    [workspacePorts]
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
  const previousApiOrigin = useRef(apiClient.origin);
  const ports = workspacePorts;

  function applyCredentialSessionChange(change: CredentialSessionChange) {
    workspaceContextTransitionExecutor.execute(
      planCredentialChange(change.credential !== null)
    );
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
  const credentialImportRuntimeRef = useRef<CredentialImportRuntime | null>(
    null
  );
  const credentialImportCapabilities = {
    credentialChangeIsLocked,
    supersedeRestore: credentialPersistence.supersedeRestore,
    importClientSigningJson: ports.importClientSigningJson,
    applyCredentialSessionChange,
    keepSessionOnly: credentialPersistence.keepSessionOnly,
    resetFileInput: resetCredentialFileInput,
    requestFocus: requestCredentialFocus
  } as const;
  if (credentialImportRuntimeRef.current === null) {
    credentialImportRuntimeRef.current = createCredentialImportRuntime(
      credentialSessionController
    );
  }
  const credentialImportRuntime = credentialImportRuntimeRef.current;
  useLayoutEffect(() => {
    credentialImportRuntime.attach(credentialImportCapabilities);
  });
  useLayoutEffect(
    () => () => credentialImportRuntime.detach(),
    [credentialImportRuntime]
  );

  const workspaceContextTransitionExecutor = createWorkspaceContextTransitionExecutor({
    cancelMany: signedRequests.cancelMany,
    readCurrentProjectScope,
    readCurrentJobScope,
    readCurrentJobCreateWorkflow: readJobCreate,
    createJobSubmissionIdentity: ports.createJobSubmissionIdentity,
    consequenceControllers: {
      authenticationVerificationController: { reset: authenticationVerificationController.reset },
      projectDirectoryController: { reset: projectDirectoryController.reset },
      analysisKindController: { reset: analysisKindController.reset },
      analysisProviderController: { reset: analysisProviderController.reset },
      jobDirectoryController: { reset: jobDirectoryController.reset },
      jobProviderSelectionController: {
        resetForContext: jobProviderSelectionController.resetForContext
      },
      jobDescriptionUpdateController: {
        resetForContext: jobDescriptionUpdateController.resetForContext,
        clearResolvedFeedback: jobDescriptionUpdateController.clearResolvedFeedback
      },
      analysisResultController: { reset: analysisResultController.reset },
      executionAttemptController: { reset: executionAttemptController.reset },
      jobCancellationController: {
        resetForContext: jobCancellationController.resetForContext,
        clearFeedbackOutsideScope: jobCancellationController.clearFeedbackOutsideScope
      },
      jobCreateController: {
        resetForContext: jobCreateController.resetForContext,
        ensureIdentity: jobCreateController.ensureIdentity,
        setAnalysisKind: jobCreateController.setAnalysisKind
      }
    },
    followUps: {
      refreshAnalysisKinds: (scope) => {
        void runAnalysisKindDiscovery(refreshTarget(scope));
      },
      refreshJobs: (scope) => {
        const admission = jobListRefreshAdmission(
          readJobList(),
          readJobDescriptionUpdate(),
          scope
        );
        if (admission.status === "ready") {
          void runJobListFromCurrentCredential(
            refreshTarget(admission.scope),
            admission
          );
        }
      },
      readSelectedJobDetails,
      refreshSelectedJobResults: (scope) => {
        void runAnalysisResultListForSelectedJob(refreshTarget(scope));
      }
    }
  });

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
    workspaceContextTransitionExecutor.execute(planApiOriginChange());
  }, [apiClient.origin]);

  useEffect(() => {
    return () => {
      signedRequests.cancelAll();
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
    workspaceContextTransitionExecutor.execute(planProjectChange({
      selectionChanged: change.changed,
      projectSelected: (change.current?.selection ?? null) !== null,
      jobCreate: readJobCreate()
    }));
  }

  function selectDiscoveredProjectRef(projectRef: ProjectRef | null) {
    if (!projectSelectionChangeAllowed()) return;
    const scope = readCurrentCredentialScope();
    if (scope === undefined) return;
    const change = projectDirectoryController.selectRef(scope, projectRef);
    if (change !== undefined) applyProjectDirectorySelection(change);
  }

  function applyAnalysisKindRef(nextAnalysisKindRef: AnalysisKindRef | null) {
    workspaceContextTransitionExecutor.execute(planAnalysisKindChange({
      jobCreate: readJobCreate(),
      analysisKindRef: nextAnalysisKindRef
    }));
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
    credentialImportRuntime.cancel();
  }

  function beginCredentialImport() {
    credentialImportRuntime.beginReplacement();
  }

  function handleCredentialFileSelected(file: File | undefined) {
    credentialImportRuntime.selectFile(file);
  }

  function updateCredentialJsonDraft(nextValue: string): boolean {
    return credentialImportRuntime.editDraft(nextValue);
  }

  function handleCredentialTextPaste(jsonText: string): boolean {
    return credentialImportRuntime.paste(jsonText);
  }

  function importCredentialJsonDraft() {
    credentialImportRuntime.submitDraft();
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
    credentialImportRuntime.applyForgottenCredentialConsequences();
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
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      []
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => authenticationVerificationController.owns(
        attempt,
        readCurrentCredentialScope()
      ),
      prepare: () => signedRequestPreparer.get({
        credential,
        url: buildAuthenticationVerificationUrl(currentApiClient),
        expectedApiOrigin: currentApiClient.origin
      }),
      invoke: (signedRequest, signal) => ports.runAuthenticationVerification({
        signedRequest,
        expectedApiOrigin: currentApiClient.origin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        const settled = authenticationVerificationController.recordResult(
          attempt,
          readCurrentCredentialScope(),
          result,
          evidenceSecrets
        );
        if (settled === undefined) {
          throw new Error(
            "Authentication verification lost its active attempt."
          );
        }
        return developerSnapshotFromResult(result, evidenceSecrets);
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
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets([], cursor)
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => projectDirectoryController.ownsRead(attempt),
      prepare: () => {
        const url = buildProjectListUrl(apiClientRef.current, {
          limit: PROJECT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return signedRequestPreparer.get({
          credential,
          url,
          expectedApiOrigin: scope.apiOrigin
        });
      },
      invoke: (signedRequest, signal) => ports.runProjectList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        const settlement = projectDirectoryController.completeRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, evidenceSecrets),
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
          evidenceSecrets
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
    const renderSecrets = bodylessRequestRenderSecrets(
      currentCredential.credentialId,
      paginationRenderSecrets(
        jobListRenderSecrets(scope.projectRef),
        cursor
      )
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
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
        return signedRequestPreparer.get({
          credential: currentCredential,
          url,
          expectedApiOrigin: scope.apiOrigin
        });
      },
      invoke: (signedRequest, signal) => ports.runAnalysisKindList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      sensitiveQueryNames: ["project_ref"],
      accept: (result, evidenceSecrets) => {
        const settlement = analysisKindController.completeRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, evidenceSecrets),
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
          evidenceSecrets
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
    const renderSecrets = bodylessRequestRenderSecrets(
      currentCredential.credentialId,
      paginationRenderSecrets(
        [scope.projectRef, scope.analysisKindRef],
        cursor
      )
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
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
        return signedRequestPreparer.get({
          credential: currentCredential,
          url,
          expectedApiOrigin: scope.apiOrigin
        });
      },
      invoke: (signedRequest, signal) => ports.runAnalysisProviderList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      sensitiveQueryNames: ["project_ref", "analysis_kind_ref"],
      accept: (result, evidenceSecrets) => {
        const currentScope = readCurrentAnalysisProviderScope();
        const update = analysisProviderController.completeRead(
          attempt,
          currentScope,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, evidenceSecrets)
        );
        if (update === undefined) {
          throw new Error(
            "Analysis-provider settlement lost its active read attempt."
          );
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          evidenceSecrets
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
    const renderSecrets = bodylessRequestRenderSecrets(
      currentCredential.credentialId,
      paginationRenderSecrets(
        jobListRenderSecrets(scope.projectRef),
        cursor
      )
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
      prepare: () => {
        const url = buildJobListUrl(apiClientRef.current, {
          projectRef: scope.projectRef,
          limit: JOB_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return signedRequestPreparer.get({
          credential: currentCredential,
          url,
          expectedApiOrigin: scope.apiOrigin
        });
      },
      invoke: (signedRequest, signal) => ports.runJobList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      sensitiveQueryNames: ["project_ref"],
      ownsRequest: () => jobDirectoryController.ownsListRead(attempt),
      accept: (result, evidenceSecrets) => {
        const settlement = jobDirectoryController.completeListRead(
          attempt,
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, evidenceSecrets)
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
          evidenceSecrets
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

  async function updateSelectedJobDescription(
    selectedCandidate: SelectedJob,
    updateCandidate: JobDescriptionUpdateStartCandidate,
    rawDescription: string
  ) {
    if (
      readSelectedJobState() !== selectedCandidate ||
      readJobDescriptionUpdate() !== updateCandidate
    ) return;
    const currentCredential = readCredentialSession();
    const admission = jobDescriptionUpdateStartAdmission({
      credential: currentCredential.credential,
      credentialImportOpen: readCredentialImportOpen(),
      scope: readCurrentJobScope(),
      selectedJob: selectedCandidate,
      jobList: readJobList(),
      update: updateCandidate
    });
    if (admission.status === "blocked") return;
    const {
      credential,
      scope,
      selectedJob: selected,
      previousUpdate
    } = admission;
    const consequence = await jobDescriptionUpdateCoordinator.updateDescription({
      selectedJob: selected,
      update: previousUpdate,
      rawDescription,
      credential,
      credentialRevision: currentCredential.revision,
      apiClient: apiClientRef.current,
      scope
    });
    if (consequence.kind === "merge-job-snapshot") {
      applyJobDirectorySelection(
        jobDirectoryController.mergeJobSnapshot(consequence.snapshot)
      );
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
    workspaceContextTransitionExecutor.execute(planSelectedJobChange({
      targetChanged: change.targetChanged,
      enteredConflict: change.enteredConflict,
      detailReadInvalidated: change.detailReadInvalidated,
      detailCandidate: change.detailCandidate
    }));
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
    const renderSecrets = bodylessRequestRenderSecrets(
      currentCredential.credentialId,
      [candidate.target.selection]
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest,
      prepare: () => {
        const url = buildJobReadUrl(apiClientRef.current, {
          jobRef: candidate.target.selection
        });
        return signedRequestPreparer.get({
          credential: currentCredential,
          url,
          expectedApiOrigin: candidate.target.scope.apiOrigin
        });
      },
      invoke: (signedRequest, signal) => ports.runJobRead({
        signedRequest,
        expectedApiOrigin: candidate.target.scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        if (result.status !== "success") {
          const recorded = jobDirectoryController.recordDetailFailure(
            attempt,
            redactedReadFailureMessage(result, evidenceSecrets)
          );
          if (recorded === undefined) {
            throw new Error("Job-detail failure lost its active read attempt.");
          }
          return developerSnapshotFromResult(result, evidenceSecrets);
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
              evidenceSecrets
            )
          : developerSnapshotFromResult(result, evidenceSecrets);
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
    void jobProviderSelectionCoordinator.readCurrent();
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
    void jobProviderSelectionCoordinator.confirmExact(candidate);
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
    if (candidate.status !== "confirming") return false;
    const operation = jobCancellationCoordinator.confirmExact(candidate);
    if (operation === undefined) return false;
    void operation.then(applyJobCancellationConsequence);
    return true;
  }

  function retryJobCancellation(candidate: JobCancellationState): boolean {
    if (candidate.status !== "unconfirmed") return false;
    const operation = jobCancellationCoordinator.retryExact(candidate);
    if (operation === undefined) return false;
    void operation.then(applyJobCancellationConsequence);
    return true;
  }

  function applyJobCancellationConsequence(
    consequence: JobCancellationConsequence
  ): void {
    if (consequence.kind !== "mark-job-cancelled") return;
    const currentListScope = jobListRequestScope(readJobList());
    if (
      currentListScope !== undefined &&
      sameProjectRequestScope(currentListScope, consequence.scope)
    ) {
      signedRequests.cancel("job-list");
    }
    applyJobDirectorySelection(
      jobDirectoryController.markJobCancelled(
        consequence.scope,
        consequence.jobRef
      )
    );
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
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets([scope.jobRef], cursor)
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => executionAttemptController.ownsRead(attempt),
      prepare: () => {
        const url = buildJobExecutionAttemptListUrl(currentApiClient, {
          jobRef: scope.jobRef,
          limit: JOB_EXECUTION_ATTEMPT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return signedRequestPreparer.get({
          credential,
          url,
          expectedApiOrigin: scope.apiOrigin
        });
      },
      invoke: (signedRequest, signal) => ports.runJobExecutionAttemptList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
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
                message: redactedReadFailureMessage(result, evidenceSecrets)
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
          evidenceSecrets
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
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      paginationRenderSecrets([scope.jobRef], cursor)
    );
    if (started.resultReadInvalidated) {
      signedRequests.cancel("result-read");
    }
    await signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => analysisResultController.ownsListRead(attempt),
      prepare: () => {
        const url = buildJobAnalysisResultListUrl(currentApiClient, {
          jobRef: scope.jobRef,
          limit: JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
          ...(cursor === undefined ? {} : { cursor })
        });
        return signedRequestPreparer.get({
          credential,
          url,
          expectedApiOrigin: scope.apiOrigin
        });
      },
      invoke: (signedRequest, signal) => ports.runJobAnalysisResultList({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        const update = analysisResultController.completeListRead(
          attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, evidenceSecrets)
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
          evidenceSecrets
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
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      [
        jobRef,
        item.analysisResultRef,
        item.executionAttemptRef,
        item.resultFingerprint
      ]
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => analysisResultController.ownsResultRead(attempt),
      prepare: () => {
        const url = buildJobAnalysisResultReadUrl(currentApiClient, {
          jobRef,
          analysisResultRef: item.analysisResultRef
        });
        return signedRequestPreparer.get({
          credential,
          url,
          expectedApiOrigin: attemptScope.apiOrigin
        });
      },
      invoke: (signedRequest, signal) => ports.runJobAnalysisResultRead(
        {
          signedRequest,
          expectedApiOrigin: attemptScope.apiOrigin,
          signal
        },
        expected
      ),
      accept: (result, evidenceSecrets) => {
        const update = analysisResultController.completeResultRead(
          attempt,
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, evidenceSecrets)
              }
        );
        if (update === undefined) {
          throw new Error("AnalysisResult read lost its active read attempt.");
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          evidenceSecrets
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
    void jobCreateCoordinator.submitInitial({
      workflow: admission.workflow,
      credential: admission.credential,
      credentialRevision: currentCredential.revision,
      apiClient: currentApiClient,
      scope: admission.scope
    });
  }

  function retrySameJobSubmission(candidate: JobCreateRetryCandidate) {
    void jobCreateCoordinator.retryExact(candidate);
  }

  /**
   * Hands the committed receipt to the selected-Job workflow only on request;
   * that established workflow then performs its normal detail and result reads.
   */
  function openCommittedJob(
    candidate: Extract<JobCreateWorkflow, { tag: "committed" }>
  ): boolean {
    if (readJobCreate() !== candidate) return false;
    const scope = readCurrentProjectScope();
    const snapshot = committedJobCreateSnapshot(candidate);
    if (
      scope === undefined ||
      scope.projectRef !== candidate.response.projectRef ||
      snapshot === undefined
    ) return false;
    signedRequests.cancel("job-list");
    const change = jobDirectoryController.selectCandidate(
      selectJobSnapshot(scope, snapshot),
      { resetList: true }
    );
    if (change === undefined) return false;
    applyJobDirectorySelection(
      change
    );
    return true;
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
    const renderSecrets = bodylessRequestRenderSecrets(
      currentCredential.credentialId,
      [
        attempt.actorRef,
        attempt.projectRef,
        attempt.draft.identity.jobRef,
        attempt.draft.identity.operationRef
      ]
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest,
      prepare: () => {
        const url = buildJobReadUrl(currentApiClient, {
          jobRef: attempt.draft.identity.jobRef
        });
        return signedRequestPreparer.get({
          credential: currentCredential,
          url,
          expectedApiOrigin: currentApiClient.origin
        });
      },
      invoke: (signedRequest, signal) => ports.runJobRead({
        signedRequest,
        expectedApiOrigin: currentApiClient.origin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        if (result.status !== "success") {
          jobCreateController.recordObservationFailure(observation, {
            ...(result.status === "problem"
              ? { httpStatus: result.httpStatus }
              : {}),
            message: redactedReadFailureMessage(result, evidenceSecrets)
          });
          return developerSnapshotFromResult(result, evidenceSecrets);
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
            }, evidenceSecrets)
          : developerSnapshotFromResult(result, evidenceSecrets);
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
  const armTabLocalRecovery = useTabLocalRecoveryGuard(
    tabLocalMutationRecovery
  );
  const {
    read: jobCreatePortRead,
    recordPreparationFailure: jobCreatePortRecordPreparationFailure,
    beginSigning: jobCreatePortBeginSigning,
    retryDecision: jobCreatePortRetryDecision,
    beginRetry: jobCreatePortBeginRetry,
    recordSigningFailure: jobCreatePortRecordSigningFailure,
    recordHandoff: jobCreatePortRecordHandoff,
    recordPortFailure: jobCreatePortRecordPortFailure,
    recordSettled: jobCreatePortRecordSettled
  } = jobCreateController;
  const jobCreateCoordinator = createJobCreateCoordinator({
    controller: {
      read: jobCreatePortRead,
      recordPreparationFailure: jobCreatePortRecordPreparationFailure,
      beginSigning: jobCreatePortBeginSigning,
      retryDecision: jobCreatePortRetryDecision,
      beginRetry: jobCreatePortBeginRetry,
      recordSigningFailure: jobCreatePortRecordSigningFailure,
      recordHandoff: jobCreatePortRecordHandoff,
      recordPortFailure: jobCreatePortRecordPortFailure,
      recordSettled: jobCreatePortRecordSettled
    },
    signedRequests: {
      begin: () => signedRequests.begin("job-create"),
      isCurrent: (request) => signedRequests.isCurrent(request),
      release: (request) => signedRequests.release(request),
      cancelObservation: () =>
        signedRequests.cancel("job-create-observation"),
      publishHandoff: (snapshot, request) =>
        signedRequests.publishHandoff(snapshot, request),
      publishSettlement: (snapshot, request) =>
        signedRequests.publishSettlement(snapshot, request)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.json({
        method: "POST",
        credential: input.credential,
        url: input.url,
        body: input.body,
        expectedApiOrigin: input.expectedApiOrigin
      })
    },
    runJobCreate: ports.runJobCreate,
    armTabLocalRecovery,
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision,
        credentialImportOpen: readCredentialImportOpen()
      };
    },
    readApiClient: () => apiClientRef.current,
    readCurrentProjectScope,
    credentialIsUsable: credentialCanSign,
    analysisKindIsAdmitted: (scope, analysisKindRef) =>
      analysisKindController.selectionTarget(scope, analysisKindRef) !==
        undefined
  } satisfies JobCreateCoordinatorPorts);
  const jobDescriptionUpdateCoordinator = createJobDescriptionUpdateCoordinator({
    controller: {
      read: jobDescriptionUpdateController.read,
      recordRetryMismatch: jobDescriptionUpdateController.recordRetryMismatch,
      recordInvalidInput: jobDescriptionUpdateController.recordInvalidInput,
      clearResolved: jobDescriptionUpdateController.clearResolved,
      beginPreparation: jobDescriptionUpdateController.beginPreparation,
      recordPreparationFailure: jobDescriptionUpdateController.recordPreparationFailure,
      recordHandoff: jobDescriptionUpdateController.recordHandoff,
      recordResult: jobDescriptionUpdateController.recordResult
    },
    signedRequests: {
      begin: () => signedRequests.begin("job-description-update"),
      isCurrent: (request) => signedRequests.isCurrent(request),
      release: (request) => signedRequests.release(request),
      publishHandoff: (snapshot, request) =>
        signedRequests.publishHandoff(snapshot, request),
      publishSettlement: (snapshot, request) =>
        signedRequests.publishSettlement(snapshot, request)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.json({
        method: "PATCH",
        credential: input.credential,
        url: input.url,
        body: input.body,
        expectedApiOrigin: input.expectedApiOrigin
      })
    },
    runJobDescriptionUpdate: ports.runJobDescriptionUpdate,
    armTabLocalRecovery,
    readSelectedJob: readSelectedJobState,
    readCurrentTarget: readJobDescriptionUpdateTarget,
    readCurrentJobScope,
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision,
        credentialImportOpen: readCredentialImportOpen()
      };
    },
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign
  } satisfies JobDescriptionUpdateCoordinatorPorts);
  const jobCancellationCoordinator = createJobCancellationCoordinator({
    controller: {
      read: jobCancellationController.read,
      prepare: jobCancellationController.prepare,
      prepareRetry: jobCancellationController.prepareRetry,
      recordPreparationFailure: jobCancellationController.recordPreparationFailure,
      admitPrepared: jobCancellationController.admitPrepared,
      recordHandoff: jobCancellationController.recordHandoff,
      recordResult: jobCancellationController.recordResult,
      recordPortFailure: jobCancellationController.recordPortFailure
    },
    signedRequests: {
      begin: () => signedRequests.begin("job-cancellation"),
      isCurrent: (request) => signedRequests.isCurrent(request),
      release: (request) => signedRequests.release(request),
      publishHandoff: (snapshot, request) =>
        signedRequests.publishHandoff(snapshot, request),
      publishSettlement: (snapshot, request) =>
        signedRequests.publishSettlement(snapshot, request)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.put(input)
    },
    runJobCancellation: ports.runJobCancellation,
    armTabLocalRecovery,
    readContext: readJobCancellationContext,
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision
      };
    },
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign
  } satisfies JobCancellationCoordinatorPorts);
  const jobProviderSelectionCoordinator = createJobProviderSelectionCoordinator({
    controller: {
      read: jobProviderSelectionController.read,
      beginRead: jobProviderSelectionController.beginRead,
      recordRead: jobProviderSelectionController.recordRead,
      confirmPreview: jobProviderSelectionController.confirmPreview,
      recordPreparationFailure: jobProviderSelectionController.recordPreparationFailure,
      recordHandoff: jobProviderSelectionController.recordHandoff,
      recordUpdateResult: jobProviderSelectionController.recordUpdateResult,
      recordPortFailure: jobProviderSelectionController.recordPortFailure
    },
    signedRequests: {
      beginRead: () => signedRequests.begin("job-provider-selection-read"),
      executeRead: (options) => signedRequests.executeRead(options),
      beginUpdate: () =>
        signedRequests.begin("job-provider-selection-update"),
      isCurrentUpdate: (request) => signedRequests.isCurrent(request),
      releaseUpdate: (request) => signedRequests.release(request),
      publishUpdateHandoff: (snapshot, request) =>
        signedRequests.publishHandoff(snapshot, request),
      publishUpdateSettlement: (snapshot, request) =>
        signedRequests.publishSettlement(snapshot, request)
    },
    signedRequestPreparer: {
      signRead: (input) => signedRequestPreparer.get(input),
      signUpdate: (input) => signedRequestPreparer.json({
        method: "PUT",
        credential: input.credential,
        url: input.url,
        body: input.body,
        expectedApiOrigin: input.expectedApiOrigin
      })
    },
    runJobProviderSelectionRead: ports.runJobProviderSelectionRead,
    runJobProviderSelectionUpdate: ports.runJobProviderSelectionUpdate,
    armTabLocalRecovery,
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision,
        credentialImportOpen: readCredentialImportOpen()
      };
    },
    readApiClient: () => apiClientRef.current,
    readCurrentJobScope,
    credentialIsUsable: credentialCanSign
  } satisfies JobProviderSelectionCoordinatorPorts);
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
  const descriptionUpdateDisabled = jobDescriptionUpdateStartAdmission({
    credential,
    credentialImportOpen,
    scope: currentJobScope,
    selectedJob: selectedJobState,
    jobList,
    update: jobDescriptionUpdate
  }).status === "blocked";
  const currentDescriptionTarget = jobDescriptionUpdateTarget(currentJobScope);
  const workspaceProjectionSnapshot: WorkspaceProjectionSnapshot = {
    signingReadiness,
    projectScope: {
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
    },
    jobCreate: {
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
    },
    analysisProvider: {
      state: analysisProviderDiscovery,
      currentScope: currentAnalysisProviderScope
    },
    jobList: {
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
    },
    jobScoped: {
      selectedJob: selectedJobState,
      selectedJobRead: selectedJobRead,
      descriptionUpdate: jobDescriptionUpdate,
      descriptionTarget: currentDescriptionTarget,
      descriptionUpdateBlocked: descriptionUpdateDisabled,
      currentJobScope,
      cancellation: {
        state: jobCancellation,
        target: cancellationTarget,
        confirmationAllowed: cancellationConfirmable,
        retryBlock: cancellationRetryBlock,
        observation: cancellationObservation,
        currentApiOrigin: apiClient.origin,
        currentPrincipalRef: credential?.principalRef ?? null,
        credentialImportOpen
      },
      providerSelection: {
        state: jobProviderSelectionState,
        availableProviders:
          currentAnalysisProviderScope === undefined ||
          selectedJobState === undefined ||
          selectedJobState.snapshot.analysisKindRef !== currentAnalysisProviderScope.analysisKindRef
            ? []
            : analysisProviderController.itemsForScope(currentAnalysisProviderScope)
      },
      executionAttempts,
      analysisResults: analysisResultState
    },
    developerRequestHistory
  };
  const workspaceProjectionCommands: WorkspaceProjectionCommands = {
    projectScope: {
      refreshProjects,
      continueProjects,
      selectProject: selectDiscoveredProjectRef,
      refreshAnalysisKinds,
      continueAnalysisKinds,
      selectAnalysisKind: selectAnalysisKindRef
    },
    analysisProvider: {
      refresh: refreshAnalysisProviders,
      continue: continueAnalysisProviders
    },
    jobList: {
      refresh: refreshJobs,
      continue: continueJobs,
      select: selectRetainedJobRef
    },
    jobCreate: {
      editDescription: updateJobCreateDescription,
      editSpecification: updateJobCreateSpecification,
      retry: retrySameJobSubmission,
      checkReference: (candidate) => { void checkJobCreateReference(candidate); },
      cancelPreparation: cancelJobCreatePreparation,
      stopWaiting: stopWaitingForJobSubmission,
      stopTracking: stopTrackingJobSubmission,
      resumeTracking: resumeTrackingJobSubmission,
      startDifferent: startDifferentJobSubmission,
      startNew: startNewJobSubmission,
      openCommitted: openCommittedJob,
      submit: submitJobCreate
    },
    selectedJob: {
      saveDescription: updateSelectedJobDescription,
      cancelPreparation: cancelDescriptionUpdatePreparation,
      pauseRecovery: stopTrackingDescriptionUpdate,
      resumeRecovery: resumeTrackingDescriptionUpdate,
      discardRecovery: discardDescriptionUpdateRecovery,
      readSpecification: (candidate) => { void readSelectedJobDetails(candidate); }
    },
    cancellation: {
      begin: beginJobCancellation,
      keep: keepSelectedJob,
      confirm: confirmJobCancellation,
      retry: retryJobCancellation,
      cancelPreparation: cancelJobCancellationPreparation,
      stopWaiting: stopWaitingForJobCancellation,
      pause: stopTrackingJobCancellation,
      discardReceipt: acceptCancelledJobWithoutReceipt,
      resume: resumeTrackingJobCancellation,
      discard: (candidate) => jobCancellationController.discardRecovery(candidate) !== undefined
    },
    providerSelection: {
      read: () => { void readSelectedJobProviderSelection(); },
      beginEdit: beginSelectedJobProviderSelectionEdit,
      toggle: (candidate, providerRef, selected) => {
        const next = selected
          ? [...candidate.draftProviderRefs, providerRef]
          : candidate.draftProviderRefs.filter((ref) => ref !== providerRef);
        setSelectedJobProviderSelectionDraft(candidate, next);
      },
      clear: (candidate) => setSelectedJobProviderSelectionDraft(candidate, []),
      preview: previewSelectedJobProviderSelection,
      cancel: cancelSelectedJobProviderSelectionEdit,
      confirm: confirmSelectedJobProviderSelection
    },
    executionAttempts: {
      refresh: refreshExecutionAttempts,
      continue: continueExecutionAttempts
    },
    analysisResults: {
      refresh: refreshAnalysisResults,
      continue: continueAnalysisResults,
      open: (analysisResultRef) => { void openAnalysisResultRef(analysisResultRef); },
      retryRead: retrySelectedAnalysisResult
    }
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
        <WorkspaceProjection
          snapshot={workspaceProjectionSnapshot}
          commands={workspaceProjectionCommands}
        />
      </FeatureErrorBoundary>
    </div>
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

function safeSignedActionError(error: unknown, fallback: string): string {
  return error instanceof RequestInputError ? error.message : fallback;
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
