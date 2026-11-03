import { applyWorkspaceUpdateEvent, applyCreatedJobObservation, type WorkspaceUpdateEvent, type WorkspaceUpdatePorts } from "./workspace-update-policy";
import { JOB_DELETED_MESSAGE } from "./job-deletion-view";
import { jobSelectionEditDisabledReason } from "./job-selection-presentation";
import { createProjectUsageController } from "./project-usage-controller";
import { createProjectUsageReadCoordinator } from "./coordinators/project-usage-read-coordinator";
import { createWorkspaceRefreshResources } from "./workspace-refresh-resources";
import { createAutomaticEffectChain, jobListEffect, type AutomaticEffectBlock, type AutomaticEffectChain } from "./automatic-effect-chain";
import { type CredentialInvitation, CLOSED_INVITATION, subscribeWithoutInvitation } from "./credential-invitation";
import { uploadDeletionIsBlocked, uploadDescriptionBlocksRead } from "./upload-operation-admission";
import { useUploadDeletionController } from "./use-upload-deletion-controller";
import { createUploadDeletionCoordinator } from "./coordinators/upload-deletion-coordinator";
import { useUploadDescriptionController } from "./use-upload-description-controller";
import { createUploadDescriptionCoordinator } from "./coordinators/upload-description-coordinator";
import { uploadDescriptionIsActive, uploadDescriptionHasRecovery } from "./upload-description-state";
import { useUploadDownloadController } from "./use-upload-download-controller";
import { createUploadDownloadCoordinator } from "./coordinators/upload-download-coordinator";
import { uploadDownloadIsActive } from "./upload-download-state";
import { useSelectedUploadController } from "./use-selected-upload-controller";
import { createSelectedUploadReadCoordinator } from "./coordinators/selected-upload-read-coordinator";
import { uploadDeletionTargets, uploadDeletionIsActive, uploadDeletionHasRecovery } from "./upload-deletion-state";
import { jobSelectionEditCanBegin, jobSelectionEditIsActive } from "./job-selection-edit";
import { useJobUploadSetController } from "./use-job-upload-set-controller";
import { createJobUploadSetCoordinator } from "./coordinators/job-upload-set-coordinator";
import { jobUploadSetIsChanging } from "./job-upload-set-state";
import { useUploadTransferController } from "./use-upload-transfer-controller";
import { createUploadTransferCoordinator } from "./coordinators/upload-transfer-coordinator";
import { uploadTransferHasLocalRecovery } from "./upload-transfer-state";
import { useUploadDirectoryController } from "./use-upload-directory-controller";
import { createUploadListReadCoordinator } from "./coordinators/upload-list-read-coordinator";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from "react";

import {
  type ImportedSigningCredential
} from "../../auth/client-signing-credential";
import {
  rememberedSigningCredentialIdentity,
  type RememberedSigningCredentialIdentity
} from "../../auth/remembered-signing-credential";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import { createApiClient } from "../../api/client";
import {
  jobCancellationHasTabLocalRecovery,
  jobCancellationLocksCredential,
  jobCancellationLocksProjectScope,
  type JobCancellationContext
} from "./job-cancellation-controller";
import type { JobCancellationState } from "./job-cancellation-state";
import { useJobCancellationController } from "./use-job-cancellation-controller";
import { useJobDeletionController } from "./use-job-deletion-controller";
import { useJobStateUpdateController } from "./use-job-state-update-controller";
import {
  jobStateUpdateHasTabLocalRecovery,
  jobStateUpdateLocksContext
} from "./job-state-update-workflow";
import {
  jobDeletionHasTabLocalRecovery,
  jobDeletionLocksContext
} from "./job-deletion-state";
import {
  useJobCancellationReconciliation
} from "./use-job-cancellation-reconciliation";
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
  createCredentialAuthorityRuntime,
  type CredentialAuthorityRuntimePorts
} from "./credential-authority-runtime";
import {
  rememberedSigningCredentialFacts,
  signingCredentialFacts
} from "./signing-credential-facts";
import type { JobRef } from "../../api/job-ref";
import type { ProjectRef } from "../../api/project-ref";
import type { ApiRuntimeConfig } from "../../config/runtime-config";
import type {
  SelectedJobManualReadStatus,
  WorkspaceCommands,
  WorkspaceSnapshot,
  WorkspaceView
} from "./workspace-view";
import { usePublishedState } from "../../ui/use-published-state";
import type {
  CredentialImportFocusTarget,
  CredentialImportViewHandle
} from "./credential-import-view";
import {
  credentialImportIsOpen,
  credentialImportIsRunning
} from "./credential-import-workflow";
import {
  jobCreateCanChangeScope,
  jobCreateCanEdit,
  jobCreateDraft,
  jobCreateHasUserDraft,
  jobCreateSelectionAuthority,
  jobCreateHasTabLocalRecovery,
  jobCreateLocksCredential
} from "./job-create-workflow";
import { jobCreateStartAdmission } from "./job-create-start-admission";
import { useJobCreateController } from "./use-job-create-controller";
import { useAnalysisKindController } from "./use-analysis-kind-controller";
import {
  analysisKindSelectionIsSettled
} from "./analysis-kind-discovery-state";
import { useAnalysisProviderController } from "./use-analysis-provider-controller";
import {
  admittedAnalysisProviderRequestScope
} from "./analysis-provider-request-scope";
import {
  selectedJobDetailReadIsRunningFor,
  selectedJobRequestTarget,
  type SelectedJob
} from "./selected-job-state";
import { useJobDirectoryController } from "./use-job-directory-controller";
import { jobDirectoryItemsForScope } from "./job-directory-controller";
import { useAnalysisResultController } from "./use-analysis-result-controller";
import {
  createAnalysisResultReadCoordinator,
  type AnalysisResultReadCoordinatorPorts
} from "./coordinators/analysis-result-read-coordinator";
import {
  createExecutionAttemptReadCoordinator,
  type ExecutionAttemptReadCoordinatorPorts
} from "./coordinators/execution-attempt-read-coordinator";
import {
  registerSelectedJobReadSettlement,
  selectedJobLoadEffect,
  startSelectedJobLoad,
  type SelectedJobLoadState
} from "./coordinators/selected-job-load-coordinator";
import {
  createJobListReadCoordinator,
  type JobListReadCoordinatorPorts
} from "./coordinators/job-list-read-coordinator";
import {
  createProjectReadCoordinator,
  type ProjectReadCoordinatorPorts
} from "./coordinators/project-read-coordinator";
import {
  createDirectoryDiscoveryReadCoordinator,
  type DirectoryDiscoveryReadCoordinatorPorts
} from "./coordinators/directory-discovery-read-coordinator";
import { useExecutionAttemptController } from "./use-execution-attempt-controller";
import {
  admittedJobRequestScope,
  jobRequestScope,
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";
import {
  jobDescriptionUpdateHasTabLocalRecovery,
  jobDescriptionUpdateLocksContext
} from "./job-description-update-controller";
import type { JobDescriptionUpdateTarget } from "./job-description-update-state";
import {
  jobDescriptionUpdateStartAdmission
} from "./job-description-update-start-admission";
import {
  jobProviderSelectionEditIsActive,
  jobProviderSelectionHasTabLocalRecovery,
  jobProviderSelectionMutationLocksContext
} from "./job-provider-selection-workflow";
import {
  useJobProviderSelectionController
} from "./use-job-provider-selection-controller";
import type { JobProviderSelectionReadyToEdit as ReadyToEdit } from "./job-provider-selection-workflow";
import { useJobDescriptionUpdateController } from "./use-job-description-update-controller";
import {
  admittedProjectRequestScope,
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  projectDiscoveryRefreshRunning
} from "./project-discovery-state";
import { sameCredentialRequestScope } from "./credential-request-scope";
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
  planAnalysisProviderContextChange,
  planApiOriginChange,
  planCredentialChange,
  planProjectChange
} from "./workspace-context-transition";
import {
  createWorkspaceContextTransitionExecutor
} from "./workspace-context-transition-executor";
import {
  createJobCreateCoordinator,
  type JobCreateCoordinatorPorts
} from "./coordinators/job-create-coordinator";
import {
  createSelectedJobReadCoordinator,
  type SelectedJobReadCoordinatorPorts
} from "./coordinators/selected-job-read-coordinator";
import {
  createJobDescriptionUpdateCoordinator,
  type JobDescriptionUpdateCoordinatorPorts
} from "./coordinators/job-description-update-coordinator";
import {
  createJobDirectoryConsequenceExecutor,
  type JobDirectoryConsequenceExecutorPorts
} from "./job-directory-consequence-executor";
import {
  createJobCancellationCoordinator,
  type JobCancellationConsequence,
  type JobCancellationCoordinatorPorts
} from "./coordinators/job-cancellation-coordinator";
import {
  createJobDeletionCoordinator,
  type JobDeletionCoordinatorPorts
} from "./coordinators/job-deletion-coordinator";
import {
  createJobStateUpdateCoordinator,
  type JobStateUpdateCoordinatorPorts
} from "./coordinators/job-state-update-coordinator";
import {
  createJobProviderSelectionCoordinator,
  type JobProviderSelectionCoordinatorPorts
} from "./coordinators/job-provider-selection-coordinator";
import {
  createAuthenticationVerificationCoordinator,
  type AuthenticationVerificationCoordinatorPorts
} from "./coordinators/authentication-verification-coordinator";
import type { WorkspacePorts } from "./workspace-ports";
import {
  createCredentialNavigationRetention,
  navigationIdentitiesForRememberedCredentials,
  planCredentialNavigationResume,
  type CredentialNavigationResume
} from "./credential-navigation-retention";
import {
  dismissNotification,
  enqueueNotification,
  type Notification
} from "../../ui/notification-queue";
import { jobOutcomeMessage } from "./operation-outcome-presentation";

type WorkspaceProps = {
  invitation?: CredentialInvitation | undefined;
  automaticallyReadCreatedJob?: boolean;
  importedCredentialRetention: "session-only" | "remember";
  minimumReadDurationMs?: number;
  retainCreatedJobs?: boolean;
  restoreNavigationByCredential?: boolean;
  runtimeConfig: ApiRuntimeConfig;
  workspacePorts: WorkspacePorts;
  view: WorkspaceView;
};

type SigningReadiness = "credential-required" | "https-required" | "ready";

export function Workspace({
  invitation,
  automaticallyReadCreatedJob = false,
  importedCredentialRetention,
  minimumReadDurationMs = 0,
  retainCreatedJobs = false,
  restoreNavigationByCredential = false,
  runtimeConfig,
  workspacePorts,
  view: View
}: WorkspaceProps) {
  const invitationState = useSyncExternalStore(
    invitation?.subscribe ?? subscribeWithoutInvitation,
    invitation?.read ?? (() => CLOSED_INVITATION)
  );
  const [notifications, setNotifications] = useState<
    readonly Notification[]
  >([]);
  const notificationSequence = useRef(0);

  function enqueueOutcomeNotification(
    notification: Omit<Notification, "id">
  ): void {
    notificationSequence.current += 1;
    setNotifications((current) =>
      enqueueNotification(current, {
        id: `workspace-notification:${notificationSequence.current}`,
        ...notification
      })
    );
  }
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
  const selectedJobOutputLoad = useRef<SelectedJobLoadState>({
    generation: 0,
    settlement: Promise.resolve()
  });
  const selectedJobPendingLoad = usePublishedState<
    JobRequestScope | undefined
  >(undefined);
  const credentialNavigationRetention = useRef(
    createCredentialNavigationRetention()
  ).current;
  const pendingCredentialNavigationResume = useRef<
    CredentialNavigationResume | null
  >(null);
  useEffect(() => () => {
    selectedJobOutputLoad.current.generation += 1;
  }, []);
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
  const viewRef = useRef<CredentialImportViewHandle>(null);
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
  const { state: jobUploadSet, controller: jobUploadSetController } = useJobUploadSetController();
  const { state: uploadDescription, controller: uploadDescriptionController } = useUploadDescriptionController();
  const { state: uploadDownload, controller: uploadDownloadController } = useUploadDownloadController();
  const [projectUsageController] = useState(createProjectUsageController);
  const { state: selectedUpload, controller: selectedUploadController } = useSelectedUploadController();
  const { state: uploadDeletion, controller: uploadDeletionController } = useUploadDeletionController();
  const { state: uploadTransfer, controller: uploadTransferController } = useUploadTransferController();
  const { state: uploads, controller: uploadDirectoryController } = useUploadDirectoryController();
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
  const {
    state: jobDeletion,
    controller: jobDeletionController
  } = useJobDeletionController();
  const {
    state: jobStateUpdate,
    controller: jobStateUpdateController
  } = useJobStateUpdateController();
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
      credentialImportRunning: credentialImportIsRunning(
        currentCredential.importWorkflow
      )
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
  const { workflow: jobCreate } = jobCreateState;
  const readJobCreate = () => jobCreateController.read().workflow;
  function readSelectedAnalysisKindRef() {
    return jobCreateDraft(readJobCreate()).analysisKindRef;
  }
  function selectedJobMutationLocksContext(): boolean {
    return jobDescriptionUpdateLocksContext(readJobDescriptionUpdate()) ||
      jobDeletionLocksContext(jobDeletionController.read()) ||
      jobStateUpdateLocksContext(jobStateUpdateController.read()) ||
      jobProviderSelectionMutationLocksContext(readJobProviderSelection()) ||
      jobUploadSetIsChanging(jobUploadSetController.read());
  }

  function jobSelectionChangeAllowed(): boolean {
    return !selectionEditIsActive() && !selectedJobMutationLocksContext();
  }

  function selectionEditIsActive(): boolean {
    return jobSelectionEditIsActive(
      readJobProviderSelection(), jobUploadSetController.read()
    );
  }

  function selectionEditCanBegin(): boolean {
    return !uploadDeletionIsActive(uploadDeletionController.read()) && jobSelectionEditCanBegin({
      providerSelection: jobProviderSelectionController.read(),
      uploadSet: jobUploadSetController.read(),
      descriptionUpdate: readJobDescriptionUpdate(),
      deletion: jobDeletionController.read(),
      stateUpdate: jobStateUpdateController.read(),
      cancellation: { state: readJobCancellation() }
    });
  }

  function signedMutationLocksCredential(): boolean {
    return uploadDescriptionIsActive(uploadDescriptionController.read()) || uploadDeletionIsActive(uploadDeletionController.read()) || uploadTransferController.read().status === "running" || jobCreateLocksCredential(readJobCreate()) ||
      jobCancellationLocksCredential(readJobCancellation()) ||
      selectedJobMutationLocksContext();
  }
  function credentialChangeIsLocked(): boolean {
    return selectionEditIsActive() || signedMutationLocksCredential() ||
      credentialPersistence.commandIsActive();
  }
  function activeCredentialPersistenceIsLocked(): boolean {
    return credentialChangeIsLocked() || credentialImportIsOpen(
      credentialSessionController.read().importWorkflow
    );
  }
  const {
    history: developerRequestHistory,
    runtime: signedRequests
  } = useSignedRequestRuntime(minimumReadDurationMs);
  const uploadListReadCoordinator = createUploadListReadCoordinator({
    controller: uploadDirectoryController, signedRequests, preparer: signedRequestPreparer,
    selectedUploadController,
    runUploadList: workspacePorts.runUploadList, credentialIsUsable: credentialCanSign,
    readScope: readCurrentProjectScope, readCredential: () => readCredentialSession().credential,
    readApiClient: () => apiClientRef.current
  });
  const previousApiOrigin = useRef(apiClient.origin);
  const ports = workspacePorts;

  const authenticationVerificationCoordinator =
    createAuthenticationVerificationCoordinator({
      controller: {
        begin: authenticationVerificationController.begin,
        owns: authenticationVerificationController.owns,
        recordInvalid: authenticationVerificationController.recordInvalid,
        recordResult: authenticationVerificationController.recordResult,
        recordFailure: authenticationVerificationController.recordFailure
      },
      credentialSession: {
        read: credentialSessionController.read,
        requestScope: credentialSessionController.requestScope
      },
      signedRequests: {
        cancelCurrent: () => signedRequests.cancel("authentication-verification"),
        begin: () => signedRequests.begin("authentication-verification"),
        executeRead: signedRequests.executeRead
      },
      signedRequestPreparer: {
        sign: signedRequestPreparer.get
      },
      runAuthenticationVerification: ports.runAuthenticationVerification,
      readApiClient: () => apiClientRef.current,
      credentialIsUsable: credentialCanSign
    } satisfies AuthenticationVerificationCoordinatorPorts);

  function applyCredentialSessionChange(change: CredentialSessionChange) {
    if (restoreNavigationByCredential) {
      const previousIdentity = change.previousCredential === null
        ? null
        : credentialNavigationIdentity(change.previousCredential);
      if (previousIdentity !== null) {
        if (change.reason !== "forget") {
          const pending = pendingCredentialNavigationResume.current;
          if (pending !== null && pending.credentialRevision === change.revision - 1) {
            credentialNavigationRetention.remember(
              previousIdentity,
              pending.navigation
            );
          } else {
            credentialNavigationRetention.remember(
              previousIdentity,
              readCredentialNavigation()
            );
          }
        } else {
          credentialNavigationRetention.remove(previousIdentity);
        }
      }
      pendingCredentialNavigationResume.current = change.credential === null
        ? null
        : credentialNavigationRetention.recall(
            credentialNavigationIdentity(change.credential),
            change.revision
          );
    }
    workspaceContextTransitionExecutor.execute(
      planCredentialChange(
        change.credential !== null,
        restoreNavigationByCredential
      )
    );
  }

  function credentialNavigationIdentity(
    candidate: AdmittedSigningCredential
  ): RememberedSigningCredentialIdentity {
    return rememberedSigningCredentialIdentity({
      apiOrigin: apiClientRef.current.origin,
      credential: candidate
    });
  }

  function readCredentialNavigation() {
    const projectState = projectDirectoryController.read();
    const projectRef = projectState.selection?.selection ?? null;
    const workflow = jobCreateController.read().workflow;
    const analysisKindState = analysisKindController.read();
    const jobState = jobDirectoryController.read();
    const selectedJob = jobState.selected;
    return {
      projectRef,
      projectPageCount: projectState.discovery.status === "idle"
        ? 0
        : projectState.discovery.cursorHistory.length + 1,
      analysisKindRef: projectRef !== null && jobCreateCanChangeScope(workflow)
        ? jobCreateDraft(workflow).analysisKindRef
        : null,
      analysisKindPageCount: analysisKindState.status === "idle"
        ? 0
        : analysisKindState.cursorHistory.length + 1,
      jobRef: projectRef !== null &&
          selectedJob?.observation !== "conflicted" &&
          selectedJob?.target.scope.projectRef === projectRef
        ? selectedJob.target.selection
        : null,
      jobPageCount: jobState.list.status === "idle"
        ? 0
        : jobState.list.cursorHistory.length + 1
    };
  }

  function retainImportedCredential(
    current: AdmittedSigningCredential
  ): void {
    if (importedCredentialRetention === "remember") {
      void credentialPersistence.remember(current);
      return;
    }
    void credentialAuthorityRuntime.removeSavedCopy(current);
  }

  const credentialPersistence = useCredentialPersistence({
    apiOrigin: apiClient.origin,
    credential,
    store: ports.rememberedSigningCredentialStore,
    onDefinitiveFailure: (message) => enqueueOutcomeNotification({
      message,
      tone: "error"
    })
  });
  useEffect(() => {
    if (!restoreNavigationByCredential) return;
    credentialNavigationRetention.retainOnlyForOrigin(
      apiClient.origin,
      navigationIdentitiesForRememberedCredentials(
        credentialPersistence.rememberedCredentials
      )
    );
  }, [
    apiClient.origin,
    credentialPersistence.rememberedCredentials,
    credentialNavigationRetention,
    restoreNavigationByCredential
  ]);
  const credentialImportRuntimeRef = useRef<CredentialImportRuntime | null>(
    null
  );
  const credentialImportCapabilities = {
    credentialChangeIsLocked,
    importClientSigningJson: ports.importClientSigningJson,
    applyCredentialSessionChange,
    retainImportedCredential,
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

  function selectedJobReadActivity() {
    const scope = readCurrentJobScope();
    const detail = jobDirectoryController.read().detailRead;
    const providerSelection = jobProviderSelectionController.read().workflow;
    const uploads = jobUploadSetController.read().view;
    const attempts = executionAttemptController.read();
    const results = analysisResultController.read().list;
    return {
      details: selectedJobDetailReadIsRunningFor(detail, scope),
      providers: scope !== undefined &&
        providerSelection.status === "reading" &&
        sameJobRequestScope(providerSelection.scope, scope),
      uploads: scope !== undefined && uploads.status === "reading" &&
        sameJobRequestScope(uploads.scope, scope),
      attempts: scope !== undefined && attempts.status === "running" &&
        sameJobRequestScope(attempts, scope),
      results: scope !== undefined && results.status === "running" &&
        sameJobRequestScope(results, scope)
    };
  }

  function selectedJobLoadIsPending(): boolean {
    const scope = readCurrentJobScope();
    const pendingScope = selectedJobPendingLoad.read();
    return scope !== undefined && pendingScope !== undefined &&
      sameJobRequestScope(pendingScope, scope);
  }

  function selectedJobManualReadStatus(): SelectedJobManualReadStatus {
    if (readCurrentJobScope() === undefined) return "unavailable";
    if (selectedJobLoadIsPending()) return "automatic-loading";
    const activity = selectedJobReadActivity();
    return activity.details ||
      activity.providers ||
      activity.uploads ||
      activity.attempts ||
      activity.results
      ? "blocked"
      : "ready";
  }

  function startManualSelectedJobRead(read: () => Promise<void>): void {
    if (selectedJobManualReadStatus() !== "ready") return;
    registerSelectedJobReadSettlement(selectedJobOutputLoad.current, read());
  }

  function readSelectedJobDetails(
    candidate: SelectedJob,
    chain?: AutomaticEffectChain
  ): Promise<void> {
    const activity = selectedJobReadActivity();
    return activity.uploads || activity.attempts || activity.results
      ? Promise.resolve()
      : selectedJobReadCoordinator.readExact(candidate, chain);
  }

  function reportAutomaticRefreshBlocked(reason: AutomaticEffectBlock): void {
    if (reason === "scope-changed") return;
    enqueueOutcomeNotification({
      message: reason === "duplicate"
        ? "A repeated automatic refresh was stopped. Refresh the affected views if needed."
        : reason === "expired"
          ? "An automatic refresh was skipped because its refresh window expired. Refresh the affected views if needed."
          : "Automatic refreshes were stopped after too many follow-ups. Refresh the affected views if needed.",
      tone: "error"
    });
  }

  function projectEffectChain(scope: ProjectRequestScope): AutomaticEffectChain {
    const projectSelection = readProjectSelection();
    return createAutomaticEffectChain({
      scope: { ...scope },
      readScope: () => {
        const current = readCurrentProjectScope();
        return current === undefined ? undefined : { ...current };
      },
      reportBlocked: reportAutomaticRefreshBlocked
    }).narrow(() => readProjectSelection() === projectSelection);
  }

  function refreshJobProviderSelection(): Promise<void> {
    const activity = selectedJobReadActivity();
    return activity.details || activity.uploads || activity.attempts || activity.results
      ? Promise.resolve()
      : jobProviderSelectionCoordinator.readCurrent();
  }

  function refreshJobUploadSelection(): Promise<void> {
    const activity = selectedJobReadActivity();
    const job = readSelectedJobState();
    return job === undefined || activity.details || activity.providers || activity.attempts || activity.results
      ? Promise.resolve()
      : jobUploadSetCoordinator.read(job);
  }

  function refreshExecutionAttempts(): Promise<void> {
    const activity = selectedJobReadActivity();
    return activity.details || activity.uploads || activity.results
      ? Promise.resolve()
      : executionAttemptReadCoordinator.refresh();
  }

  function refreshAnalysisResults(): Promise<void> {
    const activity = selectedJobReadActivity();
    if (activity.details || activity.uploads || activity.attempts) return Promise.resolve();
    return analysisResultReadCoordinator.list.refresh();
  }

  const workspaceContextTransitionExecutor = createWorkspaceContextTransitionExecutor({
    reportIssue: (message) => enqueueOutcomeNotification({ message, tone: "error" }),
    cancelMany: signedRequests.cancelMany,
    readCurrentJobScope,
    readCurrentJobCreateWorkflow: readJobCreate,
    createJobSubmissionIdentity: ports.createJobSubmissionIdentity,
    consequenceControllers: {
      jobUploadSetController,
      uploadTransferController,
      uploadDeletionController,
      uploadDirectoryController,
      projectUsageController,
      selectedUploadController,
      uploadDownloadController,
      uploadDescriptionController,
      authenticationVerificationController: { reset: authenticationVerificationController.reset },
      projectDirectoryController: { reset: projectDirectoryController.reset },
      analysisKindController: { reset: analysisKindController.reset },
      analysisProviderController: { reset: analysisProviderController.reset },
      jobDirectoryController: { reset: jobDirectoryController.reset },
      jobProviderSelectionController: {
        resetForContext: jobProviderSelectionController.resetForContext
      },
      jobDescriptionUpdateController: {
        read: jobDescriptionUpdateController.read,
        resetForContext: jobDescriptionUpdateController.resetForContext,
        clearResolvedFeedback: jobDescriptionUpdateController.clearResolvedFeedback
      },
      jobStateUpdateController: {
        resetForContext: jobStateUpdateController.resetForContext
      },
      analysisResultController: { reset: analysisResultController.reset },
      executionAttemptController: { reset: executionAttemptController.reset },
      jobCancellationController: {
        resetForContext: jobCancellationController.resetForContext,
        clearFeedbackOutsideScope: jobCancellationController.clearFeedbackOutsideScope
      },
      jobDeletionController: {
        resetForContext: jobDeletionController.resetForContext,
        clearFeedbackOutsideScope: jobDeletionController.clearFeedbackOutsideScope
      },
      jobCreateController: {
        resetForContext: jobCreateController.resetForContext,
        ensureIdentity: jobCreateController.ensureIdentity,
        setAnalysisKind: jobCreateController.setAnalysisKind
      }
    },
    followUps: {
      refreshUploads: () => uploadListReadCoordinator.refresh(),
      refreshAnalysisKinds: () =>
        directoryDiscoveryReadCoordinator.analysisKinds
          .refreshAfterProjectSelection(),
      refreshJobs: (chain) => chain === undefined ? jobListReadCoordinator.refresh() : jobListReadCoordinator.refreshAutomatic(chain),
      refreshSelectedAnalysisProviders: () =>
        directoryDiscoveryReadCoordinator.analysisProviders.refresh(),
      loadSelectedJob: (candidate, existingChain) => {
        const scope = readCurrentJobScope();
        const projectScope = readCurrentProjectScope();
        const projectSelectionAtStart = readProjectSelection();
        const chain = existingChain ?? (projectScope === undefined ? undefined : createAutomaticEffectChain({
          scope: { ...projectScope },
          readScope: () => {
            const current = readCurrentProjectScope();
            return current === undefined ? undefined : { ...current };
          },
          reportBlocked: reportAutomaticRefreshBlocked
        }).narrow(() => readProjectSelection() === projectSelectionAtStart));
        const start = (activeChain: AutomaticEffectChain | undefined) => startSelectedJobLoad({
          state: selectedJobOutputLoad.current,
          ...(activeChain === undefined ? {} : { chain: activeChain }),
          publishPendingScope: selectedJobPendingLoad.publish,
          candidate,
          readCurrentJobScope,
          readDetails: readSelectedJobDetails,
          refreshProviderSelection: refreshJobProviderSelection,
          refreshUploadSelection: refreshJobUploadSelection,
          refreshAttempts: refreshExecutionAttempts,
          refreshResults: refreshAnalysisResults
        });
        if (existingChain === undefined && chain !== undefined && scope !== undefined) {
          chain.dispatch(selectedJobLoadEffect(scope, candidate), start);
        } else start(chain);
      }
    }
  });
  const jobDirectoryConsequenceExecutor =
    createJobDirectoryConsequenceExecutor({
      jobSelectionChangeAllowed,
      controller: {
        mergeJobSnapshot: jobDirectoryController.mergeJobSnapshot,
        removeJob: jobDirectoryController.removeJob,
        recordCreatedJob: jobDirectoryController.recordCreatedJob,
        selectCandidate: jobDirectoryController.selectCandidate,
        selectSoleCompleteJob: jobDirectoryController.selectSoleCompleteJob
      },
      descriptionUpdateController: {
        reconcileObservation: jobDescriptionUpdateController.reconcileObservation
      },
      cancellationController: {
        reconcileListObservation:
          jobCancellationController.reconcileListObservation
      },
      stateUpdateController: {
        observe: jobStateUpdateController.observe
      },
      readCurrentProjectScope,
      readSelectedJobState,
      readSelectedJobTarget: () => readSelectedJobState()?.target,
      readJobCreate,
      readJobList,
      readJobDescriptionUpdate,
      cancelJobList: () => signedRequests.cancel("job-list"),
      captureJobListCancellation: () => signedRequests.captureCancellation("job-list"),
      retainCreatedJobs,
      executeContextTransition: workspaceContextTransitionExecutor.execute
    } satisfies JobDirectoryConsequenceExecutorPorts);
  const credentialAuthorityRuntime = createCredentialAuthorityRuntime({
    controller: {
      read: credentialSessionController.read,
      selectRememberedCredential:
        credentialSessionController.selectRememberedCredential,
      forgetCredential: credentialSessionController.forgetCredential
    },
    persistence: {
      remember: credentialPersistence.remember,
      removeSavedCopy: credentialPersistence.removeSavedCopy,
      findRememberedCredential:
        credentialPersistence.findRememberedCredential,
      credentialSelected: credentialPersistence.credentialSelected,
      removeRememberedCredential:
        credentialPersistence.removeRememberedCredential,
      forget: credentialPersistence.forget
    },
    credentialChangeIsLocked,
    activeCredentialPersistenceIsLocked,
    applySessionChange: applyCredentialSessionChange,
    applyForgottenCredentialConsequences:
      credentialImportRuntime.applyForgottenCredentialConsequences
  } satisfies CredentialAuthorityRuntimePorts);

  useLayoutEffect(() => {
    const previousOrigin = previousApiOrigin.current;
    apiClientRef.current = apiClient;
    if (previousOrigin === apiClient.origin) return;
    previousApiOrigin.current = apiClient.origin;
    pendingCredentialNavigationResume.current = null;
    credentialNavigationRetention.clear();
    workspaceContextTransitionExecutor.execute(planApiOriginChange());
  }, [apiClient.origin]);

  useEffect(() => {
    return () => {
      signedRequests.cancelAll();
    };
  }, []);

  function projectSelectionChangeAllowed(): boolean {
    if (
      selectionEditIsActive() ||
      uploadDescriptionIsActive(uploadDescriptionController.read()) || uploadDeletionIsActive(uploadDeletionController.read()) || uploadTransferController.read().status === "running" || !jobCreateCanChangeScope(readJobCreate()) ||
      jobCancellationLocksProjectScope(readJobCancellation()) ||
      selectedJobMutationLocksContext()
    ) {
      return false;
    }
    return true;
  }

  function applyProjectDirectorySelection(
    change: ProjectDirectorySelectionChange
  ) {
    if (readProjectSelection() !== change.current) return;
    const scope = change.current?.scope ?? change.previous?.scope;
    const chain = !change.changed || scope === undefined ? undefined : createAutomaticEffectChain({
      scope: { ...scope },
      readScope: () => {
        const current = readCurrentCredentialScope();
        return current === undefined ? undefined : { ...current };
      },
      reportBlocked: reportAutomaticRefreshBlocked
    }).narrow(() => readProjectSelection() === change.current);
    workspaceContextTransitionExecutor.execute(planProjectChange({
      selectionChanged: change.changed,
      projectSelected: (change.current?.selection ?? null) !== null,
      jobCreate: readJobCreate()
    }), chain);
  }

  function cancelPendingCredentialNavigationResume(): void {
    pendingCredentialNavigationResume.current = null;
  }

  function selectDiscoveredProjectRef(
    projectRef: ProjectRef | null,
    preserveNavigationResume = false
  ) {
    if (!preserveNavigationResume) cancelPendingCredentialNavigationResume();
    if (!projectSelectionChangeAllowed()) return;
    const scope = readCurrentCredentialScope();
    if (scope === undefined) return;
    const change = projectDirectoryController.selectRef(scope, projectRef);
    if (change !== undefined) applyProjectDirectorySelection(change);
  }

  function applyAnalysisKindRef(nextAnalysisKindRef: AnalysisKindRef | null) {
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    const chain = projectEffectChain(scope);
    workspaceContextTransitionExecutor.executeAnalysisKind(planAnalysisKindChange({
      jobCreate: readJobCreate(),
      analysisKindRef: nextAnalysisKindRef
    }), chain);
  }

  function selectAnalysisKindRef(
    analysisKindRef: AnalysisKindRef | null,
    preserveNavigationResume = false
  ) {
    if (!preserveNavigationResume) cancelPendingCredentialNavigationResume();
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    const target = analysisKindController.selectionTarget(scope, analysisKindRef);
    if (target !== undefined) applyAnalysisKindRef(target.selection);
  }

  function resetCredentialFileInput() {
    viewRef.current?.resetFileInput();
  }

  function requestCredentialFocus(target: CredentialImportFocusTarget) {
    viewRef.current?.requestFocus(target);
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

  function selectRetainedJobRef(
    jobRef: JobRef,
    preserveNavigationResume = false
  ) {
    if (!preserveNavigationResume) cancelPendingCredentialNavigationResume();
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    if (!jobSelectionChangeAllowed()) return;
    const change = jobDirectoryController.selectFromListRef(scope, jobRef);
    if (change !== undefined) {
      jobDirectoryConsequenceExecutor.applySelectionChange(change);
    }
  }

  function confirmJobCancellation(candidate: JobCancellationState): boolean {
    if (selectionEditIsActive() || candidate.status !== "confirming") return false;
    const operation = jobCancellationCoordinator.confirmExact(candidate);
    if (operation === undefined) return false;
    void operation.then(applyJobCancellationConsequence);
    return true;
  }

  function retryJobCancellation(candidate: JobCancellationState): boolean {
    if (candidate.status !== "unconfirmed") return false;
    if (selectionEditIsActive()) return false;
    const operation = jobCancellationCoordinator.retryExact(candidate);
    if (operation === undefined) return false;
    void operation.then(applyJobCancellationConsequence);
    return true;
  }

  function applyJobCancellationConsequence(
    consequence: JobCancellationConsequence
  ): void {
    if (consequence.kind !== "merge-job-snapshot") return;
    dispatchWorkspaceUpdateEvent({ kind: "job-cancelled",
      scope: jobRequestScope(consequence.scope, consequence.snapshot.jobRef), snapshot: consequence.snapshot });
    enqueueOutcomeNotification({ message: "Job cancelled.", tone: "success" });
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
  const credentialChangeLocked = selectionEditIsActive() || credentialLockedBySignedMutation ||
    credentialPersistence.busy;
  const credentialImportRunning = credentialImportIsRunning(
    credentialSession.importWorkflow
  );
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
    credentialImportRunning
  };
  const cancellationTarget = jobCancellationController.target(
    currentCancellationContext
  );
  const cancellationConfirmable = jobCancellationController.canPrepare(
    currentCancellationContext
  );
  const jobCreateRetry = jobCreateController.retryDecision({
    apiOrigin: apiClient.origin,
    actorRef: credential?.principalRef ?? null,
    credentialImportRunning
  });
  const cancellationRetryBlock = jobCancellationController.retryBlock(
    currentCancellationContext
  );
  const cancellationObservation = jobCancellationController.currentObservation(
    currentCancellationContext,
    jobList
  );
  const tabLocalMutationRecovery =
    jobUploadSetIsChanging(jobUploadSet) || jobUploadSet.recovery !== null ||
    uploadDownloadIsActive(uploadDownload) || uploadDescriptionHasRecovery(uploadDescription) || uploadTransferHasLocalRecovery(uploadTransfer) || uploadDeletionHasRecovery(uploadDeletion) ||
    jobCreateHasTabLocalRecovery(jobCreate) ||
    jobCancellationHasTabLocalRecovery(jobCancellation) ||
    jobDeletionHasTabLocalRecovery(jobDeletion) ||
    jobStateUpdateHasTabLocalRecovery(jobStateUpdate) ||
    jobDescriptionUpdateHasTabLocalRecovery(jobDescriptionUpdate) ||
    jobProviderSelectionHasTabLocalRecovery(jobProviderSelection) ||
    jobProviderSelectionRecoveryState !== null;
  const armTabLocalRecovery = useTabLocalRecoveryGuard(
    tabLocalMutationRecovery ||
    (jobCreate.tag !== "committed" && (jobCreateDraft(jobCreate).description !== "" || jobCreateDraft(jobCreate).specification !== "")) ||
    credentialSession.importWorkflow.status === "importing" ||
    (credentialSession.importWorkflow.status === "editing" && credentialSession.importWorkflow.draft !== "")
  );
  const jobUploadSetCoordinator = createJobUploadSetCoordinator({
    controller: jobUploadSetController, signedRequests, preparer: signedRequestPreparer,
    readUploadDirectory: uploadDirectoryController.read,
    runJobUploadSetRead: workspacePorts.runJobUploadSetRead,
    runJobUploadSetReplace: workspacePorts.runJobUploadSetReplace,
    readScope: readCurrentJobScope, readSelectedJob: readSelectedJobState,
    readCredential: () => credentialImportIsRunning(readCredentialSession().importWorkflow)
      ? null : readCredentialSession().credential,
    credentialIsUsable: credentialCanSign, readApiClient: () => apiClientRef.current,
    armTabLocalRecovery,
    reportCommitted: () => enqueueOutcomeNotification({
      message: "Upload selection saved.", tone: "success"
    }),
    reportDefinitiveFailure: (message) => enqueueOutcomeNotification({
      message: `Upload selection was not saved. ${message}`, tone: "error"
    })
  });
  const projectUsageReadCoordinator = createProjectUsageReadCoordinator({
    controller: projectUsageController, signedRequests, preparer: signedRequestPreparer,
    runProjectUsage: workspacePorts.runProjectUsage, readScope: readCurrentProjectScope,
    readCredential: () => credentialImportIsRunning(readCredentialSession().importWorkflow)
      ? null : readCredentialSession().credential, readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign
  });
  const selectedUploadReadCoordinator = createSelectedUploadReadCoordinator({
    reportIssue: (message) => enqueueOutcomeNotification({ message, tone: "error" }),
    controller: selectedUploadController, signedRequests, preparer: signedRequestPreparer,
    selected: (target) => uploadDescriptionCoordinator.selectionChanged(target),
    observed: uploadDescriptionController.observe, reconcileDirectory: uploadListReadCoordinator.observeMetadata,
    blocked: (target) => uploadDescriptionBlocksRead(uploadDescriptionController.read(), target),
    runUploadRead: workspacePorts.runUploadRead, readScope: readCurrentProjectScope,
    readCredential: () => credentialImportIsRunning(readCredentialSession().importWorkflow)
      ? null : readCredentialSession().credential,
    credentialIsUsable: credentialCanSign, readApiClient: () => apiClientRef.current
  });
  const uploadDownloadCoordinator = createUploadDownloadCoordinator({
    reportOutcome: (message, tone) => enqueueOutcomeNotification({ message, tone }),
    controller: uploadDownloadController, signedRequests, preparer: signedRequestPreparer,
    runUploadDownloadAccess: workspacePorts.runUploadDownloadAccess,
    openDownload: workspacePorts.openUploadDownload, readScope: readCurrentProjectScope, readSelected: selectedUploadController.read,
    readCredential: () => credentialImportIsRunning(readCredentialSession().importWorkflow) ? null : readCredentialSession().credential,
    credentialIsUsable: credentialCanSign, readApiClient: () => apiClientRef.current,
    blocked: target => uploadDeletionTargets(uploadDeletionController.read(), target)
  });
  const uploadDescriptionCoordinator = createUploadDescriptionCoordinator({
    controller: uploadDescriptionController, signedRequests, preparer: signedRequestPreparer,
    runUploadDescriptionUpdate: workspacePorts.runUploadDescriptionUpdate,
    readScope: readCurrentProjectScope, readSelected: selectedUploadController.read,
    readCredential: () => credentialImportIsRunning(readCredentialSession().importWorkflow) ? null : readCredentialSession().credential,
    credentialIsUsable: credentialCanSign, readApiClient: () => apiClientRef.current,
    blocked: (target) => uploadDeletionTargets(uploadDeletionController.read(), target),
    armTabLocalRecovery, onUpdateEvent: dispatchWorkspaceUpdateEvent,
    requireRefresh: selectedUploadController.requireRefresh,
    reportOutcome: (message, tone) => enqueueOutcomeNotification({ message, tone })
  });
  const uploadDeletionCoordinator = createUploadDeletionCoordinator({
    controller: uploadDeletionController, signedRequests, preparer: signedRequestPreparer,
    runUploadDeletion: workspacePorts.runUploadDeletion,
    readScope: readCurrentProjectScope, readProjectSelection, readSelectedUpload: selectedUploadController.read,
    readCredential: () => credentialImportIsRunning(readCredentialSession().importWorkflow)
      ? null : readCredentialSession().credential,
    credentialIsUsable: credentialCanSign, readApiClient: () => apiClientRef.current,
    deletionIsBlocked: (target) => uploadDeletionIsBlocked({ scope: target.scope, uploadRef: target.upload.uploadRef }, {
      description: uploadDescriptionController.read(), download: uploadDownloadController.read(),
      transfer: uploadTransferController.read(), selectionEditing: selectionEditIsActive()
    }),
    armTabLocalRecovery, onUpdateEvent: dispatchWorkspaceUpdateEvent,
    reportOutcome: (message, tone) => enqueueOutcomeNotification({ message, tone })
  });
  const uploadTransferCoordinator = createUploadTransferCoordinator({
    reportOutcome: (message, tone) => enqueueOutcomeNotification({ message, tone }),
    controller: uploadTransferController, signedRequests, preparer: signedRequestPreparer,
    runUploadCreate: workspacePorts.runUploadCreate,
    runUploadPublishCapability: workspacePorts.runUploadPublishCapability,
    runUploadFinalize: workspacePorts.runUploadFinalize,
    runUploadBytePublication: workspacePorts.runUploadBytePublication,
    createOperationRef: workspacePorts.createUploadOperationRef,
    readScope: readCurrentProjectScope,
    readCredential: () => credentialImportIsRunning(readCredentialSession().importWorkflow)
      ? null : readCredentialSession().credential,
    credentialIsUsable: credentialCanSign, readApiClient: () => apiClientRef.current,
    armTabLocalRecovery, onUpdateEvent: dispatchWorkspaceUpdateEvent
  });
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
      editUserDraft: jobCreateController.editUserDraft,
      startNew: jobCreateController.startNew,
      deriveDraft: jobCreateController.deriveDraft,
      discardDraft: jobCreateController.discardDraft,
      recordPreparationFailure: jobCreatePortRecordPreparationFailure,
      beginSigning: jobCreatePortBeginSigning,
      retryDecision: jobCreatePortRetryDecision,
      beginRetry: jobCreatePortBeginRetry,
      recordSigningFailure: jobCreatePortRecordSigningFailure,
      recordHandoff: jobCreatePortRecordHandoff,
      recordPortFailure: jobCreatePortRecordPortFailure,
      recordSettled: jobCreatePortRecordSettled,
      beginCommittedRead: jobCreateController.beginCommittedRead,
      recordCommittedReadFailure:
        jobCreateController.recordCommittedReadFailure,
      recordCommittedReadSuccess: jobCreateController.recordCommittedReadSuccess,
      stopWaiting: jobCreateController.stopWaiting
    },
    signedRequests: {
      cancelCurrent: () => signedRequests.cancel("job-create"),
      begin: () => signedRequests.begin("job-create"),
      isCurrent: (request) => signedRequests.isCurrent(request),
      release: (request) => signedRequests.release(request),
      publishHandoff: (snapshot, request) =>
        signedRequests.publishHandoff(snapshot, request),
      publishSettlement: (snapshot, request) =>
        signedRequests.publishSettlement(snapshot, request)
    },
    readRequests: {
      cancelCurrent: () => signedRequests.cancel("job-create-read"),
      begin: () => signedRequests.begin("job-create-read"),
      executeRead: (options) => signedRequests.executeRead(options)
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
    readRequestPreparer: {
      sign: (input) => signedRequestPreparer.get(input)
    },
    runJobCreate: ports.runJobCreate,
    runJobRead: ports.runJobRead,
    armTabLocalRecovery,
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision,
        credentialImportRunning: credentialImportIsRunning(
          current.importWorkflow
        )
      };
    },
    readApiClient: () => apiClientRef.current,
    readCurrentProjectScope,
    readSelectedJobTarget: () => readSelectedJobState()?.target,
    projectRefreshIsRunning: () =>
      projectDiscoveryRefreshRunning(readProjectDiscovery()),
    credentialIsUsable: credentialCanSign,
    analysisKindIsAdmitted: (scope, analysisKindRef) =>
      analysisKindController.selectionTarget(scope, analysisKindRef) !==
        undefined,
    createIdentity: ports.createJobSubmissionIdentity,
    applyCommittedJobSelection: (committed, response, scope, expectedSelection) =>
      updatePolicyActive.current ? applyCreatedJobObservation({ kind: "created-job-observed", committed,
        response, scope, expectedSelection }, workspaceUpdatePorts()) : "unavailable-or-conflicted",
    onUpdateEvent: dispatchWorkspaceUpdateEvent,
    reportCommitted: (replayed, jobRef) => enqueueOutcomeNotification({
      message: replayed
        ? `Job ${jobRef}: Already submitted.`
        : `Job ${jobRef}: Created.`,
      tone: "success"
    }),
    reportIssue: (message) => enqueueOutcomeNotification({
      message,
      tone: "error"
    })
  } satisfies JobCreateCoordinatorPorts);
  const selectedJobReadCoordinator = createSelectedJobReadCoordinator({
    controller: {
      beginDetailRead: jobDirectoryController.beginDetailRead,
      beginDetailRefresh: jobDirectoryController.beginDetailRefresh,
      ownsDetailRead: jobDirectoryController.ownsDetailRead,
      recordDetailSuccess: jobDirectoryController.recordDetailSuccess,
      recordDetailFailure: jobDirectoryController.recordDetailFailure
    },
    signedRequests: {
      begin: () => signedRequests.begin("job-read"),
      executeRead: (options) => signedRequests.executeRead(options)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.get(input)
    },
    runJobRead: ports.runJobRead,
    readCredential: () => readCredentialSession().credential,
    readCurrentProjectScope,
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign,
    applyJobSelectionChange: jobDirectoryConsequenceExecutor.applySelectionChange,
    observeJobSnapshot: jobStateUpdateController.observe
  } satisfies SelectedJobReadCoordinatorPorts);
  const analysisResultReadCoordinator = createAnalysisResultReadCoordinator({
    controller: {
      read: analysisResultController.read,
      beginListRead: analysisResultController.beginListRead,
      ownsListRead: analysisResultController.ownsListRead,
      completeListRead: analysisResultController.completeListRead,
      beginResultReadRef: analysisResultController.beginResultReadRef,
      ownsResultRead: analysisResultController.ownsResultRead,
      completeResultRead: analysisResultController.completeResultRead
    },
    listRequests: {
      begin: () => signedRequests.begin("result-list"),
      executeRead: (options) => signedRequests.executeRead(options)
    },
    resultRequests: {
      cancelCurrent: () => signedRequests.cancel("result-read"),
      begin: () => signedRequests.begin("result-read"),
      executeRead: (options) => signedRequests.executeRead(options)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.get(input)
    },
    runJobAnalysisResultList: ports.runJobAnalysisResultList,
    runJobAnalysisResultRead: ports.runJobAnalysisResultRead,
    readCredential: () => readCredentialSession().credential,
    readCurrentJobScope,
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign
  } satisfies AnalysisResultReadCoordinatorPorts);
  const executionAttemptReadCoordinator =
    createExecutionAttemptReadCoordinator({
      controller: {
        read: executionAttemptController.read,
        beginRead: executionAttemptController.beginRead,
        ownsRead: executionAttemptController.ownsRead,
        completeRead: executionAttemptController.completeRead
      },
      requests: {
        begin: () => signedRequests.begin("execution-attempt-list"),
        executeRead: (options) => signedRequests.executeRead(options)
      },
      signedRequestPreparer: {
        sign: (input) => signedRequestPreparer.get(input)
      },
      runJobExecutionAttemptList: ports.runJobExecutionAttemptList,
      readSelectedJobTarget: () => readSelectedJobState()?.target,
      onUpdateEvent: dispatchWorkspaceUpdateEvent,
      readCredential: () => readCredentialSession().credential,
      readCurrentJobScope,
      readApiClient: () => apiClientRef.current,
      credentialIsUsable: credentialCanSign
    } satisfies ExecutionAttemptReadCoordinatorPorts);
  const jobListReadCoordinator = createJobListReadCoordinator({
    controller: {
      beginListRead: jobDirectoryController.beginListRead,
      ownsListRead: jobDirectoryController.ownsListRead,
      completeListRead: jobDirectoryController.completeListRead
    },
    requests: {
      begin: () => signedRequests.begin("job-list"),
      executeRead: (options) => signedRequests.executeRead(options)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.get(input)
    },
    runJobList: ports.runJobList,
    readJobList,
    readJobDescriptionUpdate,
    readCurrentProjectScope,
    readProjectSelection,
    readCredential: () => readCredentialSession().credential,
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign,
    applyJobListSettlement: (consequence, existingChain) => {
      if (existingChain !== undefined) {
        jobDirectoryConsequenceExecutor.applyJobListSettlement(consequence, existingChain);
        return;
      }
      const scope = consequence.scope;
      const projectSelectionAtSettlement = readProjectSelection();
      const chain = createAutomaticEffectChain({
        scope: { ...scope },
        readScope: () => {
          const current = readCurrentProjectScope();
          return current === undefined ? undefined : { ...current };
        },
        reportBlocked: reportAutomaticRefreshBlocked
      }).narrow(() => readProjectSelection() === projectSelectionAtSettlement);
      chain.dispatch(jobListEffect(scope.projectRef), child =>
        jobDirectoryConsequenceExecutor.applyJobListSettlement(consequence, child));
    }
  } satisfies JobListReadCoordinatorPorts);
  const projectReadCoordinator = createProjectReadCoordinator({
    controller: {
      beginRead: projectDirectoryController.beginRead,
      ownsRead: projectDirectoryController.ownsRead,
      completeRead: projectDirectoryController.completeRead
    },
    requests: {
      begin: () => signedRequests.begin("project-list"),
      executeRead: (options) => signedRequests.executeRead(options)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.get(input)
    },
    runProjectList: ports.runProjectList,
    readProjectDiscovery: () => projectDirectoryController.read().discovery,
    readCurrentCredentialScope,
    readCredential: () => readCredentialSession().credential,
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign,
    projectSelectionChangeAllowed,
    applyProjectSelection: applyProjectDirectorySelection
  } satisfies ProjectReadCoordinatorPorts);
  function loadProjectsForCredential(
    credentialId: ImportedSigningCredential["credentialId"],
    publicKeyFingerprint: ImportedSigningCredential["publicKeyFingerprint"]
  ): boolean {
    const current = readCredentialSession().credential;
    const alreadyCurrent = current?.credentialId === credentialId &&
      current.publicKeyFingerprint === publicKeyFingerprint;
    if (
      !alreadyCurrent &&
      !credentialAuthorityRuntime.selectRemembered(
        credentialId,
        publicKeyFingerprint
      )
    ) return false;
    if (alreadyCurrent) {
      const discovery = readProjectDiscovery();
      const scope = readCurrentCredentialScope();
      if (
        scope !== undefined &&
        discovery.status === "success" &&
        sameCredentialRequestScope(discovery, scope)
      ) return true;
    }
    projectReadCoordinator.refresh();
    return true;
  }
  const directoryDiscoveryReadCoordinator =
    createDirectoryDiscoveryReadCoordinator({
      analysisKindController: {
        beginRead: analysisKindController.beginRead,
        ownsRead: analysisKindController.ownsRead,
        completeRead: analysisKindController.completeRead,
        selectionTarget: analysisKindController.selectionTarget
      },
      analysisProviderController: {
        beginRead: analysisProviderController.beginRead,
        ownsRead: analysisProviderController.ownsRead,
        completeRead: analysisProviderController.completeRead
      },
      analysisKindRequests: {
        begin: () => signedRequests.begin("analysis-kind-list"),
        executeRead: (options) => signedRequests.executeRead(options)
      },
      analysisProviderRequests: {
        begin: () => signedRequests.begin("analysis-provider-list"),
        executeRead: (options) => signedRequests.executeRead(options)
      },
      signedRequestPreparer: {
        sign: (input) => signedRequestPreparer.get(input)
      },
      runAnalysisKindList: ports.runAnalysisKindList,
      runAnalysisProviderList: ports.runAnalysisProviderList,
      readAnalysisKindDiscovery: analysisKindController.read,
      readAnalysisProviderDiscovery: analysisProviderController.read,
      readCurrentProjectScope,
      readProjectSelection,
      readJobCreate,
      readSelectedAnalysisKindRef,
      readCredential: () => readCredentialSession().credential,
      readApiClient: () => apiClientRef.current,
      credentialIsUsable: credentialCanSign,
      analysisKindManualReadAllowed: () =>
        jobCreateCanEdit(readJobCreate()),
      analysisKindSelectionChangeAllowed: () =>
        jobCreateCanChangeScope(readJobCreate()),
      applyAnalysisKindSelection: applyAnalysisKindRef
    } satisfies DirectoryDiscoveryReadCoordinatorPorts);
  const jobDescriptionUpdateCoordinator = createJobDescriptionUpdateCoordinator({
    controller: {
      read: jobDescriptionUpdateController.read,
      recordInvalidInput: jobDescriptionUpdateController.recordInvalidInput,
      clearResolved: jobDescriptionUpdateController.clearResolved,
      beginPreparation: jobDescriptionUpdateController.beginPreparation,
      recordPreparationFailure: jobDescriptionUpdateController.recordPreparationFailure,
      recordHandoff: jobDescriptionUpdateController.recordHandoff,
      recordResult: jobDescriptionUpdateController.recordResult,
      stopTracking: jobDescriptionUpdateController.stopTracking,
      cancelPreparation: jobDescriptionUpdateController.cancelPreparation,
      resumeTracking: jobDescriptionUpdateController.resumeTracking,
      discardRecovery: jobDescriptionUpdateController.discardRecovery
    },
    signedRequests: {
      cancelCurrent: () => signedRequests.cancel("job-description-update"),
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
    readJobList,
    readCurrentTarget: readJobDescriptionUpdateTarget,
    readCurrentJobScope,
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision,
        credentialImportRunning: credentialImportIsRunning(
          current.importWorkflow
        )
      };
    },
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign,
    acceptSuccessfulUpdate: (scope, snapshot) => {
      dispatchWorkspaceUpdateEvent({ kind: "job-description-saved", scope, snapshot });
      enqueueOutcomeNotification({
        message: `Job ${snapshot.jobRef}: Description saved.`,
        tone: "success"
      });
    },
    reportIssue: (jobRef, message) =>
      enqueueOutcomeNotification({ message: jobOutcomeMessage(jobRef, message), tone: "error" })
  } satisfies JobDescriptionUpdateCoordinatorPorts);
  const jobCancellationCoordinator = createJobCancellationCoordinator({
    controller: {
      read: jobCancellationController.read,
      begin: jobCancellationController.begin,
      prepare: jobCancellationController.prepare,
      prepareRetry: jobCancellationController.prepareRetry,
      dismissConfirmation: jobCancellationController.dismissConfirmation,
      recordPreparationFailure: jobCancellationController.recordPreparationFailure,
      cancelPreparation: jobCancellationController.cancelPreparation,
      admitPrepared: jobCancellationController.admitPrepared,
      recordHandoff: jobCancellationController.recordHandoff,
      recordResult: jobCancellationController.recordResult,
      recordPortFailure: jobCancellationController.recordPortFailure,
      stopWaiting: jobCancellationController.stopWaiting,
      stopTracking: jobCancellationController.stopTracking,
      acceptObservedCancellation:
        jobCancellationController.acceptObservedCancellation,
      resumeTracking: jobCancellationController.resumeTracking,
      discardRecovery: jobCancellationController.discardRecovery,
      reconcileStopped: jobCancellationController.reconcileStopped
    },
    signedRequests: {
      begin: () => signedRequests.begin("job-cancellation"),
      cancelCurrent: () => signedRequests.cancel("job-cancellation"),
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
    reportDefinitiveFailure: (message) => enqueueOutcomeNotification({
      message,
      tone: "error"
    }),
    readContext: readJobCancellationContext,
    readJobList,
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
  const jobDeletionCoordinator = createJobDeletionCoordinator({
    controller: {
      read: jobDeletionController.read,
      admit: jobDeletionController.admit,
      markRunning: jobDeletionController.markRunning,
      recordPreparationFailure: jobDeletionController.recordPreparationFailure,
      recordResult: jobDeletionController.recordResult,
      recordPortFailure: jobDeletionController.recordPortFailure,
      stopWaiting: jobDeletionController.stopWaiting,
      cancelPreparation: jobDeletionController.cancelPreparation,
      retryPreparation: jobDeletionController.retryPreparation,
      discardRecovery: jobDeletionController.discardRecovery
    },
    signedRequests: {
      begin: () => signedRequests.begin("job-deletion"),
      cancelCurrent: () => signedRequests.cancel("job-deletion"),
      isCurrent: (request) => signedRequests.isCurrent(request),
      release: (request) => signedRequests.release(request),
      publishHandoff: (snapshot, request) =>
        signedRequests.publishHandoff(snapshot, request),
      publishSettlement: (snapshot, request) =>
        signedRequests.publishSettlement(snapshot, request)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.delete(input)
    },
    runJobDeletion: ports.runJobDeletion,
    readSelectedJob: readSelectedJobState,
    readCurrentJobScope,
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision
      };
    },
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign,
    armTabLocalRecovery,
    reportDefinitiveFailure: (message) => enqueueOutcomeNotification({
      message,
      tone: "error"
    }),
    applyCommittedDeletion: (committed) => {
      dispatchWorkspaceUpdateEvent({ kind: "job-deleted", committed });
      enqueueOutcomeNotification({
        message: JOB_DELETED_MESSAGE,
        tone: "success"
      });
    }
  } satisfies JobDeletionCoordinatorPorts);
  const jobStateUpdateCoordinator = createJobStateUpdateCoordinator({
    controller: {
      read: jobStateUpdateController.read,
      begin: jobStateUpdateController.begin,
      handOff: jobStateUpdateController.handOff,
      failPreparation: jobStateUpdateController.failPreparation,
      settle: jobStateUpdateController.settle,
      cancelPreparation: jobStateUpdateController.cancelPreparation,
      stopWaiting: jobStateUpdateController.stopWaiting,
      discard: jobStateUpdateController.discard
    },
    signedRequests: {
      begin: () => signedRequests.begin("job-state-update"),
      cancelCurrent: () => signedRequests.cancel("job-state-update"),
      isCurrent: (request) => signedRequests.isCurrent(request),
      release: (request) => signedRequests.release(request),
      publishHandoff: (snapshot, request) =>
        signedRequests.publishHandoff(snapshot, request),
      publishSettlement: (snapshot, request) =>
        signedRequests.publishSettlement(snapshot, request)
    },
    signedRequestPreparer: {
      sign: (input) => signedRequestPreparer.json({ method: "PUT", ...input })
    },
    runJobStateUpdate: ports.runJobStateUpdate,
    onUpdateEvent: dispatchWorkspaceUpdateEvent,
    readSelectedJob: readSelectedJobState,
    readCurrentJobScope,
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision
      };
    },
    readApiClient: () => apiClientRef.current,
    credentialIsUsable: credentialCanSign,
    armTabLocalRecovery,
    reportCommitted: (state) => enqueueOutcomeNotification({
      message: state === "closed" ? "Job paused." : "Job resumed.",
      tone: "success"
    }),
    reportDefinitiveFailure: (state, message) => enqueueOutcomeNotification({
      message: `Job was not ${state === "closed" ? "paused" : "resumed"}. ${message}`,
      tone: "error"
    })
  } satisfies JobStateUpdateCoordinatorPorts);
  useJobCancellationReconciliation(jobCancellationCoordinator, {
    apiOrigin: apiClient.origin,
    credential,
    credentialRevision,
    jobCancellation,
    jobList,
    projectRef
  });
  const jobProviderSelectionCoordinator = createJobProviderSelectionCoordinator({
    controller: {
      read: jobProviderSelectionController.read,
      beginRead: jobProviderSelectionController.beginRead,
      recordRead: jobProviderSelectionController.recordRead,
      beginEdit: jobProviderSelectionController.beginEdit,
      replaceDraft: jobProviderSelectionController.replaceDraft,
      previewDraft: jobProviderSelectionController.previewDraft,
      cancelEdit: jobProviderSelectionController.cancelEdit,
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
    readSelectedJobTarget: () => readSelectedJobState()?.target,
    onUpdateEvent: dispatchWorkspaceUpdateEvent,
    armTabLocalRecovery,
    reportCommitted: () => enqueueOutcomeNotification({
      message: "Providers saved.",
      tone: "success"
    }),
    reportDefinitiveFailure: (message) => enqueueOutcomeNotification({
      message: `Providers were not saved. ${message}`,
      tone: "error"
    }),
    readCredentialAuthority: () => {
      const current = readCredentialSession();
      return {
        credential: current.credential,
        credentialRevision: current.revision,
        credentialImportRunning: credentialImportIsRunning(
          current.importWorkflow
        )
      };
    },
    readApiClient: () => apiClientRef.current,
    readSelectionEditDisabledReason: () => jobSelectionEditDisabledReason(readSelectedJobState()),
    readCurrentJobScope,
    credentialIsUsable: credentialCanSign
  } satisfies JobProviderSelectionCoordinatorPorts);
  function beginJobProviderSelectionEditForJobAnalysis(
    candidate: ReadyToEdit
  ): boolean {
    if (!selectionEditCanBegin() || !analysisKindSelectionIsSettled(analysisKindController.read())) {
      return false;
    }
    const admitted = jobProviderSelectionController.admitEdit(candidate);
    if (admitted === undefined) return false;
    const selectedJob = readSelectedJobState();
    const currentJobScope = readCurrentJobScope();
    if (
      selectedJob?.observation !== "current" ||
      currentJobScope === undefined ||
      !sameJobRequestScope(candidate.scope, currentJobScope)
    ) return false;
    const analysisKindRef = selectedJob.snapshot.analysisKindRef;
    if (readSelectedAnalysisKindRef() !== analysisKindRef) {
      selectAnalysisKindRef(analysisKindRef);
      if (readSelectedAnalysisKindRef() !== analysisKindRef) return false;
    }
    return jobProviderSelectionCoordinator.beginEdit(admitted);
  }

  useEffect(() => {
    if (!restoreNavigationByCredential) return;
    const resume = pendingCredentialNavigationResume.current;
    if (resume === null) return;
    const action = planCredentialNavigationResume({
      currentIdentity: credential === null
        ? null
        : credentialNavigationIdentity(credential),
      credentialRevision,
      resume,
      projects: projectDirectoryController.read(),
      projectScope: readCurrentProjectScope(),
      analysisKinds: analysisKindController.read(),
      selectedAnalysisKindRef: readSelectedAnalysisKindRef(),
      analysisKindSelectionAllowed: jobCreateCanChangeScope(readJobCreate()),
      jobs: jobDirectoryController.read()
    });
    switch (action.kind) {
      case "wait": return;
      case "complete":
      case "dismiss":
        pendingCredentialNavigationResume.current = null;
        return;
      case "continue-projects":
        projectReadCoordinator.continue();
        return;
      case "select-project":
        selectDiscoveredProjectRef(action.projectRef, true);
        return;
      case "continue-analysis-kinds":
        directoryDiscoveryReadCoordinator.analysisKinds.continue();
        return;
      case "select-analysis-kind":
        selectAnalysisKindRef(action.analysisKindRef, true);
        return;
      case "continue-jobs":
        jobListReadCoordinator.continue();
        return;
      case "select-job":
        selectRetainedJobRef(action.jobRef, true);
        return;
    }
  }, [
    analysisKindDiscovery,
    credential,
    credentialRevision,
    jobCreate,
    jobDirectory,
    projectDirectory,
    restoreNavigationByCredential
  ]);

  useEffect(() => {
    if (
      !restoreNavigationByCredential ||
      credential === null ||
      pendingCredentialNavigationResume.current !== null
    ) return;
    credentialNavigationRetention.remember(
      credentialNavigationIdentity(credential),
      readCredentialNavigation()
    );
  }, [
    analysisKindDiscovery,
    credential,
    credentialRevision,
    credentialNavigationRetention,
    jobCreate,
    jobDirectory,
    projectDirectory,
    restoreNavigationByCredential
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
  const jobCreateStart = jobCreateStartAdmission({
    workflow: jobCreate,
    currentWorkflow: jobCreate,
    credential,
    credentialImportRunning,
    apiOrigin: apiClient.origin,
    projectLoading: projectDiscoveryRefreshRunning(projectDiscovery),
    scope: currentProjectScope,
    analysisKindSelectionAdmitted,
    credentialIsUsable: credentialCanSign
  });
  const descriptionUpdateDisabled = jobDescriptionUpdateStartAdmission({
    credential,
    credentialImportRunning,
    apiOrigin: apiClient.origin,
    scope: currentJobScope,
    selectedJob: selectedJobState,
    jobList,
    update: jobDescriptionUpdate,
    credentialIsUsable: credentialCanSign
  }).status === "blocked";
  const currentDescriptionTarget = jobDescriptionUpdateTarget(currentJobScope);
  const workspaceSnapshot: WorkspaceSnapshot = {
    uploads,
    uploadTransfer,
    uploadDeletion,
    selectedUpload,
    uploadDownload,
    uploadDescription,
    apiOrigin: apiClient.origin,
    notifications,
    identity: {
      contextKey: JSON.stringify([apiClient.origin, credentialRevision]),
      credential: signingCredentialFacts(credential),
      rememberedCredentials: rememberedSigningCredentialFacts(
        credentialPersistence.rememberedCredentials
      ),
      invitation: invitationState,
      importWorkflow: credentialSession.importWorkflow,
      persistence: credentialPersistence.state,
      credentialChangeLocked,
      credentialLockedBySignedMutation,
      authenticationVerification
    },
    tabLocalMutationRecovery,
    signingReadiness,
    projectScope: {
      currentScope: currentProjectScope,
      projectDiscovery,
      analysisKindDiscovery,
      selectedProjectRef: projectRef,
      selectedAnalysisKindRef: currentJobCreateDraft.analysisKindRef,
      projectSelectionLocked: !projectSelectionChangeAllowed(),
      analysisKindSelectionDisabled: !jobCreateCanChangeScope(jobCreate),
      analysisKindReadDisabled: !jobCreateCanEdit(jobCreate),
      frozenRecoveryProjectRef:
        jobCreate.tag === "unconfirmed" &&
        projectRef === null
          ? jobCreate.attempt.projectRef
          : null
    },
    jobCreate: {
      workflow: jobCreate,
      retry: jobCreateRetry,
      start: jobCreateStart
    },
    analysisProvider: {
      state: analysisProviderDiscovery,
      currentScope: currentAnalysisProviderScope
    },
    jobList: {
      state: jobList,
      items: currentProjectScope === undefined
        ? []
        : jobDirectoryItemsForScope(jobDirectory, currentProjectScope),
      selectionDisabled: !jobSelectionChangeAllowed()
    },
    jobScoped: {
      uploadSet: jobUploadSet,
      manualReadStatus: selectedJobManualReadStatus(),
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
        currentPrincipalRef: credential?.principalRef ?? null
      },
      deletion: jobDeletion,
      stateUpdate: jobStateUpdate,
      providerSelection: jobProviderSelectionState,
      executionAttempts,
      analysisResults: analysisResultState
    },
    developerRequestHistory
  };
  function readRefreshProviderScope() {
    const scope = readCurrentProjectScope();
    const kind = readSelectedAnalysisKindRef();
    return admittedAnalysisProviderRequestScope(scope,
      scope === undefined || kind === null ? undefined : analysisKindController.selectionTarget(scope, kind));
  }
  const updatePolicyActive = useRef(true);
  /** Composition grants owner primitives; all action-to-effect decisions live in the shared declaration. */
  function workspaceUpdatePorts(): WorkspaceUpdatePorts {
    return {
      resources, readProjectScope: readCurrentProjectScope,
      readSelectedJobTarget: () => {
        const selected = readSelectedJobState();
        return readCurrentJobScope() !== undefined && selected?.observation === "current" ? selected.target : undefined;
      },
      reconcileUploadDirectory: uploadListReadCoordinator.observeMetadata,
      acceptUploadMetadata: selectedUploadController.acceptMetadata,
      jobDirectory: jobDirectoryConsequenceExecutor,
      createdJobs: { automaticallyRead: automaticallyReadCreatedJob, read: jobCreateCoordinator.readCommitted },
      refreshUploadsAfterMutation: uploadListReadCoordinator.refreshAfterMutation,
      refreshUploadsAfterDeletion: uploadListReadCoordinator.refreshAfterDeletion,
      readProjectSelection, readSelectedUpload: selectedUploadController.read,
      deleteSelectedUpload: selectedUploadController.acceptDeletion,
      reconcileDeletedUploadMembership: jobUploadSetCoordinator.observeUploadDeletion,
      captureUploadReadCancellation: () => signedRequests.captureCancellation("upload-read"),
      reportOutcome: (message, tone) => enqueueOutcomeNotification({ message, tone })
    };
  }
  /** Effect cleanup blocks late settlements without making reusable resource owners permanently disposed. */
  function dispatchWorkspaceUpdateEvent(event: WorkspaceUpdateEvent): void {
    if (updatePolicyActive.current) applyWorkspaceUpdateEvent(event, workspaceUpdatePorts());
  }
  const refreshCommands = useRef<WorkspaceCommands | undefined>(undefined);
  const [resources] = useState(() => createWorkspaceRefreshResources({
    controllers: {
      credential: credentialSessionController, analysisSelection: jobCreateController,
      jobDeletion: jobDeletionController, projects: projectDirectoryController, projectUsage: projectUsageController,
      kinds: analysisKindController, providers: analysisProviderController,
      uploads: uploadDirectoryController, uploadDetails: selectedUploadController,
      jobs: jobDirectoryController, providerSelection: jobProviderSelectionController,
      attempts: executionAttemptController, results: analysisResultController
    },
    scope: {
      credential: readCurrentCredentialScope, project: readCurrentProjectScope,
      job: readCurrentJobScope, provider: readRefreshProviderScope
    },
    refresh: {
      projects: () => refreshCommands.current?.projectScope.refreshProjects(),
      kinds: () => refreshCommands.current?.projectScope.refreshAnalysisKindsPreservingProviderEdit(),
      providers: () => refreshCommands.current?.analysisProvider.refresh(),
      uploads: () => {
        const scope = readCurrentProjectScope();
        if (scope !== undefined) refreshCommands.current?.uploads.read({ kind: "refresh", scope });
      },
      uploadDetails: () => {
        const state = selectedUploadController.read();
        if (state.status !== "idle") refreshCommands.current?.selectedUpload.refresh(state.target);
      },
      jobs: () => refreshCommands.current?.jobList.refresh(),
      jobDetails: () => {
        const selected = jobDirectoryController.read().selected;
        if (selected !== undefined) refreshCommands.current?.selectedJob.refresh(selected);
      },
      providerSelection: () => refreshCommands.current?.providerSelection.read(),
      attempts: () => refreshCommands.current?.executionAttempts.refresh(),
      results: () => refreshCommands.current?.analysisResults.refresh()
    }
  }));
  useEffect(() => {
    updatePolicyActive.current = true;
    return () => {
      updatePolicyActive.current = false;
      Object.values(resources).forEach(resource => resource.dispose());
    };
  }, [resources, apiClient.origin]);
  const workspaceCommands: WorkspaceCommands = {
    projectUsage: { controller: projectUsageController, ...projectUsageReadCoordinator },
    resources,
    uploads: uploadListReadCoordinator,
    uploadTransfer: {
      ...uploadTransferCoordinator,
      start: (scope, file, description) => {
        if (!uploadDeletionIsActive(uploadDeletionController.read())) uploadTransferCoordinator.start(scope, file, description);
      }
    },
    selectedUpload: selectedUploadReadCoordinator,
    uploadDownload: uploadDownloadCoordinator,
    uploadDescription: uploadDescriptionCoordinator,
    uploadDeletion: uploadDeletionCoordinator,
    jobUploadSet: {
      ...jobUploadSetCoordinator,
      beginEdit: (candidate, job) => selectionEditCanBegin() && jobUploadSetCoordinator.beginEdit(candidate, job),
      read: (candidate) => startManualSelectedJobRead(() => jobUploadSetCoordinator.read(candidate))
    },
    notifications: {
      reportIssue: (message) => enqueueOutcomeNotification({ message, tone: "error" }),
      dismiss: (notificationId) => setNotifications((current) =>
        dismissNotification(current, notificationId)
      )
    },
    identity: {
      remember: () => {
        if (credential !== null) credentialAuthorityRuntime.remember(credential);
      },
      removeSavedCopy: () => {
        if (credential !== null) credentialAuthorityRuntime.removeSavedCopy(
          credential
        );
      },
      useRememberedCredential: credentialAuthorityRuntime.selectRemembered,
      loadProjectsForCredential,
      removeRememberedCredential: credentialAuthorityRuntime.removeRemembered,
      beginReplacement: beginCredentialImport,
      forget: () => {
        if (credential !== null) void credentialAuthorityRuntime.forget(
          credential
        );
      },
      selectFile: (file) => void handleCredentialFileSelected(file),
      changeDraft: updateCredentialJsonDraft,
      pasteCredentialText: handleCredentialTextPaste,
      activateInvitation: () => {
        if (invitation === undefined || credentialChangeIsLocked() ||
            credentialImportIsRunning(readCredentialSession().importWorkflow)) return;
        void invitation.activate(
          (token) => ports.runInvitationAcceptance({ apiOrigin: apiClient.origin, token }),
          credentialImportRuntime.importFrom
        );
      },
      dismissInvitation: () => {
        const pending = invitation?.read();
        if (pending?.status !== "pending") return;
        invitation?.dismiss();
        if (pending.error !== undefined) credentialImportRuntime.cancel();
      },
      importDraft: importCredentialJsonDraft,
      cancelImport: cancelCredentialImport,
      verifyAuthentication: authenticationVerificationCoordinator.verify
    },
    projectScope: {
      refreshProjects: () => {
        projectReadCoordinator.refresh();
        projectUsageReadCoordinator.refresh();
      },
      continueProjects: projectReadCoordinator.continue,
      selectProject: selectDiscoveredProjectRef,
      refreshAnalysisKinds:
        directoryDiscoveryReadCoordinator.analysisKinds.refresh,
      refreshAnalysisKindsPreservingProviderEdit: () => {
        if (jobProviderSelectionEditIsActive(readJobProviderSelection())) return;
        directoryDiscoveryReadCoordinator.analysisKinds.refresh();
      },
      continueAnalysisKinds:
        directoryDiscoveryReadCoordinator.analysisKinds.continue,
      selectAnalysisKind: selectAnalysisKindRef,
      selectAnalysisKindPreservingProviderEdit: (analysisKindRef) => {
        if (jobProviderSelectionEditIsActive(readJobProviderSelection())) return;
        selectAnalysisKindRef(analysisKindRef);
      }
    },
    analysisProvider: {
      refresh: directoryDiscoveryReadCoordinator.analysisProviders.refresh,
      continue: directoryDiscoveryReadCoordinator.analysisProviders.continue
    },
    jobList: {
      refresh: jobListReadCoordinator.refresh,
      continue: jobListReadCoordinator.continue,
      select: selectRetainedJobRef
    },
    jobCreate: {
      activateDraft: cancelPendingCredentialNavigationResume,
      editDescription: (candidate, value) => {
        cancelPendingCredentialNavigationResume();
        jobCreateCoordinator.editDescription(candidate, value);
      },
      editSpecification: (candidate, value) => {
        cancelPendingCredentialNavigationResume();
        jobCreateCoordinator.editSpecification(candidate, value);
      },
      retry: (candidate) => {
        cancelPendingCredentialNavigationResume();
        jobCreateCoordinator.retry(candidate);
      },
      cancelPreparation: jobCreateCoordinator.cancelPreparation,
      stopWaiting: jobCreateCoordinator.stopWaiting,
      startNew: (candidate) => {
        if (selectionEditIsActive()) return;
        cancelPendingCredentialNavigationResume();
        jobCreateCoordinator.startNew(candidate);
      },
      startFromSelected: (candidate, selected) => {
        if (
          readSelectedJobState() !== selected ||
          selected.observation !== "current" ||
          selected.specification === undefined ||
          selectedJobDetailReadIsRunningFor(
            jobDirectoryController.read().detailRead,
            jobRequestScope(selected.target.scope, selected.target.selection)
          ) ||
          !jobSelectionChangeAllowed()
        ) return false;
        const scope = readCurrentProjectScope();
        if (
          scope === undefined ||
          !sameProjectRequestScope(scope, selected.target.scope)
        ) return false;
        const analysisTarget = analysisKindController.selectionTarget(
          scope,
          selected.snapshot.analysisKindRef
        );
        if (analysisTarget === undefined) return false;
        const chain = projectEffectChain(scope);
        const source = chain.narrow(() =>
          readSelectedJobState() === selected && jobSelectionChangeAllowed() &&
          !selectedJobDetailReadIsRunningFor(jobDirectoryController.read().detailRead,
            jobRequestScope(selected.target.scope, selected.target.selection)));
        const previousAnalysisKindRef = jobCreateDraft(candidate).analysisKindRef;
        const started = jobCreateCoordinator.deriveDraft(candidate, {
          analysisKindRef: selected.snapshot.analysisKindRef,
          description: selected.snapshot.description,
          specification: selected.specification
        }, source.scopeIsCurrent);
        if (started === undefined) return false;
        cancelPendingCredentialNavigationResume();
        const selection = jobCreateSelectionAuthority(started);
        const draftIsReachable = () => {
          const workflow = readJobCreate();
          return jobCreateHasUserDraft(workflow) ||
            (workflow.tag !== "editing" && jobCreateSelectionAuthority(workflow) === selection);
        };
        const current = readJobCreate();
        if (!chain.scopeIsCurrent() || !jobCreateCanChangeScope(current) || jobCreateSelectionAuthority(current) !== selection) return draftIsReachable();
        if (previousAnalysisKindRef !== analysisTarget.selection) {
          workspaceContextTransitionExecutor.executeAnalysisProvider(
            planAnalysisProviderContextChange(analysisTarget.selection), selection, chain
          );
        }
        return draftIsReachable();
      },
      discardDraft: (candidate) => {
        if (!jobCreateCoordinator.discardDraft(candidate)) return false;
        cancelPendingCredentialNavigationResume();
        return true;
      },
      readCommitted: (candidate) => {
        if (selectionEditIsActive()) return false;
        cancelPendingCredentialNavigationResume();
        return jobCreateCoordinator.readCommitted(candidate);
      },
      submit: (candidate) => {
        cancelPendingCredentialNavigationResume();
        jobCreateCoordinator.submit(candidate);
      }
    },
    selectedJob: {
      saveDescription: jobDescriptionUpdateCoordinator.save,
      cancelPreparation: jobDescriptionUpdateCoordinator.cancelPreparation,
      pauseRecovery: jobDescriptionUpdateCoordinator.pauseRecovery,
      resumeRecovery: jobDescriptionUpdateCoordinator.resumeRecovery,
      discardRecovery: jobDescriptionUpdateCoordinator.discardRecovery,
      readSpecification: (candidate) => startManualSelectedJobRead(
        () => readSelectedJobDetails(candidate)
      ),
      refresh: (candidate) => startManualSelectedJobRead(
        () => selectedJobReadCoordinator.refreshTarget(candidate.target)
      )
    },
    stateUpdate: {
      update: (candidate) => {
        if (!selectionEditIsActive()) jobStateUpdateCoordinator.updateExact(candidate);
      },
      cancelPreparation: jobStateUpdateCoordinator.cancelPreparation,
      stopWaiting: jobStateUpdateCoordinator.stopWaiting,
      discard: jobStateUpdateCoordinator.discard
    },
    deletion: {
      delete: (candidate) => {
        if (!selectionEditIsActive()) jobDeletionCoordinator.deleteExact(candidate);
      },
      retry: (candidate) => {
        if (!selectionEditIsActive()) jobDeletionCoordinator.retryExact(candidate);
      },
      cancelPreparation: jobDeletionCoordinator.cancelPreparation,
      stopWaiting: jobDeletionCoordinator.stopWaiting,
      discardRecovery: jobDeletionCoordinator.discardRecovery
    },
    cancellation: {
      begin: (candidate) => !selectionEditIsActive() && jobCancellationCoordinator.begin(candidate),
      keep: (candidate) => candidate.status === "confirming" &&
        jobCancellationCoordinator.keep(candidate),
      confirm: confirmJobCancellation,
      retry: retryJobCancellation,
      cancelPreparation: jobCancellationCoordinator.cancelPreparation,
      stopWaiting: jobCancellationCoordinator.stopWaiting,
      pause: (candidate) => candidate.status === "unconfirmed" &&
        jobCancellationCoordinator.pause(candidate),
      acceptObserved: (candidate) => candidate.status === "unconfirmed" &&
        jobCancellationCoordinator.acceptObserved(candidate),
      resume: (candidate) => candidate.status === "not-tracked" &&
        jobCancellationCoordinator.resume(candidate),
      discard: jobCancellationCoordinator.discard
    },
    providerSelection: {
      read: () => startManualSelectedJobRead(refreshJobProviderSelection),
      beginEdit: (candidate) => selectionEditCanBegin() && jobProviderSelectionCoordinator.beginEdit(candidate),
      beginEditForJobAnalysis: beginJobProviderSelectionEditForJobAnalysis,
      toggle: jobProviderSelectionCoordinator.toggle,
      clear: jobProviderSelectionCoordinator.clear,
      preview: jobProviderSelectionCoordinator.preview,
      cancel: jobProviderSelectionCoordinator.cancel,
      confirm: jobProviderSelectionCoordinator.confirm,
      applyEdit: jobProviderSelectionCoordinator.applyEdit,
      discardEdit: jobProviderSelectionCoordinator.discardEdit
    },
    executionAttempts: {
      refresh: () => startManualSelectedJobRead(refreshExecutionAttempts),
      continue: () => startManualSelectedJobRead(
        executionAttemptReadCoordinator.continue
      )
    },
    analysisResults: {
      refresh: () => startManualSelectedJobRead(refreshAnalysisResults),
      continue: () => startManualSelectedJobRead(
        analysisResultReadCoordinator.list.continue
      ),
      open: analysisResultReadCoordinator.result.open,
      retryRead: analysisResultReadCoordinator.result.retry
    }
  };
  refreshCommands.current = workspaceCommands;
  return <View ref={viewRef} snapshot={workspaceSnapshot} commands={workspaceCommands} />;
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
