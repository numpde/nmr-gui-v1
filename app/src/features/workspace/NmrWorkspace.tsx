import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type { ChangeEvent, ClipboardEvent } from "react";
import { AdmittedButton } from "../../ui/AdmittedButton";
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
  buildAuthenticationVerificationUrl,
  type AuthenticationVerificationResult
} from "../../api/authentication-verification";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import {
  requirePrincipalRef,
  type PrincipalRef
} from "../../api/principal-ref";
import { createApiClient } from "../../api/client";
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
  acceptCancelledJobWithoutReceipt as acceptCancelledJobWithoutReceiptState,
  cancelJobCancellationPreparation as cancelJobCancellationPreparationState,
  dismissJobCancellationConfirmation,
  jobCancellationHasTabLocalRecovery,
  jobCancellationAttempt,
  jobCancellationCanBeginConfirmation,
  jobCancellationProjectScope,
  jobCancellationActorMatches,
  jobCancellationIsRetry,
  jobCancellationLifecycleIsCancelled,
  jobCancellationLocksCredential,
  jobCancellationLocksProjectScope,
  markJobCancellationRunning,
  recordJobCancellationPortFailure,
  recordJobCancellationPreparationFailure,
  recordJobCancellationResult,
  reconcileStoppedJobCancellation,
  clearJobCancellationFeedbackOutsideScope,
  resumeTrackingJobCancellation as resumeTrackingJobCancellationState,
  stopTrackingJobCancellation as stopTrackingJobCancellationState,
  stopWaitingForJobCancellation as stopWaitingForJobCancellationState,
  type JobCancellationPreparing,
  type JobCancellationRunning,
  type JobCancellationRetryBlock,
  type JobCancellationSettled,
  type JobCancellationState
} from "./job-cancellation-workflow";
import {
  admitPreparedJobCancellation,
  beginAdmittedJobCancellation,
  currentJobCancellationRetryBlock,
  currentJobCancellationObservation,
  jobCancellationTarget,
  prepareCurrentJobCancellationRetry,
  prepareCurrentJobCancellation,
  type JobCancellationAuthority,
  type JobCancellationTarget
} from "./job-cancellation-admission";
import {
  cancelCredentialImportWorkflow,
  completeCredentialImport,
  credentialImportIsOpen,
  editCredentialImportDraft,
  failCredentialImport,
  openCredentialImport,
  rejectCredentialImportDraft,
  startCredentialImport,
  type CredentialImportWorkflow
} from "./credential-import-workflow";
import {
  useCredentialPersistence,
  type CredentialPersistenceState
} from "./credential-persistence";
import {
  recordJobCancellationHandoff,
  recordJobCancellationSettled,
  resetJobCancellationRuntimeForContext,
  stopWaitingForJobCancellationRuntime,
  transitionJobCancellationRuntime
} from "./job-cancellation-runtime";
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
  type JobListItem,
  type JobListResult,
  type JobListSuccess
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
  useDeveloperRequestLedger,
  type DeveloperRequestHistoryEntry,
  type DeveloperRequestRun
} from "../../diagnostics/developer-request-ledger";
import {
  problemSummary
} from "../../api/problem-response";
import { AnalysisResultsPanel } from "./AnalysisResultsPanel";
import { ExecutionAttemptsPanel } from "./ExecutionAttemptsPanel";
import { AnalysisProviderDirectoryPanel } from "./AnalysisProviderDirectoryPanel";
import { JobProviderSelectionPanel } from "./JobProviderSelectionPanel";
import { PreviewFacts } from "./PreviewFacts";
import {
  formatTimestampForDisplay,
  RelativeTime
} from "../RelativeTime";
import {
  admitAnalysisResultRead,
  analysisResultItemsForScope,
  analysisResultListUpdateFromResult,
  analysisResultPageTarget,
  analysisResultReadStateFromResult,
  runningAnalysisResultList,
  runningAnalysisResultRead,
  type AnalysisResultListReadTarget,
  type AnalysisResultListState,
  type AnalysisResultPageTarget,
  type AnalysisResultReadTarget,
  type AnalysisResultReadState
} from "./analysis-result-state";
import {
  executionAttemptListUpdateFromResult,
  executionAttemptPageTarget,
  executionAttemptsForScope,
  runningExecutionAttemptList,
  type ExecutionAttemptListReadTarget,
  type ExecutionAttemptListState,
  type ExecutionAttemptPageTarget
} from "./execution-attempt-list-state";
import { useFocusOwnership } from "../focus-ownership";
import {
  beginJobCreateSigning,
  committedJobCreateSnapshot,
  createJobCreateWorkflow,
  editJobCreateDraft,
  jobCreateCanChangeScope,
  jobCreateCanEdit,
  jobCreateDraft,
  jobCreateHasTabLocalRecovery,
  jobCreateLocksCredential,
  jobCreateMessage,
  jobCreateRetryBlockedMessage,
  jobCreateRetryDecision,
  markJobCreateAwaitingConfirmation,
  observeJobCreateFromRead,
  recordJobCreatePortFailure,
  recordJobCreatePreparationFailure,
  recordJobCreatePreHandoffFailure,
  recordJobCreateResult,
  retryJobCreateUnchanged,
  resumeTrackingJobCreate,
  startDifferentJobCreate,
  startNewJobCreate,
  stopTrackingJobCreate,
  stopWaitingForJobCreate,
  type JobCreateAwaitingWorkflow,
  type JobCreateDraft,
  type JobCreateEditingWorkflow,
  type JobCreateRetryDecision,
  type JobCreateSettledWorkflow,
  type JobCreateSigningWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "./job-create-workflow";
import {
  admitJobCreateObservation,
  jobCreateObservationFromFailure,
  jobCreateObservationBlockedMessage,
  jobCreateObservationDecision,
  jobCreateOwnsRecoveryAttempt,
  runningJobCreateObservation,
  type JobCreateObservationDecision,
  type JobCreateObservationState
} from "./job-create-observation";
import { JobCreateUnconfirmedRecovery } from "./JobCreateUnconfirmedRecovery";
import {
  changeJobCreateTrackingRuntime,
  endJobCreateBeforeHandoff,
  ensureJobCreateRuntimeIdentity,
  reconcileJobCreateObservation,
  recordJobCreateHandoff,
  recordJobCreatePortFailureRuntime,
  recordJobCreateSettled,
  resetJobCreateRuntimeForContext,
  startJobCreateSigningRuntime,
  stopWaitingForJobCreateRuntime
} from "./job-create-runtime";
import {
  admitAnalysisKindSelection,
  analysisKindDiscoveryUpdateFromResult,
  analysisKindItemsForScope,
  analysisKindPageTarget,
  analysisKindSelectionTarget,
  runningAnalysisKindDiscovery,
  type AnalysisKindDiscoveryState,
  type AnalysisKindPageTarget,
  type AnalysisKindReadTarget,
  type AnalysisKindSelectionTarget
} from "./analysis-kind-discovery-state";
import {
  analysisProviderItemsForScope,
  completeAnalysisProviderDiscovery,
  startAnalysisProviderDiscovery,
  type AnalysisProviderDiscoveryState,
  type AnalysisProviderReadTarget
} from "./analysis-provider-discovery-state";
import {
  admittedAnalysisProviderRequestScope,
  type AnalysisProviderRequestScope
} from "./analysis-provider-request-scope";
import {
  admitJobSelection,
  jobListUpdateFromResult,
  jobListPageTarget,
  jobListRequestScope,
  jobListResponseForScope,
  markRetainedJobCancelled,
  mergeRetainedJobSnapshot,
  retainedJobSelectionTarget,
  retainedJobObservation,
  runningJobList,
  type JobListPageTarget,
  type JobListReadTarget,
  type JobListState
} from "./job-list-state";
import {
  markSelectedJobCancelled,
  reconcileSelectedJob,
  reselectJobSnapshot,
  replaceSelectedJobSnapshot,
  retainSelectedJobObservation,
  selectJobRead,
  selectedJobRequestTarget,
  selectJobSnapshot,
  type SelectedJob,
  type SelectedJobResourceSelection,
  type SelectedJobState
} from "./selected-job-state";
import { admitReadTarget, refreshTarget } from "./page-target";
import {
  admittedJobRequestScope,
  jobSelectionTarget,
  sameJobRequestScope,
  sameJobSelectionTarget,
  type JobRequestScope,
  type JobSelectionTarget
} from "./job-request-scope";
import {
  cancelJobDescriptionUpdatePreparation,
  failJobDescriptionUpdateBeforeHandoff,
  handOffJobDescriptionUpdate,
  jobDescriptionUpdateMatchesTarget,
  jobDescriptionUpdateHasTabLocalRecovery,
  jobDescriptionUpdateLocksContext,
  observeJobDescriptionUpdate,
  prepareJobDescriptionUpdate,
  recordJobDescriptionUpdateRejection,
  recordJobDescriptionUpdateSuccess,
  recordUnconfirmedJobDescriptionUpdate,
  resumeTrackingJobDescriptionUpdate,
  stopTrackingJobDescriptionUpdate,
  type JobDescriptionRecovery,
  type JobDescriptionUpdateState,
  type JobDescriptionUpdateTarget
} from "./job-description-update-workflow";
import {
  beginJobProviderSelectionDraft,
  beginJobProviderSelectionRead,
  cancelJobProviderSelectionDraft,
  cancelJobProviderSelectionPreview,
  confirmJobProviderSelectionClear,
  confirmJobProviderSelectionReplacement,
  jobProviderSelectionHasTabLocalRecovery,
  jobProviderSelectionMutationLocksContext,
  markJobProviderSelectionUpdateRunning,
  previewJobProviderSelectionDraft,
  recordJobProviderSelectionPreparationFailure,
  recordJobProviderSelectionPortFailure,
  resetJobProviderSelectionForContext,
  recordJobProviderSelectionRead,
  recordJobProviderSelectionUpdateResult,
  replaceJobProviderSelectionDraft,
  returnToJobProviderSelectionPreview,
  sameJobProviderSelectionResource,
  type JobProviderSelectionContextChange,
  type JobProviderSelectionUnconfirmed,
  type JobProviderSelectionWorkflow
} from "./job-provider-selection-workflow";
import {
  discardJobDescriptionUpdateRecoveryRuntime,
  endJobDescriptionUpdateBeforeHandoff,
  reconcileJobDescriptionUpdateObservation,
  recordJobDescriptionUpdateHandoff,
  recordJobDescriptionUpdateSettled,
  resetJobDescriptionUpdateRuntimeForContext,
  transitionJobDescriptionUpdateRuntime
} from "./job-description-update-runtime";
import {
  admittedProjectRequestScope,
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  credentialRequestScope,
  sameCredentialRequestScope
} from "./credential-request-scope";
import {
  admitProjectSelection,
  projectDiscoveryUpdateFromResult,
  projectDiscoveryRefreshRunning,
  projectItemsForScope,
  projectPageTarget,
  projectSelectionTarget,
  runningProjectDiscovery,
  type ProjectDiscoveryState,
  type ProjectPageTarget,
  type ProjectReadTarget,
  type ProjectSelectionTarget
} from "./project-discovery-state";
import {
  createRequestLifetimeRegistry,
  type RequestLease,
  type SignedRequestOwner
} from "./request-lifetime";
import { usePublishedState } from "../../ui/use-published-state";
import type {
  DiscoveryFailure,
  SignedReadFailureState
} from "./discovery-failure";
import {
  developerSnapshotFromJobCancellationResult,
  developerSnapshotFromJobCreateResult,
  developerSnapshotFromJobDescriptionUpdateResult,
  developerSnapshotFromJobProviderSelectionUpdateResult,
  developerSnapshotFromReadFailure,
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
  type ReadDeveloperOwner,
  type ReadFailureContext
} from "./developer-request-evidence";
import type { WorkspacePorts } from "./workspace-ports";

function soleItemWhenComplete<T>(
  items: readonly T[],
  complete: boolean
): T | undefined {
  return complete && items.length === 1 ? items[0] : undefined;
}

const SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE =
  "The selected Job was returned with conflicting identity details.";
const JOB_DESCRIPTION_HINT =
  "Describe this analysis job briefly.";
const JOB_ANALYSIS_INPUT_HINT =
  "Type/paste the data here. It will be sent to the analysis provider as-is.";
const CREDENTIAL_JSON_IMPORT_HINT = "Paste credential JSON";

type NmrWorkspaceProps = {
  runtimeConfig: ApiRuntimeConfig;
  workspacePorts: WorkspacePorts;
};

type SigningReadiness = "credential-required" | "https-required" | "ready";

type JobListRefreshAdmission =
  | { status: "ready"; scope: ProjectRequestScope }
  | {
      status: "blocked";
      reason: "project-required" | "list-running" | "description-mutating";
    };

type JobCreateStartAdmission =
  | {
      status: "ready";
      credential: ImportedSigningCredential;
      scope: ProjectRequestScope;
      workflow: JobCreateEditingWorkflow;
    }
  | {
      status: "blocked";
      reason:
        | "credential-import"
        | "credential-required"
        | "project-loading"
        | "project-required"
        | "analysis-kind-required"
        | "workflow-unavailable";
    };

type JobDescriptionUpdateStartAdmission =
  | {
      status: "ready";
      credential: ImportedSigningCredential;
      scope: JobRequestScope;
      selectedJob: SelectedJob;
      previousUpdate: JobDescriptionUpdateState;
    }
  | { status: "blocked" };

type JobDescriptionPreparing = Extract<
  JobDescriptionUpdateState,
  { status: "preparing" }
>;
type JobDescriptionRunning = Extract<
  JobDescriptionUpdateState,
  { status: "running" }
>;
type JobDescriptionUnconfirmed = Extract<
  JobDescriptionUpdateState,
  { status: "unconfirmed" }
>;
type JobDescriptionNotTracked = Extract<
  JobDescriptionUpdateState,
  { status: "not-tracked" }
>;
type AuthenticationVerificationState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "invalid"; message: string }
  | { status: "success"; httpStatus: 204 }
  | { status: "authentication-failure"; httpStatus: 401; title: string }
  | { status: "problem"; httpStatus: number; title: string }
  | { status: "malformed-response"; httpStatus: number; message: string }
  | { status: "timeout"; message: string }
  | { status: "network-error"; message: string };

type SelectedJobReadState =
  | { status: "idle" }
  | { status: "running"; target: JobSelectionTarget }
  | { status: "error"; target: JobSelectionTarget; message: string };

function credentialImportDraftForSubmission(
  workflow: CredentialImportWorkflow
): string | undefined {
  if (
    workflow.status !== "editing" ||
    workflow.error !== undefined ||
    workflow.draft === ""
  ) return undefined;
  return workflow.draft;
}

type ApiSigningCredential = Readonly<
  Omit<ImportedSigningCredential, "principalRef"> & {
    principalRef: PrincipalRef;
  }
>;
type SignedRequestRun<Owner extends SignedRequestOwner> =
  DeveloperRequestRun<Owner> & {
  lease: RequestLease<Owner>;
};

type SignedBodylessContext<Method extends "GET" | "PUT"> = {
  signedRequest: Rfc9421SignedRequest<Method, undefined>;
  renderSecrets: string[];
};

type SignedJsonBodyContext<Method extends "PATCH" | "POST" | "PUT"> = {
  signedRequest: Rfc9421SignedRequest<Method, string>;
  renderSecrets: string[];
};

type SignedJobCreateContext = SignedJsonBodyContext<"POST">;

type SigningMaterialContext = {
  material: Awaited<ReturnType<WorkspacePorts["buildSigningMaterial"]>>;
  renderSecrets: string[];
};

type SignedReadFailurePhase = "preparation" | ReadFailureContext["phase"];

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
    state: credentialContext,
    read: readCredentialContext,
    revise: reviseCredentialContext
  } = usePublishedState({
    credential: null as ApiSigningCredential | null,
    revision: 0
  });
  const { credential, revision: credentialRevision } = credentialContext;
  const {
    state: credentialImport,
    read: readCredentialImport,
    publish: publishCredentialImport
  } = usePublishedState<CredentialImportWorkflow>(
    openCredentialImport
  );
  const credentialImportOpen = credentialImportIsOpen(credentialImport);
  const importing = credentialImport.status === "importing";
  const credentialJsonDraft = credentialImport.status === "closed"
    ? ""
    : credentialImport.draft;
  const importError = credentialImport.status === "editing"
    ? credentialImport.error ?? null
    : null;
  function readCredentialImportOpen() {
    return credentialImportIsOpen(readCredentialImport());
  }
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileReadAbortController = useRef<AbortController | null>(null);
  const pasteInputRef = useRef<HTMLTextAreaElement>(null);
  const replaceButtonRef = useRef<HTMLButtonElement>(null);
  const focusAfterImportRef = useRef<"paste" | "replace" | null>(
    "paste"
  );
  const {
    state: authenticationVerification,
    read: readAuthenticationVerification,
    publish: publishAuthenticationVerification
  } = usePublishedState<AuthenticationVerificationState>({ status: "idle" });
  const {
    state: projectDiscovery,
    read: readProjectDiscovery,
    publish: publishProjectDiscovery
  } = usePublishedState<ProjectDiscoveryState>({ status: "idle" });
  const {
    state: analysisKindDiscovery,
    read: readAnalysisKindDiscovery,
    publish: publishAnalysisKindDiscovery
  } = usePublishedState<AnalysisKindDiscoveryState>({ status: "idle" });
  const {
    state: analysisProviderDiscovery,
    read: readAnalysisProviderDiscovery,
    publish: publishAnalysisProviderDiscovery
  } = usePublishedState<AnalysisProviderDiscoveryState>({ status: "idle" });
  const {
    state: projectSelection,
    read: readProjectSelection,
    publish: publishProjectSelection
  } = usePublishedState<ProjectSelectionTarget | undefined>(undefined);
  const projectRef = projectSelection?.selection ?? null;
  function readCurrentCredentialScope() {
    const currentCredential = readCredentialContext();
    return credentialRequestScope(
      apiClientRef.current.origin,
      currentCredential.revision,
      currentCredential.credential?.principalRef
    );
  }
  function readCurrentProjectScope() {
    return admittedProjectRequestScope(
      readCurrentCredentialScope(),
      readProjectSelection()
    );
  }
  const {
    state: jobList,
    read: readJobList,
    publish: publishJobList,
    revise: reviseJobList
  } = usePublishedState<JobListState>({ status: "idle" });
  const {
    state: selectedJobState,
    read: readSelectedJobState,
    publish: publishSelectedJobState,
    revise: reviseSelectedJobState
  } = usePublishedState<SelectedJobState>(undefined);
  const {
    state: selectedJobRead,
    read: readSelectedJobRead,
    publish: publishSelectedJobRead
  } = usePublishedState<SelectedJobReadState>({ status: "idle" });
  const {
    state: jobProviderSelection,
    read: readJobProviderSelection,
    publish: publishJobProviderSelection
  } = usePublishedState<JobProviderSelectionWorkflow>({ status: "idle" });
  const {
    state: jobProviderSelectionRecoveryState,
    read: readJobProviderSelectionRecovery,
    publish: publishJobProviderSelectionRecovery
  } = usePublishedState<JobProviderSelectionUnconfirmed | null>(null);
  /**
   * Moves only unknown PUT outcomes into recovery; drafts and confirmed reads
   * belong to the Job context being left and are discarded.
   */
  function resetJobProviderSelectionContext(
    reason: JobProviderSelectionContextChange
  ) {
    const current = readJobProviderSelection();
    const reset = resetJobProviderSelectionForContext(current, reason);
    if (reset.recovery !== undefined) {
      publishJobProviderSelectionRecovery(reset.recovery);
    }
    publishJobProviderSelection(reset.workflow);
  }
  const jobSelection = selectedJobRequestTarget(selectedJobState);
  const {
    state: jobDescriptionUpdate,
    read: readJobDescriptionUpdate,
    revise: reviseJobDescriptionUpdate
  } = usePublishedState<JobDescriptionUpdateState>({ status: "idle" });
  function transitionJobDescriptionUpdate(workflow: JobDescriptionUpdateState) {
    reviseJobDescriptionUpdate((current) =>
      transitionJobDescriptionUpdateRuntime(current, workflow)
    );
  }
  function clearResolvedJobDescriptionUpdate() {
    if (readJobDescriptionUpdate().status !== "not-tracked") {
      transitionJobDescriptionUpdate({ status: "idle" });
    }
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
    read: readJobCancellation,
    revise: reviseJobCancellation
  } = usePublishedState<JobCancellationState>({ status: "idle" });
  function publishJobCancellation(workflow: JobCancellationState) {
    reviseJobCancellation((current) =>
      transitionJobCancellationRuntime(current, workflow)
    );
  }
  function readJobCancellationAuthority(): JobCancellationAuthority {
    const currentCredential = readCredentialContext();
    const currentApiOrigin = apiClientRef.current.origin;
    return jobCancellationAuthority({
      apiOrigin: currentApiOrigin,
      credential: currentCredential.credential,
      scope: readCurrentProjectScope(),
      selectedJob: readSelectedJobState(),
      cancellation: readJobCancellation(),
      credentialImportOpen: readCredentialImportOpen()
    });
  }
  const {
    state: executionAttempts,
    read: readExecutionAttempts,
    publish: publishExecutionAttempts
  } = usePublishedState<ExecutionAttemptListState>({ status: "idle" });
  const {
    state: analysisResults,
    read: readAnalysisResults,
    publish: publishAnalysisResults
  } = usePublishedState<AnalysisResultListState>({ status: "idle" });
  const {
    state: analysisResultRead,
    read: readAnalysisResultRead,
    publish: publishAnalysisResultRead
  } = usePublishedState<AnalysisResultReadState>({ status: "idle" });
  const {
    state: jobCreate,
    read: readJobCreate,
    revise: reviseJobCreate
  } = usePublishedState<JobCreateWorkflow>(
    () => createJobCreateWorkflow({
      identity: null,
      analysisKindRef: null,
      description: "",
      specification: ""
    })
  );
  function readSelectedAnalysisKindRef() {
    return jobCreateDraft(readJobCreate()).analysisKindRef;
  }
  function readCurrentAnalysisProviderScope() {
    const projectScope = readCurrentProjectScope();
    if (projectScope === undefined) return undefined;
    const selected = analysisKindSelectionTarget(
      readAnalysisKindDiscovery(),
      readSelectedAnalysisKindRef()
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
    state: jobCreateObservation,
    read: readJobCreateObservation,
    publish: publishJobCreateObservation
  } = usePublishedState<JobCreateObservationState>({ status: "idle" });
  const [signedRequestLifetimes] = useState(createRequestLifetimeRegistry);
  const {
    history: developerRequestHistory,
    begin: beginDeveloperRequestRun,
    publish: publishDeveloperSnapshot,
    revise: revisePublishedDeveloperSnapshot
  } = useDeveloperRequestLedger<DeveloperSnapshot>();
  function beginSignedRequest<Owner extends SignedRequestOwner>(
    owner: Owner
  ): SignedRequestRun<Owner> {
    const request = Object.freeze({
      ...beginDeveloperRequestRun(owner),
      lease: signedRequestLifetimes.begin(owner)
    });
    return request;
  }
  function releaseSignedRequest(
    request: SignedRequestRun<SignedRequestOwner>
  ) {
    signedRequestLifetimes.releaseController(request.lease);
  }
  function settleDeveloperRequestWhenAborted<
    Owner extends SignedRequestOwner
  >(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) {
    const settle = () => {
      const stopped = freezeDeveloperSnapshot({
        ...snapshot,
        outcome: {
          kind: "client",
          cause: "stopped-waiting",
          message: snapshot.owner === "job-create" ||
              snapshot.owner === "job-cancellation" ||
              snapshot.owner === "job-description-update" ||
              snapshot.owner === "job-provider-selection-update"
            ? "The GUI stopped waiting before the API confirmed whether this mutation was accepted."
            : "The GUI stopped waiting for this request."
        }
      });
      revisePublishedDeveloperSnapshot(
        request.requestRunId,
        snapshot.owner,
        (current) => current.outcome === undefined ? stopped : current
      );
    };
    if (request.lease.signal.aborted) {
      settle();
    } else {
      request.lease.signal.addEventListener("abort", settle, { once: true });
    }
  }
  function publishRequestHandoff<Owner extends SignedRequestOwner>(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) {
    publishSignedRequestSnapshot(snapshot, request);
    settleDeveloperRequestWhenAborted(snapshot, request);
  }
  function publishSignedRequestSnapshot<Owner extends SignedRequestOwner>(
    snapshot: DeveloperSnapshot<Owner>,
    request: SignedRequestRun<Owner>
  ) {
    publishDeveloperSnapshot(freezeDeveloperSnapshot(snapshot), request);
  }
  async function executeSignedRead<
    Owner extends ReadDeveloperOwner,
    Result extends { status: string }
  >({
    request,
    prepare,
    invoke,
    sensitiveQueryNames = [],
    accept,
    ownsRequest,
    fail
  }: {
    request: SignedRequestRun<Owner>;
    prepare: () => Promise<SignedBodylessContext<"GET">>;
    invoke: (
      signed: SignedBodylessContext<"GET">,
      signal: AbortSignal
    ) => Promise<Result>;
    sensitiveQueryNames?: readonly string[];
    accept: (
      result: Result,
      signed: SignedBodylessContext<"GET">
    ) => Pick<DeveloperSnapshot, "outcome">;
    ownsRequest?: () => boolean;
    fail: (phase: SignedReadFailurePhase, error: unknown) => void;
  }): Promise<void> {
    const { lease } = request;
    const requestIsCurrent = () =>
      signedRequestLifetimes.isCurrent(lease) &&
      (ownsRequest?.() ?? true);
    let failureContext: ReadFailureContext | null = null;
    try {
      const signed = await prepare();
      if (!requestIsCurrent()) return;
      const requestSnapshot = developerSnapshotFromSignedRead(
        request,
        signed,
        sensitiveQueryNames
      );
      publishRequestHandoff(requestSnapshot, request);
      failureContext = { snapshot: requestSnapshot, phase: "port" };
      const result = await invoke(signed, lease.signal);
      failureContext = {
        snapshot: requestSnapshot,
        phase: "response-processing"
      };
      if (!requestIsCurrent()) return;
      const outcome = accept(result, signed);
      publishSignedRequestSnapshot(
        { ...requestSnapshot, ...outcome },
        request
      );
    } catch (error) {
      if (!requestIsCurrent()) return;
      fail(failureContext?.phase ?? "preparation", error);
      if (failureContext !== null) {
        publishSignedRequestSnapshot(
          developerSnapshotFromReadFailure(failureContext),
          request
        );
      }
    } finally {
      releaseSignedRequest(request);
    }
  }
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
  const importGeneration = useRef(0);
  const previousApiOrigin = useRef(apiClient.origin);
  // Keep generation guards because abort cannot roll back a mutation accepted by the server.
  // The latest handed-off action by allocation order owns the shared developer details panel;
  // individual result states are still guarded by their own generations.
  function recordCancellationHandoff(
    preparing: JobCancellationPreparing,
    running: JobCancellationRunning,
    snapshot: JobCancellationDeveloperSnapshot,
    request: SignedRequestRun<"job-cancellation">
  ): boolean {
    const next = reviseJobCancellation((current) =>
      recordJobCancellationHandoff(
        current,
        preparing,
        running
      )
    );
    if (next !== running) return false;
    publishRequestHandoff(snapshot, request);
    return true;
  }

  function recordCancellationSettled(
    running: JobCancellationRunning,
    outcome: JobCancellationSettled,
    snapshot: JobCancellationDeveloperSnapshot,
    request: SignedRequestRun<"job-cancellation">
  ): boolean {
    const next = reviseJobCancellation((current) =>
      recordJobCancellationSettled(
        current,
        running,
        outcome
      )
    );
    if (
      next !== outcome
    ) return false;
    publishSignedRequestSnapshot(snapshot, request);
    return true;
  }

  type JobCreateReplacement =
    | JobCreateEditingWorkflow
    | ((workflow: JobCreateWorkflow) => JobCreateEditingWorkflow);

  function resolveJobCreateReplacement(
    workflow: JobCreateWorkflow,
    replacement: JobCreateReplacement
  ): JobCreateEditingWorkflow {
    return typeof replacement === "function"
      ? replacement(workflow)
      : replacement;
  }

  function startJobCreateSigning(signing: JobCreateSigningWorkflow): boolean {
    const next = reviseJobCreate((current) =>
      startJobCreateSigningRuntime(current, signing)
    );
    return next === signing;
  }

  function endJobCreateSigningBeforeHandoff(
    signing: JobCreateSigningWorkflow,
    outcome: JobCreateWorkflow
  ) {
    reviseJobCreate((current) =>
      endJobCreateBeforeHandoff(current, signing, outcome)
    );
  }

  function changeJobCreateTracking(outcome: JobCreateWorkflow) {
    reviseJobCreate((current) =>
      changeJobCreateTrackingRuntime(current, outcome)
    );
  }

  function replaceJobCreate(
    replacement: JobCreateReplacement
  ) {
    reviseJobCreate((current) =>
      resolveJobCreateReplacement(current, replacement)
    );
  }

  function recordJobCreateHandoffRuntime(
    signing: JobCreateSigningWorkflow,
    awaiting: JobCreateAwaitingWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">
  ): boolean {
    const next = reviseJobCreate((current) =>
      recordJobCreateHandoff(
        current,
        signing,
        awaiting
      )
    );
    if (next !== awaiting) return false;
    publishRequestHandoff(snapshot, request);
    return true;
  }

  function recordJobCreatePortFailureAndDetails(
    awaiting: JobCreateAwaitingWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">,
    message: string
  ): void {
    const outcome = recordJobCreatePortFailure(awaiting, message);
    const next = reviseJobCreate((current) =>
      recordJobCreatePortFailureRuntime(
        current,
        awaiting,
        outcome
      )
    );
    if (next !== outcome) return;
    publishSignedRequestSnapshot(snapshot, request);
  }

  function recordJobCreateSettledAndDetails(
    awaiting: JobCreateAwaitingWorkflow,
    outcome: JobCreateSettledWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">
  ): boolean {
    const next = reviseJobCreate((current) =>
      recordJobCreateSettled(
        current,
        awaiting,
        outcome
      )
    );
    if (
      next !== outcome
    ) return false;
    publishSignedRequestSnapshot(snapshot, request);
    return true;
  }

  const ports = workspacePorts;

  function installCredential(imported: ImportedSigningCredential) {
    const credential = admitApiSigningCredential(imported);
    invalidateSignedResults("credential-change");
    reviseCredentialContext((current) => ({
      credential,
      revision: current.revision + 1
    }));
    reviseJobCreate((current) =>
      ensureJobCreateRuntimeIdentity(current, ports.createJobSubmissionIdentity)
    );
    return credential;
  }

  const credentialPersistence = useCredentialPersistence({
    apiOrigin: apiClient.origin,
    credential,
    store: ports.rememberedSigningCredentialStore,
    onRestore: (remembered) => {
      installCredential(remembered);
      publishCredentialImport({ status: "closed" });
    }
  });

  function invalidateSignedResults(
    reason: "credential-change" | "origin-change"
  ) {
    signedRequestLifetimes.cancelAll();
    publishAuthenticationVerification({ status: "idle" });
    publishProjectDiscovery({ status: "idle" });
    publishAnalysisKindDiscovery({ status: "idle" });
    publishAnalysisProviderDiscovery({ status: "idle" });
    publishProjectSelection(undefined);
    publishJobList({ status: "idle" });
    publishSelectedJobState(undefined);
    publishSelectedJobRead({ status: "idle" });
    resetJobProviderSelectionContext(reason);
    reviseJobDescriptionUpdate((current) =>
      resetJobDescriptionUpdateRuntimeForContext(current, reason)
    );
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    publishExecutionAttempts({ status: "idle" });
    reviseJobCancellation((current) =>
      resetJobCancellationRuntimeForContext(current)
    );
    publishJobCreateObservation({ status: "idle" });
    reviseJobCreate((current) =>
      resetJobCreateRuntimeForContext(
        current,
        reason,
        ports.createJobSubmissionIdentity
      )
    );
  }

  useEffect(() => {
    const observation = currentJobCancellationObservation(
      readJobList(),
      readCurrentProjectScope(),
      jobCancellation
    );
    if (observation === undefined) return;
    const reconciled = reconcileStoppedJobCancellation(
      jobCancellation,
      observation
    );
    if (reconciled === jobCancellation) return;
    publishJobCancellation(reconciled);
  }, [apiClient.origin, credential, credentialRevision, jobCancellation, jobList, projectRef]);

  useLayoutEffect(() => {
    apiClientRef.current = apiClient;
    if (previousApiOrigin.current === apiClient.origin) return;
    previousApiOrigin.current = apiClient.origin;
    invalidateSignedResults("origin-change");
  }, [apiClient.origin]);

  useEffect(() => {
    return () => {
      signedRequestLifetimes.cancelAll();
      abortActiveRequest(fileReadAbortController);
      importGeneration.current += 1;
    };
  }, []);

  function applyProjectSelection(target: ProjectSelectionTarget) {
    const currentTarget = readProjectSelection();
    if (
      currentTarget !== undefined &&
      currentTarget.selection === target.selection &&
      sameCredentialRequestScope(currentTarget.scope, target.scope)
    ) {
      return;
    }
    if (
      !jobCreateCanChangeScope(readJobCreate()) ||
      jobCancellationLocksProjectScope(readJobCancellation()) ||
      jobDescriptionUpdateLocksContext(readJobDescriptionUpdate()) ||
      jobProviderSelectionMutationLocksContext(readJobProviderSelection())
    ) {
      return;
    }
    const nextProjectRef = target.selection;
    signedRequestLifetimes.cancelMany([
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
    publishJobList({ status: "idle" });
    publishSelectedJobState(undefined);
    publishSelectedJobRead({ status: "idle" });
    resetJobProviderSelectionContext("project-change");
    clearResolvedJobDescriptionUpdate();
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    publishExecutionAttempts({ status: "idle" });
    publishJobCancellation(
      clearJobCancellationFeedbackOutsideScope(readJobCancellation(), undefined)
    );
    publishAnalysisKindDiscovery({ status: "idle" });
    publishAnalysisProviderDiscovery({ status: "idle" });
    publishProjectSelection(target);
    replaceJobCreate((current) =>
      editJobCreateDraft(
        current,
        { analysisKindRef: null },
        ports.createJobSubmissionIdentity
      )
    );
    if (nextProjectRef !== null) {
      const scope = readCurrentProjectScope();
      if (scope !== undefined) {
        void runAnalysisKindDiscovery(refreshTarget(scope));
        void runJobListFromCurrentCredential(refreshTarget(scope));
      }
    }
  }

  function selectDiscoveredProject(target: ProjectSelectionTarget) {
    const scope = readCurrentCredentialScope();
    if (scope === undefined) return;
    const admitted = admitProjectSelection(
      readProjectDiscovery(),
      scope,
      target
    );
    if (admitted !== undefined) applyProjectSelection(admitted);
  }

  function applyAnalysisKindRef(nextAnalysisKindRef: AnalysisKindRef | null) {
    if (!jobCreateCanChangeScope(readJobCreate())) {
      return;
    }
    signedRequestLifetimes.cancelMany([
      "job-create",
      "analysis-provider-list"
    ]);
    publishAnalysisProviderDiscovery({ status: "idle" });
    replaceJobCreate((current) =>
      editJobCreateDraft(
        current,
        { analysisKindRef: nextAnalysisKindRef },
        ports.createJobSubmissionIdentity
      )
    );
  }

  function selectAnalysisKind(target: AnalysisKindSelectionTarget) {
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    const admitted = admitAnalysisKindSelection(
      readAnalysisKindDiscovery(),
      scope,
      target
    );
    if (admitted !== undefined) applyAnalysisKindRef(admitted.selection);
  }

  function updateJobCreateSpecification(specification: string) {
    if (!jobCreateCanEdit(readJobCreate())) {
      return;
    }
    signedRequestLifetimes.cancel("job-create");
    replaceJobCreate((current) =>
      editJobCreateDraft(
        current,
        { specification },
        ports.createJobSubmissionIdentity
      )
    );
  }

  function updateJobCreateDescription(description: string) {
    if (!jobCreateCanEdit(readJobCreate())) {
      return;
    }
    signedRequestLifetimes.cancel("job-create");
    replaceJobCreate((current) =>
      editJobCreateDraft(
        current,
        { description },
        ports.createJobSubmissionIdentity
      )
    );
  }

  function startNewJobSubmission(candidate: JobCreateWorkflow) {
    if (
      (candidate.tag !== "committed" && candidate.tag !== "observed") ||
      readJobCreate() !== candidate
    ) return;
    signedRequestLifetimes.cancel("job-create");
    cancelJobCreateObservation();
    replaceJobCreate(
      startNewJobCreate(candidate, ports.createJobSubmissionIdentity())
    );
  }

  useEffect(() => {
    const focusTarget = focusAfterImportRef.current;
    if (focusTarget === null || importing || credentialPersistence.busy) {
      return;
    }
    const element = focusTarget === "paste"
      ? pasteInputRef.current
      : replaceButtonRef.current;
    if (element === null) {
      return;
    }
    focusAfterImportRef.current = null;
    element.focus();
  }, [
    credential,
    credentialImportOpen,
    credentialPersistence.busy,
    importing
  ]);

  function resetFileInput() {
    if (fileInputRef.current !== null) {
      fileInputRef.current.value = "";
    }
  }

  function cancelCredentialImport() {
    if (credentialChangeIsLocked()) return;
    if (readCredentialImport().status === "closed") return;
    importGeneration.current += 1;
    abortActiveRequest(fileReadAbortController);
    const credentialPresent = readCredentialContext().credential !== null;
    publishCredentialImport(
      cancelCredentialImportWorkflow(credentialPresent)
    );
    resetFileInput();
    focusAfterImportRef.current = credentialPresent ? "replace" : "paste";
  }

  function beginCredentialImport() {
    if (
      credentialChangeIsLocked() ||
      readCredentialImport().status !== "closed"
    ) return;
    publishCredentialImport(openCredentialImport());
    resetFileInput();
    focusAfterImportRef.current = "paste";
  }

  function finishCredentialImportFailure(message: string) {
    publishCredentialImport(failCredentialImport(
      readCredentialImport(),
      message
    ));
    resetFileInput();
    focusAfterImportRef.current = "paste";
  }

  async function importCredentialText(
    jsonText: string,
    expectedGeneration?: number
  ) {
    if (credentialChangeIsLocked()) return;
    // Manual import supersedes an in-flight browser restore so neither source
    // can replace the credential selected by the later user action.
    credentialPersistence.supersedeRestore();
    const generation = expectedGeneration ?? importGeneration.current + 1;
    importGeneration.current = generation;
    publishCredentialImport(startCredentialImport(
      readCredentialImport(),
      jsonText
    ));
    try {
      if (!clientSigningDocumentFitsByteLimit(jsonText)) {
        publishCredentialImport(rejectCredentialImportDraft(
          readCredentialImport(),
          credentialDocumentTooLargeMessage()
        ));
        resetFileInput();
        focusAfterImportRef.current = "paste";
        return;
      }
      const imported = await ports.importClientSigningJson(jsonText);
      if (importGeneration.current !== generation) {
        return;
      }
      const admitted = installCredential(imported);
      publishCredentialImport(completeCredentialImport(
        readCredentialImport()
      ));
      resetFileInput();
      focusAfterImportRef.current = "replace";
      void credentialPersistence.keepSessionOnly(admitted);
    } catch (error) {
      if (importGeneration.current !== generation) {
        return;
      }
      finishCredentialImportFailure(safeCredentialImportError(error));
    }
  }

  async function handleCredentialFileChange(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const currentImport = readCredentialImport();
    if (
      credentialChangeIsLocked() ||
      currentImport.status === "closed"
    ) return;
    const file = event.currentTarget.files?.[0];
    if (file === undefined) {
      return;
    }
    const generation = importGeneration.current + 1;
    importGeneration.current = generation;
    abortActiveRequest(fileReadAbortController);
    if (file.size > CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES) {
      publishCredentialImport(rejectCredentialImportDraft(
        currentImport,
        credentialDocumentTooLargeMessage()
      ));
      resetFileInput();
      focusAfterImportRef.current = "paste";
      return;
    }
    publishCredentialImport(startCredentialImport(currentImport, ""));
    const fileReadController = new AbortController();
    fileReadAbortController.current = fileReadController;
    let jsonText: string;
    try {
      jsonText = await readBlobText(file, fileReadController.signal);
    } catch {
      if (importGeneration.current !== generation) {
        return;
      }
      finishCredentialImportFailure(
        safeCredentialImportError(new Error("Credential file could not be read."))
      );
      return;
    } finally {
      releaseActiveRequest(fileReadAbortController, fileReadController);
    }
    if (importGeneration.current !== generation) {
      return;
    }
    // File-read cancellation ends at text handoff; import owns supersession
    // through the captured generation from this point onward.
    await importCredentialText(jsonText, generation);
  }

  function handleCredentialJsonChange(event: ChangeEvent<HTMLTextAreaElement>) {
    if (credentialChangeIsLocked()) return;
    updateCredentialJsonDraft(event.currentTarget.value);
  }

  function updateCredentialJsonDraft(nextValue: string): boolean {
    const currentImport = readCredentialImport();
    if (currentImport.status !== "editing") return false;
    if (!clientSigningDocumentFitsByteLimit(nextValue)) {
      publishCredentialImport(rejectCredentialImportDraft(
        currentImport,
        credentialDocumentTooLargeMessage()
      ));
      return false;
    }
    publishCredentialImport(editCredentialImportDraft(
      currentImport,
      nextValue
    ));
    return true;
  }

  function handleCredentialJsonPaste(
    event: ClipboardEvent<HTMLTextAreaElement>
  ) {
    if (
      credentialChangeIsLocked() ||
      readCredentialImport().status !== "editing"
    ) return;
    const jsonText = event.clipboardData.getData("text/plain");
    if (jsonText === "") return;
    event.preventDefault();
    if (updateCredentialJsonDraft(jsonText)) {
      void importCredentialText(jsonText);
    }
  }

  function importCredentialJsonDraft() {
    const currentImport = readCredentialImport();
    const draft = credentialImportDraftForSubmission(currentImport);
    if (credentialChangeIsLocked() || draft === undefined) return;
    void importCredentialText(draft);
  }

  async function forgetCredential() {
    if (
      credentialChangeIsLocked() ||
      readCredentialContext().credential === null
    ) return;
    // Keep the live credential until durable deletion succeeds; otherwise a
    // reload could restore authority that the UI claimed to have forgotten.
    if (!await credentialPersistence.forget()) return;
    invalidateSignedResults("credential-change");
    reviseCredentialContext((current) => ({
      credential: null,
      revision: current.revision + 1
    }));
    publishCredentialImport(openCredentialImport());
    resetFileInput();
    focusAfterImportRef.current = "paste";
  }

  function rememberCurrentCredential() {
    const current = readCredentialContext().credential;
    if (current === null || credentialChangeIsLocked()) return;
    void credentialPersistence.remember(current);
  }

  async function verifyAuthentication() {
    if (readAuthenticationVerification().status === "running") return;
    const currentCredential = readCredentialContext();
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(
        currentCredential.credential,
        currentApiClient.origin
      )
    ) {
      publishAuthenticationVerification({
        status: "invalid",
        message: "Enter a valid HTTPS signing credential before verifying authentication."
      });
      signedRequestLifetimes.cancel("authentication-verification");
      return;
    }

    const credential = currentCredential.credential;
    publishAuthenticationVerification({ status: "running" });
    const request = beginSignedRequest("authentication-verification");
    await executeSignedRead({
      request,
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
        publishAuthenticationVerification(
          authenticationVerificationStateFromResult(
            result,
            signed.renderSecrets
          )
        );
        return developerSnapshotFromResult(result, signed.renderSecrets);
      },
      fail: (phase) => {
        publishAuthenticationVerification({
          status: "invalid",
          message: phase === "preparation"
            ? "Authentication verification could not be signed."
            : "Authentication verification failed."
        });
      }
    });
  }

  async function runProjectDiscovery(target: ProjectReadTarget) {
    const currentCredential = readCredentialContext();
    const scope = readCurrentCredentialScope();
    if (
      !credentialCanSign(currentCredential.credential, apiClientRef.current.origin) ||
      scope === undefined
    ) {
      return;
    }
    const credential = currentCredential.credential;
    const currentDiscovery = readProjectDiscovery();
    const admitted = admitReadTarget(
      projectPageTarget(currentDiscovery),
      scope,
      target,
      currentDiscovery.status === "running",
      sameCredentialRequestScope
    );
    if (admitted === undefined) return;
    const cursor = admitted.kind === "continuation"
      ? admitted.cursor
      : undefined;
    const cursorHistory = admitted.kind === "continuation"
      ? admitted.consumedCursors
      : [];
    const previousProjects = projectItemsForScope(currentDiscovery, scope);
    const request = beginSignedRequest("project-list");
    publishProjectDiscovery(
      runningProjectDiscovery(scope, previousProjects, cursorHistory, cursor)
    );
    await executeSignedRead({
      request,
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
        const update = projectDiscoveryUpdateFromResult(
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, signed.renderSecrets),
          scope,
          previousProjects,
          cursorHistory,
          cursor
        );
        const nextDiscovery = update.state;
        publishProjectDiscovery(nextDiscovery);
        const currentProjectSelection = readProjectSelection();
        const soleProject = nextDiscovery.status === "success"
          ? soleItemWhenComplete(
              nextDiscovery.projects,
              nextDiscovery.nextCursor === null
            )
          : undefined;
        if (
          soleProject !== undefined &&
          currentProjectSelection === undefined
        ) {
          const target = projectSelectionTarget(
            nextDiscovery,
            soleProject.projectRef
          );
          if (target !== undefined) {
            applyProjectSelection(target);
          }
        }
        if (
          nextDiscovery.status === "success" &&
          nextDiscovery.nextCursor === null &&
          currentProjectSelection?.selection != null &&
          sameCredentialRequestScope(currentProjectSelection.scope, scope) &&
          !nextDiscovery.projects.some(
            (project) => project.projectRef === currentProjectSelection.selection
          )
        ) {
          applyProjectSelection({ scope, selection: null });
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase) => {
        publishProjectDiscovery(
          projectDiscoveryUpdateFromResult(
            {
              status: "invalid",
              message: phase === "preparation"
                ? "Project list could not be signed."
                : "Project list could not be loaded."
            },
            scope,
            previousProjects,
            cursorHistory,
            cursor
          ).state
        );
      }
    });
  }

  async function runAnalysisKindDiscovery(target: AnalysisKindReadTarget) {
    const { credential: currentCredential } = readCredentialContext();
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    if (
      !credentialCanSign(currentCredential, apiClientRef.current.origin)
    ) {
      return;
    }
    const currentDiscovery = readAnalysisKindDiscovery();
    const admitted = admitReadTarget(
      analysisKindPageTarget(currentDiscovery),
      scope,
      target,
      currentDiscovery.status === "running",
      sameProjectRequestScope
    );
    if (admitted === undefined) return;
    const cursor = admitted.kind === "continuation" ? admitted.cursor : undefined;
    const cursorHistory = admitted.kind === "continuation"
      ? admitted.consumedCursors
      : [];
    const previousKinds = analysisKindItemsForScope(currentDiscovery, scope);
    const mayAutoSelectSoleKind = currentDiscovery.status === "idle";
    const request = beginSignedRequest("analysis-kind-list");
    publishAnalysisKindDiscovery(
      runningAnalysisKindDiscovery(scope, previousKinds, cursorHistory, cursor)
    );
    await executeSignedRead({
      request,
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
        const update = analysisKindDiscoveryUpdateFromResult(
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, signed.renderSecrets),
          scope,
          previousKinds,
          cursorHistory,
          cursor
        );
        const nextDiscovery = update.state;
        publishAnalysisKindDiscovery(nextDiscovery);
        const soleAnalysisKind = nextDiscovery.status === "success"
          ? soleItemWhenComplete(
              nextDiscovery.analysisKinds,
              nextDiscovery.nextCursor === null
            )
          : undefined;
        if (
          soleAnalysisKind !== undefined &&
          mayAutoSelectSoleKind &&
          readSelectedAnalysisKindRef() === null
        ) {
          applyAnalysisKindRef(soleAnalysisKind.analysisKindRef);
        }
        const selectedAnalysisKindRef = readSelectedAnalysisKindRef();
        if (
          nextDiscovery.status === "success" &&
          nextDiscovery.nextCursor === null &&
          selectedAnalysisKindRef !== null &&
          !nextDiscovery.analysisKinds.some(
            (kind) => kind.analysisKindRef === selectedAnalysisKindRef
          )
        ) {
          applyAnalysisKindRef(null);
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase) => {
        publishAnalysisKindDiscovery(
          analysisKindDiscoveryUpdateFromResult(
            {
              status: "invalid",
              message: phase === "preparation"
                ? "Analysis kinds could not be signed."
                : "Analysis kinds could not be loaded."
            },
            scope,
            previousKinds,
            cursorHistory,
            cursor
          ).state
        );
      }
    });
  }

  async function runAnalysisProviderDiscovery(
    target: AnalysisProviderReadTarget
  ) {
    const { credential: currentCredential } = readCredentialContext();
    const scope = readCurrentAnalysisProviderScope();
    if (
      scope === undefined ||
      !credentialCanSign(currentCredential, apiClientRef.current.origin)
    ) return;
    const started = startAnalysisProviderDiscovery(
      readAnalysisProviderDiscovery(),
      scope,
      target
    );
    if (started === undefined) return;
    const cursor = started.state.loadingCursor;
    const request = beginSignedRequest("analysis-provider-list");
    publishAnalysisProviderDiscovery(started.state);
    await executeSignedRead({
      request,
      ownsRequest: () => readAnalysisProviderDiscovery() === started.state,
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
        const update = currentScope === undefined
          ? undefined
          : completeAnalysisProviderDiscovery(
              readAnalysisProviderDiscovery(),
              currentScope,
              started.attempt,
              result.status === "success"
                ? result
                : discoveryFailureFromResult(result, signed.renderSecrets)
            );
        if (update !== undefined) publishAnalysisProviderDiscovery(update.state);
        return developerSnapshotFromReadUpdate(
          result,
          update?.rejection ?? null,
          signed.renderSecrets
        );
      },
      fail: (phase) => {
        const currentScope = readCurrentAnalysisProviderScope();
        if (currentScope === undefined) return;
        const update = completeAnalysisProviderDiscovery(
          readAnalysisProviderDiscovery(),
          currentScope,
          started.attempt,
          {
            status: "invalid",
            message: phase === "preparation"
              ? "Analysis providers could not be signed."
              : "Analysis providers could not be loaded."
          }
        );
        if (update !== undefined) publishAnalysisProviderDiscovery(update.state);
      }
    });
  }

  async function runJobListFromCurrentCredential(target: JobListReadTarget) {
    const { credential: currentCredential } = readCredentialContext();
    const admission = jobListRefreshAdmission(
      readJobList(),
      readJobDescriptionUpdate(),
      readCurrentProjectScope()
    );
    if (admission.status === "blocked") return;
    const { scope } = admission;
    if (
      !credentialCanSign(currentCredential, apiClientRef.current.origin)
    ) {
      return;
    }
    const currentJobList = readJobList();
    const admitted = admitReadTarget(
      jobListPageTarget(currentJobList),
      scope,
      target,
      currentJobList.status === "running",
      sameProjectRequestScope
    );
    if (admitted === undefined) return;
    const cursor = admitted.kind === "continuation" ? admitted.cursor : undefined;
    const cursorHistory = admitted.kind === "continuation"
      ? admitted.consumedCursors
      : [];
    const request = beginSignedRequest("job-list");

    const previousResponse = jobListResponseForScope(currentJobList, scope);
    if (cursor === undefined) {
      reviseSelectedJobState((current) =>
        retainSelectedJobObservation(current, scope)
      );
    }
    publishJobList(runningJobList(
      scope,
      previousResponse,
      cursorHistory,
      cursor
    ));
    await executeSignedRead({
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
      accept: (result, signed) => {
        let update = jobListUpdateFromResult(
          result.status === "success"
            ? result
            : discoveryFailureFromResult(result, signed.renderSecrets),
          scope,
          previousResponse,
          cursorHistory,
          cursor
        );
        let nextJobList = update.state;
        if (nextJobList.status === "success") {
          const freshJobs = result.status === "success"
            ? result.response.jobs
            : [];
          const reconciliation = reconcileSelectedJob(
            readSelectedJobState(),
            scope,
            freshJobs,
            cursor === undefined
          );
          convergeSelectedJobObservation(reconciliation.state);
          if (reconciliation.conflict) {
            update = jobListUpdateFromResult({
              status: "aggregation-conflict",
              httpStatus: result.status === "success" ? result.httpStatus : 200,
              title: SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE
            }, scope, previousResponse, cursorHistory, cursor);
            nextJobList = update.state;
          }
        }
        publishJobList(nextJobList);
        if (nextJobList.status === "success") {
          const freshJobs =
            result.status === "success" ? result.response.jobs : [];
          const descriptionUpdate = readJobDescriptionUpdate();
          if (
            descriptionUpdate.status === "unconfirmed" ||
            descriptionUpdate.status === "saved"
          ) {
            const freshJob = freshJobs.find(
              (job) => job.jobRef === descriptionUpdate.jobRef
            );
            if (freshJob !== undefined) {
              const observedUpdate = observeJobDescriptionUpdate(
                descriptionUpdate,
                {
                  apiOrigin: scope.apiOrigin,
                  actorRef: scope.principalRef,
                  projectRef: scope.projectRef,
                  jobRef: freshJob.jobRef
                },
                freshJob.description
              );
              reviseJobDescriptionUpdate((current) =>
                reconcileJobDescriptionUpdateObservation(
                  current,
                  descriptionUpdate,
                  observedUpdate
                )
              );
            }
          }
          reviseJobCancellation((current) => {
            const next = current.status === "confirming" &&
                  (freshJobs.some(
                    (job) =>
                      job.jobRef === current.intent.jobRef &&
                      job.state !== "submitted"
                  ) ||
                    (cursor === undefined &&
                      result.status === "success" &&
                      result.response.nextCursor === null &&
                      !freshJobs.some(
                        (job) => job.jobRef === current.intent.jobRef
                      )))
                ? dismissJobCancellationConfirmation(current)
                : current;
            return transitionJobCancellationRuntime(current, next);
          });
          const currentSelectedJobRef = readCurrentJobScope()?.jobRef ?? null;
          const soleJob = soleItemWhenComplete(
            nextJobList.response.jobs,
            nextJobList.response.nextCursor === null
          );
          if (
            currentSelectedJobRef === null &&
            soleJob !== undefined
          ) {
            selectJobAndLoadDetails(selectJobSnapshot(scope, soleJob));
          }
        }
        return developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          signed.renderSecrets
        );
      },
      fail: (phase, error) => {
        const message = phase === "preparation"
          ? safeSignedActionError(error, "Job list could not be signed.")
          : "Job list could not be loaded.";
        publishJobList(
          jobListUpdateFromResult(
            { status: "invalid", message },
            scope,
            previousResponse,
            cursorHistory,
            cursor
          ).state
        );
      }
    });
  }

  async function updateSelectedJobDescription(rawDescription: string) {
    const currentCredential = readCredentialContext();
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
      transitionJobDescriptionUpdate({
        ...retryAnchor,
        message:
          "The earlier description is still unconfirmed. Retry that exact value or refresh Jobs before sending a different edit."
      });
      return;
    }

    let description: JobDescription;
    try {
      description = requireJobDescription("Job description", rawDescription);
    } catch (error) {
      transitionJobDescriptionUpdate({
        status: "invalid",
        jobRef: scope.jobRef,
        attemptedDescription: rawDescription,
        message: error instanceof Error
          ? error.message
          : "Job description is invalid."
      });
      return;
    }
    if (description === selectedJob.description && previousUpdate.status !== "unconfirmed") {
      transitionJobDescriptionUpdate({ status: "idle" });
      return;
    }

    const request = beginSignedRequest("job-description-update");
    const attempt = {
      apiOrigin: scope.apiOrigin,
      actorRef: credential.principalRef,
      projectRef: scope.projectRef,
      jobRef: scope.jobRef,
      description
    };
    const preparing = prepareJobDescriptionUpdate(attempt, retryAnchor);
    transitionJobDescriptionUpdate(preparing);
    let handoff: Readonly<{
      workflow: JobDescriptionRunning;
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
      if (!signedRequestLifetimes.isCurrent(request.lease)) return;
      const handoffCredential = readCredentialContext();
      const handoffScope = readCurrentJobScope();
      if (
        readJobDescriptionUpdate() !== preparing ||
        handoffCredential.credential !== currentCredential.credential ||
        handoffCredential.revision !== currentCredential.revision ||
        handoffScope === undefined ||
        !sameJobRequestScope(handoffScope, scope) ||
        !credentialCanSign(handoffCredential.credential, scope.apiOrigin)
      ) {
        reviseJobDescriptionUpdate((current) =>
          endJobDescriptionUpdateBeforeHandoff(
            current,
            preparing,
            failJobDescriptionUpdateBeforeHandoff(
              preparing,
              retryAnchor === null
                ? "The selected Job or signing credential changed before the description update was sent. No request was sent."
                : "The selected Job or signing credential changed before the retry was sent. No request was sent."
            )
          )
        );
        return;
      }
      const running = handOffJobDescriptionUpdate(preparing);
      const requestSnapshot = developerRequestSnapshot({
        owner: request.lease.owner,
        method: signed.signedRequest.method,
        url: signed.signedRequest.url,
        headers: signed.signedRequest.headers,
        secrets: signed.renderSecrets
      });
      const handedOff = reviseJobDescriptionUpdate((current) =>
        recordJobDescriptionUpdateHandoff(
          current,
          preparing,
          running
        )
      );
      if (handedOff !== running) return;
      handoff = { workflow: running, snapshot: requestSnapshot };
      publishRequestHandoff(requestSnapshot, request);
      armUnloadRecovery();
      const result: JobDescriptionUpdateResult =
        await ports.runJobDescriptionUpdate({
          signedRequest: signed.signedRequest,
          expectedApiOrigin: scope.apiOrigin,
          expectedJob: selectedJob,
          signal: request.lease.signal
        });
      if (!signedRequestLifetimes.isCurrent(request.lease)) return;
      const settledSnapshot = freezeDeveloperSnapshot({
        ...requestSnapshot,
        ...developerSnapshotFromJobDescriptionUpdateResult(
          result,
          signed.renderSecrets
        )
      });
      const outcome = result.status === "success"
        ? recordJobDescriptionUpdateSuccess(
            running,
            result.response.job.description
          )
        : result.status === "rejected"
          ? recordJobDescriptionUpdateRejection(
              running,
              result.httpStatus,
              redactText(problemSummary(result.problem), signed.renderSecrets)
            )
          : recordUnconfirmedJobDescriptionUpdate(running, result.message);
      const settled = reviseJobDescriptionUpdate((current) =>
        recordJobDescriptionUpdateSettled(
          current,
          running,
          outcome
        )
      );
      if (settled !== outcome) return;
      publishSignedRequestSnapshot(settledSnapshot, request);
      if (result.status === "success") {
        convergeSelectedJobObservation(
          replaceSelectedJobSnapshot(
            readSelectedJobState(),
            result.response.job
          )
        );
        reviseJobList((current) =>
          mergeRetainedJobSnapshot(current, result.response.job) ?? {
            status: "idle"
          }
        );
      }
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(request.lease)) return;
      const currentHandoff = handoff;
      if (currentHandoff === null) {
        const message = safeSignedActionError(
          error,
          "Description update could not be prepared. No request was sent."
        );
        reviseJobDescriptionUpdate((current) =>
          endJobDescriptionUpdateBeforeHandoff(
            current,
            preparing,
            failJobDescriptionUpdateBeforeHandoff(preparing, message)
          )
        );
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
        const outcome = recordUnconfirmedJobDescriptionUpdate(
          currentHandoff.workflow,
          message
        );
        const settled = reviseJobDescriptionUpdate((current) =>
          recordJobDescriptionUpdateSettled(
            current,
            currentHandoff.workflow,
            outcome
          )
        );
        if (settled === outcome) {
          publishSignedRequestSnapshot(failedSnapshot, request);
        }
      }
    } finally {
      releaseSignedRequest(request);
    }
  }

  function stopTrackingDescriptionUpdate(
    candidate: JobDescriptionUnconfirmed
  ) {
    reviseJobDescriptionUpdate((current) =>
      current === candidate
        ? transitionJobDescriptionUpdateRuntime(
            current,
            stopTrackingJobDescriptionUpdate(candidate)
          )
        : current
    );
  }

  function cancelDescriptionUpdatePreparation(
    candidate: JobDescriptionPreparing
  ) {
    if (readJobDescriptionUpdate() !== candidate) return;
    signedRequestLifetimes.cancel("job-description-update");
    reviseJobDescriptionUpdate((current) =>
      current === candidate
        ? transitionJobDescriptionUpdateRuntime(
            current,
            cancelJobDescriptionUpdatePreparation(candidate)
          )
        : current
    );
  }

  function resumeTrackingDescriptionUpdate(
    candidate: JobDescriptionNotTracked
  ) {
    const target = readJobDescriptionUpdateTarget();
    reviseJobDescriptionUpdate((current) =>
      current === candidate
        ? transitionJobDescriptionUpdateRuntime(
            current,
            resumeTrackingJobDescriptionUpdate(candidate, target)
          )
        : current
    );
  }

  function discardDescriptionUpdateRecovery(
    candidate: JobDescriptionNotTracked
  ) {
    reviseJobDescriptionUpdate((current) =>
      discardJobDescriptionUpdateRecoveryRuntime(current, candidate)
    );
  }

  function applyJobSelection(next: SelectedJobState): boolean {
    if (
      jobDescriptionUpdateLocksContext(readJobDescriptionUpdate()) ||
      jobProviderSelectionMutationLocksContext(readJobProviderSelection())
    ) {
      return false;
    }
    const current = readSelectedJobState();
    if (current === undefined && next === undefined) return false;
    if (
      current !== undefined &&
      next !== undefined &&
      sameJobSelectionTarget(current.target, next.target)
    ) {
      convergeSelectedJobObservation(reselectJobSnapshot(current, next));
      return false;
    }
    signedRequestLifetimes.cancelMany([
      "job-read",
      "job-provider-selection-read",
      "job-provider-selection-update",
      "job-description-update",
      "execution-attempt-list",
      "result-list",
      "result-read"
    ]);
    publishSelectedJobState(next);
    publishSelectedJobRead({ status: "idle" });
    resetJobProviderSelectionContext("job-change");
    clearResolvedJobDescriptionUpdate();
    publishJobCancellation(clearJobCancellationFeedbackOutsideScope(
      readJobCancellation(),
      readCurrentJobScope()
    ));
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    publishExecutionAttempts({ status: "idle" });
    return true;
  }

  function publishSelectedJobObservation(next: SelectedJobState) {
    publishSelectedJobRead({ status: "idle" });
    publishSelectedJobState(next);
    if (next?.observation === "conflicted") {
      signedRequestLifetimes.cancelMany([
        "execution-attempt-list",
        "result-list",
        "result-read"
      ]);
      publishExecutionAttempts({ status: "idle" });
      publishAnalysisResults({ status: "idle" });
      publishAnalysisResultRead({ status: "idle" });
    }
  }

  /** Supersede stale detail work and refill detail absent from a newer snapshot. */
  function convergeSelectedJobObservation(next: SelectedJobState) {
    const current = readSelectedJobState();
    if (next === current) return;
    signedRequestLifetimes.cancel("job-read");
    publishSelectedJobObservation(next);
    if (
      next !== undefined &&
      next.observation !== "conflicted" &&
      next.specification === undefined
    ) {
      void readSelectedJobDetails(next);
    }
  }

  function selectJobAndLoadDetails(next: SelectedJobState) {
    if (!applyJobSelection(next) || next === undefined) return;
    if (next.specification === undefined) {
      void readSelectedJobDetails(next);
    }
    const scope = readCurrentJobScope();
    if (scope !== undefined) {
      void runAnalysisResultListForSelectedJob(refreshTarget(scope));
    }
  }

  function selectRetainedJob(target: JobSelectionTarget) {
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    const currentList = readJobList();
    const admitted = admitJobSelection(currentList, scope, target);
    const snapshot = admitted !== undefined && "response" in currentList &&
        currentList.response != null
      ? currentList.response.jobs.find(
          (job) => job.jobRef === admitted.selection
        )
      : undefined;
    if (snapshot !== undefined) {
      selectJobAndLoadDetails(selectJobSnapshot(
        scope,
        snapshot,
        retainedJobObservation(currentList, scope)
      ));
    }
  }

  async function readSelectedJobDetails(candidate: SelectedJob) {
    const current = readSelectedJobState();
    const currentCredential = readCredentialContext().credential;
    const currentScope = readCurrentProjectScope();
    const currentRead = readSelectedJobRead();
    if (
      current === undefined ||
      current.specification !== undefined ||
      current.observation === "conflicted" ||
      !sameJobSelectionTarget(current.target, candidate.target) ||
      currentRead.status === "running" ||
      currentCredential === null ||
      currentScope === undefined ||
      !credentialCanSign(currentCredential, candidate.target.scope.apiOrigin) ||
      !sameProjectRequestScope(candidate.target.scope, currentScope)
    ) return;

    const request = beginSignedRequest("job-read");
    publishSelectedJobRead({ status: "running", target: candidate.target });
    // A read that finishes after selection changes cannot fill the new Job's detail slot.
    const ownsRequest = () => {
      const selected = readSelectedJobState();
      return selected !== undefined &&
        selected.specification === undefined &&
        selected.snapshot === candidate.snapshot &&
        sameJobSelectionTarget(selected.target, candidate.target);
    };
    await executeSignedRead({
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
          publishSelectedJobRead({
            status: "error",
            target: candidate.target,
            message: redactedReadFailureMessage(result, signed.renderSecrets)
          });
          return developerSnapshotFromResult(result, signed.renderSecrets);
        }
        const admitted = selectJobRead(candidate.target, result.response);
        if (admitted === undefined) {
          const message = "The API returned details for a different Job.";
          publishSelectedJobRead({
            status: "error",
            target: candidate.target,
            message
          });
          return developerSnapshotFromReadUpdate(result, {
            cause: "malformed-response",
            responseStatus: result.httpStatus,
            message
          }, signed.renderSecrets);
        }
        const selected = readSelectedJobState();
        if (selected === undefined) {
          throw new Error(
            "Selected Job state was missing during admitted Job-read settlement."
          );
        }
        const reconciled = reselectJobSnapshot(selected, admitted);
        publishSelectedJobObservation(reconciled);
        return reconciled?.observation === "conflicted"
          ? developerSnapshotFromReadUpdate(result, {
              cause: "aggregation-conflict",
              responseStatus: result.httpStatus,
              message: SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE
            }, signed.renderSecrets)
          : developerSnapshotFromResult(result, signed.renderSecrets);
      },
      fail: (phase, error) => {
        publishSelectedJobRead({
          status: "error",
          target: candidate.target,
          message: phase === "preparation"
            ? safeSignedActionError(error, "Job details could not be signed.")
            : "Job details could not be loaded."
        });
      }
    });
  }

  async function readSelectedJobProviderSelection() {
    const currentCredential = readCredentialContext().credential;
    const scope = readCurrentJobScope();
    if (
      scope === undefined ||
      !credentialCanSign(currentCredential, apiClientRef.current.origin)
    ) return;
    const retainedRecovery = readJobProviderSelectionRecovery();
    const readSource = retainedRecovery !== null &&
        sameJobProviderSelectionResource(retainedRecovery.scope, scope)
      ? retainedRecovery
      : readJobProviderSelection();
    const reading = beginJobProviderSelectionRead(readSource, scope);
    if (reading === undefined) return;
    const request = beginSignedRequest("job-provider-selection-read");
    publishJobProviderSelection(reading);
    if (readSource === retainedRecovery) {
      publishJobProviderSelectionRecovery(null);
    }
    await executeSignedRead({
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
        const next = recordJobProviderSelectionRead(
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
        publishJobProviderSelection(next);
        return developerSnapshotFromResult(result, signed.renderSecrets);
      },
      fail: (phase, error) => {
        const next = recordJobProviderSelectionRead(reading, {
          message: phase === "preparation"
            ? safeSignedActionError(
                error,
                "Provider selection could not be signed."
              )
            : "Provider selection could not be loaded."
        });
        publishJobProviderSelection(next);
      }
    });
  }

  function beginSelectedJobProviderSelectionEdit() {
    if (readJobProviderSelectionRecovery() !== null) return;
    const current = readJobProviderSelection();
    if (
      current.status === "ready" ||
      current.status === "committed" ||
      current.status === "rejected" ||
      current.status === "observed"
    ) {
      publishJobProviderSelection(beginJobProviderSelectionDraft(current));
    }
  }

  function setSelectedJobProviderSelectionDraft(
    providerRefs: readonly ProviderRef[]
  ) {
    const current = readJobProviderSelection();
    if (current.status !== "draft") return;
    publishJobProviderSelection(
      replaceJobProviderSelectionDraft(current, providerRefs)
    );
  }

  function previewSelectedJobProviderSelection() {
    const current = readJobProviderSelection();
    if (current.status !== "draft") return;
    const preview = previewJobProviderSelectionDraft(current);
    if (preview !== undefined) publishJobProviderSelection(preview);
  }

  function cancelSelectedJobProviderSelectionEdit() {
    const current = readJobProviderSelection();
    if (current.status === "draft") {
      publishJobProviderSelection(cancelJobProviderSelectionDraft(current));
    } else if (
      current.status === "preview-replace" ||
      current.status === "preview-clear"
    ) {
      publishJobProviderSelection(cancelJobProviderSelectionPreview(current));
    } else if (current.status === "preparation-failed") {
      publishJobProviderSelection(returnToJobProviderSelectionPreview(current));
    }
  }

  function confirmSelectedJobProviderSelection() {
    const current = readJobProviderSelection();
    const preparing = current.status === "preview-replace"
      ? confirmJobProviderSelectionReplacement(current)
      : current.status === "preview-clear"
        ? confirmJobProviderSelectionClear(current)
        : undefined;
    if (preparing === undefined) return;
    publishJobProviderSelection(preparing);
    void runSelectedJobProviderSelectionUpdate(preparing);
  }

  /**
   * Hands off exactly the previewed provider set once. A lost outcome after
   * handoff remains unconfirmed and requires explicit GET; this path never retries.
   */
  async function runSelectedJobProviderSelectionUpdate(
    preparing: Extract<JobProviderSelectionWorkflow, { status: "preparing" }>
  ) {
    const credentialContext = readCredentialContext();
    const credential = credentialContext.credential;
    if (!credentialCanSign(credential, preparing.scope.apiOrigin)) {
      publishJobProviderSelection(recordJobProviderSelectionPreparationFailure(
        readJobProviderSelection(),
        preparing,
        "Provider selection could not be signed. No request was sent."
      ));
      return;
    }
    const request = beginSignedRequest("job-provider-selection-update");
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
      if (!signedRequestLifetimes.isCurrent(request.lease)) return;
      const currentCredential = readCredentialContext();
      const currentScope = readCurrentJobScope();
      if (
        currentCredential.credential !== credential ||
        currentCredential.revision !== credentialContext.revision ||
        currentScope === undefined ||
        !sameJobRequestScope(currentScope, preparing.scope)
      ) {
        publishJobProviderSelection(
          recordJobProviderSelectionPreparationFailure(
            readJobProviderSelection(),
            preparing,
            "The selected Job or signing credential changed before the provider selection update was sent. No request was sent."
          )
        );
        return;
      }
      running = markJobProviderSelectionUpdateRunning(
        readJobProviderSelection(),
        preparing
      );
      if (running === undefined) return;
      publishJobProviderSelection(running);
      requestSnapshot = developerRequestSnapshot({
        owner: request.lease.owner,
        method: signed.signedRequest.method,
        url: signed.signedRequest.url,
        headers: signed.signedRequest.headers,
        secrets: signed.renderSecrets
      });
      publishRequestHandoff(requestSnapshot, request);
      armUnloadRecovery();
      const result = await ports.runJobProviderSelectionUpdate({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: preparing.scope.apiOrigin,
        signal: request.lease.signal
      });
      if (!signedRequestLifetimes.isCurrent(request.lease)) return;
      const current = readJobProviderSelection();
      const next = recordJobProviderSelectionUpdateResult(
        current,
        running,
        result
      );
      if (next === current) return;
      publishJobProviderSelection(next);
      publishSignedRequestSnapshot({
        ...requestSnapshot,
        ...developerSnapshotFromJobProviderSelectionUpdateResult(
          result,
          signed.renderSecrets
        )
      }, request);
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(request.lease)) return;
      if (running === undefined) {
        publishJobProviderSelection(recordJobProviderSelectionPreparationFailure(
          readJobProviderSelection(),
          preparing,
          safeSignedActionError(
            error,
            "Provider selection could not be prepared. No request was sent."
          )
        ));
      } else {
        const current = readJobProviderSelection();
        const next = recordJobProviderSelectionPortFailure(
          current,
          running,
          "The API may have received the provider selection update, but no outcome was received. The provider selection may already have changed. Load the current provider selection before making another change."
        );
        if (next !== current) publishJobProviderSelection(next);
        if (requestSnapshot !== undefined) {
          publishSignedRequestSnapshot({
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
      releaseSignedRequest(request);
    }
  }

  function beginJobCancellation(target: JobCancellationTarget) {
    const authority = readJobCancellationAuthority();
    const next = beginAdmittedJobCancellation(authority, target);
    if (next === undefined) return;
    publishJobCancellation(next);
  }

  function keepSelectedJob(candidate: JobCancellationState) {
    if (readJobCancellation() !== candidate) return;
    publishJobCancellation(
      dismissJobCancellationConfirmation(candidate)
    );
  }

  function confirmJobCancellation(candidate: JobCancellationState) {
    const authority = readJobCancellationAuthority();
    if (authority.cancellation !== candidate) return;
    const preparing = prepareCurrentJobCancellation(authority);
    if (preparing === undefined) return;
    publishJobCancellation(preparing);
    void cancelJob(preparing);
  }

  function retryJobCancellation(candidate: JobCancellationState) {
    const authority = readJobCancellationAuthority();
    if (authority.cancellation !== candidate) return;
    const preparing = prepareCurrentJobCancellationRetry(authority);
    if (preparing === undefined) return;
    publishJobCancellation(preparing);
    void cancelJob(preparing);
  }

  async function cancelJob(
    preparing: JobCancellationPreparing
  ) {
    const currentCredential = readCredentialContext();
    const credentialForRequest = currentCredential.credential;
    const currentApiClient = apiClientRef.current;
    const credentialReady = credentialCanSign(
      credentialForRequest,
      currentApiClient.origin
    );
    const failPreparation = (initialMessage: string, retryMessage: string) => {
      publishJobCancellation(recordJobCancellationPreparationFailure(
        preparing,
        initialMessage,
        retryMessage
      ));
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

    const request = beginSignedRequest("job-cancellation");
    const { lease: workflow } = request;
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
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const handoffCredential = readCredentialContext();
      const handoffProjectScope = readCurrentProjectScope();
      if (
        admitPreparedJobCancellation(
          readJobCancellationAuthority(),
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
      const running = markJobCancellationRunning(preparing);
      if (!recordCancellationHandoff(
        preparing,
        running,
        requestSnapshot,
        request
      )) return;
      handoff = { workflow: running, snapshot: requestSnapshot };
      armUnloadRecovery();
      const result = await ports.runJobCancellation({
        signedRequest: signed.signedRequest,
        expectedApiOrigin: running.apiOrigin,
        expectedActorRef: preparing.actorRef,
        signal: workflow.signal
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const next = recordJobCancellationResult(running, result);
      if (!recordCancellationSettled(
        running,
        next,
        {
          ...requestSnapshot,
          ...developerSnapshotFromJobCancellationResult(
            result,
            signed.renderSecrets
          )
        },
        request
      )) return;
      if (next.status === "committed") {
        const cancellationScope = jobCancellationProjectScope(preparing);
        const currentList = readJobList();
        const currentListScope = jobListRequestScope(currentList);
        if (
          currentListScope !== undefined &&
          sameProjectRequestScope(currentListScope, cancellationScope)
        ) {
          signedRequestLifetimes.cancel("job-list");
          publishJobList(markRetainedJobCancelled(
            currentList,
            preparing.jobRef
          ));
        }
        convergeSelectedJobObservation(
          markSelectedJobCancelled(
            readSelectedJobState(),
            preparing.jobRef
          )
        );
      }
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      if (handoff !== null) {
        const failed = recordJobCancellationPortFailure(handoff.workflow);
        const outcome = {
          kind: "client" as const,
          cause: "port-failure" as const,
          message:
            "The API may have received the cancellation, but no outcome was received. The Job may already be cancelled."
        };
        recordCancellationSettled(
          handoff.workflow,
          failed,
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
      releaseSignedRequest(request);
    }
  }

  function cancelJobCancellationPreparation(candidate: JobCancellationState) {
    if (
      candidate.status !== "preparing" ||
      readJobCancellation() !== candidate
    ) return;
    signedRequestLifetimes.cancel("job-cancellation");
    const cancelled = cancelJobCancellationPreparationState(candidate);
    publishJobCancellation(cancelled);
  }

  function stopWaitingForJobCancellation(candidate: JobCancellationState) {
    const runtime = readJobCancellation();
    if (candidate.status !== "running" || runtime !== candidate) return;
    signedRequestLifetimes.cancel("job-cancellation");
    const stopped = stopWaitingForJobCancellationState(candidate);
    const next = reviseJobCancellation((current) =>
      stopWaitingForJobCancellationRuntime(current, candidate, stopped)
    );
    if (next !== stopped) return;
  }

  function stopTrackingJobCancellation(candidate: JobCancellationState) {
    if (
      candidate.status !== "unconfirmed" ||
      readJobCancellation() !== candidate
    ) return;
    publishJobCancellation(stopTrackingJobCancellationState(candidate));
  }

  function acceptCancelledJobWithoutReceipt(candidate: JobCancellationState) {
    if (readJobCancellation() !== candidate) return;
    const observation = currentJobCancellationObservation(
      readJobList(),
      readCurrentProjectScope(),
      candidate
    );
    if (observation === undefined) return;
    const accepted = acceptCancelledJobWithoutReceiptState(
      candidate,
      observation
    );
    publishJobCancellation(accepted);
  }

  function resumeTrackingJobCancellation(candidate: JobCancellationState) {
    if (readCredentialImportOpen()) return;
    if (readJobCancellation() !== candidate) return;
    const currentCredential = readCredentialContext();
    publishJobCancellation(resumeTrackingJobCancellationState(
      candidate,
      apiClientRef.current.origin,
      currentCredential.credential?.principalRef ?? null
    ));
  }

  async function runExecutionAttemptListForSelectedJob(
    target: ExecutionAttemptListReadTarget
  ) {
    const currentCredential = readCredentialContext();
    const scope = readCurrentJobScope();
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(currentCredential.credential, currentApiClient.origin) ||
      scope === undefined
    ) return;
    const credential = currentCredential.credential;
    const currentAttempts = readExecutionAttempts();
    const admitted = admitReadTarget(
      executionAttemptPageTarget(currentAttempts),
      scope,
      target,
      currentAttempts.status === "running",
      sameJobRequestScope
    );
    if (admitted === undefined) return;
    const cursor = admitted.kind === "continuation"
      ? admitted.cursor
      : undefined;
    const cursorHistory = admitted.kind === "continuation"
      ? admitted.consumedCursors
      : [];
    const previousAttempts = executionAttemptsForScope(currentAttempts, scope);
    const running = runningExecutionAttemptList(
      scope,
      previousAttempts,
      cursorHistory,
      cursor
    );
    const request = beginSignedRequest("execution-attempt-list");
    publishExecutionAttempts(running);
    await executeSignedRead({
      request,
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
        const update = executionAttemptListUpdateFromResult(
          result.status === "success"
            ? result
            : {
                status: "error",
                cause: result.status === "malformed-success" ||
                    result.status === "response-too-large"
                  ? "malformed-response"
                  : "request-failure",
                message: redactedReadFailureMessage(result, signed.renderSecrets)
              },
          scope,
          previousAttempts,
          cursorHistory,
          cursor
        );
        const outcome = developerSnapshotFromReadUpdate(
          result,
          update.rejection,
          signed.renderSecrets
        );
        publishExecutionAttempts(update.state);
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
        publishExecutionAttempts(
          executionAttemptListUpdateFromResult(
            {
              status: "error",
              cause: responseProcessingFailed
                ? "response-processing-failure"
                : "request-failure",
              message
            },
            scope,
            previousAttempts,
            cursorHistory,
            cursor
          ).state
        );
      }
    });
  }

  async function runAnalysisResultListForSelectedJob(
    target: AnalysisResultListReadTarget
  ) {
    const currentCredential = readCredentialContext();
    const scope = readCurrentJobScope();
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(currentCredential.credential, currentApiClient.origin) ||
      scope === undefined
    ) return;
    const credential = currentCredential.credential;
    const currentResults = readAnalysisResults();
    const admitted = admitReadTarget(
      analysisResultPageTarget(currentResults),
      scope,
      target,
      currentResults.status === "running",
      sameJobRequestScope
    );
    if (admitted === undefined) return;
    const cursor = admitted.kind === "continuation"
      ? admitted.cursor
      : undefined;
    const cursorHistory = admitted.kind === "continuation"
      ? admitted.consumedCursors
      : [];
    const request = beginSignedRequest("result-list");
    if (cursor === undefined) {
      signedRequestLifetimes.cancel("result-read");
      publishAnalysisResultRead({ status: "idle" });
    }
    const previousResults = analysisResultItemsForScope(
      currentResults,
      scope
    );
    publishAnalysisResults(
      runningAnalysisResultList(scope, previousResults, cursorHistory, cursor)
    );
    await executeSignedRead({
      request,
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
        const update = analysisResultListUpdateFromResult(
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, signed.renderSecrets)
              },
          scope,
          previousResults,
          cursorHistory,
          cursor
        );
        if (update.rejection?.cause === "aggregation-conflict") {
          signedRequestLifetimes.cancel("result-read");
          publishAnalysisResultRead({ status: "idle" });
        }
        publishAnalysisResults(update.state);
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
        publishAnalysisResults(
          analysisResultListUpdateFromResult(
            { status: "error", message },
            scope,
            previousResults,
            cursorHistory,
            cursor
          ).state
        );
      }
    });
  }

  async function openAnalysisResult(candidate: AnalysisResultReadTarget) {
    const scope = readCurrentJobScope();
    if (scope === undefined) return;
    const admitted = admitAnalysisResultRead(
      readAnalysisResults(),
      scope,
      readAnalysisResultRead(),
      candidate
    );
    if (admitted === undefined) return;
    const currentCredential = readCredentialContext();
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(currentCredential.credential, currentApiClient.origin)
    ) return;
    const credential = currentCredential.credential;
    const request = beginSignedRequest("result-read");
    const { item } = admitted;
    const jobRef = admitted.scope.jobRef;
    publishAnalysisResultRead(runningAnalysisResultRead(admitted.scope, item));
    const expected = {
      jobRef,
      analysisResultRef: item.analysisResultRef,
      executionAttemptRef: item.executionAttemptRef,
      resultSchemaId: item.resultSchemaId,
      resultFingerprint: item.resultFingerprint,
      resultByteLength: item.resultByteLength,
      createdAt: item.createdAt
    };
    await executeSignedRead({
      request,
      prepare: () => {
        const url = buildJobAnalysisResultReadUrl(currentApiClient, {
          jobRef,
          analysisResultRef: item.analysisResultRef
        });
        return buildSignedBodylessContext<"GET">({
          credential,
          url,
          expectedApiOrigin: admitted.scope.apiOrigin,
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
          expectedApiOrigin: admitted.scope.apiOrigin,
          signal
        },
        expected
      ),
      accept: (result, signed) => {
        const update = analysisResultReadStateFromResult(
          result.status === "success"
            ? result
            : {
                status: "error",
                message: redactedReadFailureMessage(result, signed.renderSecrets)
              },
          admitted.scope,
          item
        );
        publishAnalysisResultRead(update.state);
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
        publishAnalysisResultRead(
          analysisResultReadStateFromResult(
            { status: "error", message },
            admitted.scope,
            item
          ).state
        );
      }
    });
  }

  function submitJobCreate(candidate: JobCreateWorkflow) {
    const currentCredential = readCredentialContext();
    const currentApiClient = apiClientRef.current;
    const admission = jobCreateStartAdmission({
      workflow: candidate,
      currentWorkflow: readJobCreate(),
      credential: currentCredential.credential,
      credentialImportOpen: readCredentialImportOpen(),
      apiOrigin: currentApiClient.origin,
      projectLoading: projectDiscoveryRefreshRunning(readProjectDiscovery()),
      scope: readCurrentProjectScope(),
      analysisKinds: readAnalysisKindDiscovery()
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
      replaceJobCreate((current) =>
        recordJobCreatePreparationFailure(
          current,
          safeJobCreateActionError(error)
        )
      );
      return;
    }
    const signing = beginJobCreateSigning(admission.workflow, prepared);
    if (!startJobCreateSigning(signing)) return;
    void executeJobCreateSigning(signing);
  }

  function retrySameJobSubmission(candidate: JobCreateRetryDecision) {
    const current = currentJobCreateRetryDecision();
    if (
      candidate.status !== "ready" ||
      current.status !== "ready" ||
      current.workflow !== candidate.workflow
    ) return;
    const signing = retryJobCreateUnchanged(current.workflow);
    if (!startJobCreateSigning(signing)) return;
    cancelJobCreateObservation();
    void executeJobCreateSigning(signing);
  }

  async function executeJobCreateSigning(
    signing: JobCreateSigningWorkflow
  ) {
    const request = beginSignedRequest("job-create");
    const { lease: workflow } = request;
    const credentialContext = readCredentialContext();
    const currentCredential = credentialContext.credential;
    const currentApiClient = apiClientRef.current;
    if (
      !credentialCanSign(currentCredential, currentApiClient.origin)
    ) {
      const failed = recordJobCreatePreHandoffFailure(
        signing,
        "Enter a valid HTTPS signing credential before creating a job. No request was sent."
      );
      endJobCreateSigningBeforeHandoff(signing, failed);
      releaseSignedRequest(request);
      return;
    }
    if (currentCredential.principalRef !== signing.attempt.actorRef) {
      endJobCreateSigningBeforeHandoff(
        signing,
        recordJobCreatePreHandoffFailure(
          signing,
          `Import a credential for ${signing.attempt.actorRef} before continuing. No request was sent.`
        )
      );
      releaseSignedRequest(request);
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
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const failed = recordJobCreatePreHandoffFailure(
        signing,
        safeJobCreateActionError(error)
      );
      endJobCreateSigningBeforeHandoff(signing, failed);
      releaseSignedRequest(request);
      return;
    }
    if (!signedRequestLifetimes.isCurrent(workflow)) return;

    const requestSnapshot = developerRequestSnapshot({
      owner: request.lease.owner,
      method: signedJobCreate.signedRequest.method,
      url: signedJobCreate.signedRequest.url,
      headers: signedJobCreate.signedRequest.headers,
      secrets: signedJobCreate.renderSecrets
    });
    const awaiting = markJobCreateAwaitingConfirmation(signing);
    if (!recordJobCreateHandoffRuntime(
      signing,
      awaiting,
      requestSnapshot,
      request
    )) {
      releaseSignedRequest(request);
      return;
    }
    let result: JobCreateResult;
    try {
      armUnloadRecovery();
      result = await ports.runJobCreate({
        signedRequest: signedJobCreate.signedRequest,
        expectedApiOrigin: currentApiClient.origin,
        expectedActorRef: signing.attempt.actorRef,
        signal: workflow.signal
      });
    } catch {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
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
      releaseSignedRequest(request);
    }
    if (!signedRequestLifetimes.isCurrent(workflow)) return;

    const nextJobCreate = recordJobCreateResult(
      awaiting,
      result
    );
    const recorded = recordJobCreateSettledAndDetails(
      awaiting,
      nextJobCreate,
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
    signedRequestLifetimes.cancel("job-list");
    publishJobList({ status: "idle" });
    selectJobAndLoadDetails(selectJobSnapshot(scope, snapshot));
  }

  function currentJobCreateObservationDecision(): JobCreateObservationDecision {
    const currentCredential = readCredentialContext();
    const currentApiOrigin = apiClientRef.current.origin;
    return jobCreateObservationDecision(readJobCreate(), {
      apiOrigin: currentApiOrigin,
      actorRef: currentCredential.credential?.principalRef ?? null,
      credentialImportOpen: readCredentialImportOpen(),
      credentialReady:
        credentialCanSign(currentCredential.credential, currentApiOrigin)
    });
  }

  function currentJobCreateRetryDecision(): JobCreateRetryDecision {
    const currentCredential = readCredentialContext();
    return jobCreateRetryDecision(readJobCreate(), {
      apiOrigin: apiClientRef.current.origin,
      actorRef: currentCredential.credential?.principalRef ?? null,
      credentialImportOpen: readCredentialImportOpen()
    });
  }

  function cancelJobCreateObservation() {
    signedRequestLifetimes.cancel("job-create-observation");
    publishJobCreateObservation({ status: "idle" });
  }

  async function checkJobCreateReference(
    candidate: JobCreateObservationDecision
  ) {
    const decision = currentJobCreateObservationDecision();
    const currentCredential = readCredentialContext().credential;
    const currentApiClient = apiClientRef.current;
    if (
      candidate.status !== "ready" ||
      decision.status !== "ready" ||
      decision.attempt !== candidate.attempt ||
      currentCredential === null ||
      admitJobCreateObservation(
        readJobCreate(),
        readJobCreateObservation()
      ).status ===
        "running"
    ) return;
    const { attempt } = decision;
    const request = beginSignedRequest("job-create-observation");
    publishJobCreateObservation(runningJobCreateObservation(attempt));
    const ownsRequest = () =>
      jobCreateOwnsRecoveryAttempt(readJobCreate(), attempt);
    await executeSignedRead({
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
          publishJobCreateObservation(
            jobCreateObservationFromFailure(attempt, {
              ...(result.status === "problem"
                ? { httpStatus: result.httpStatus }
                : {}),
              message: redactedReadFailureMessage(result, signed.renderSecrets)
            })
          );
          return developerSnapshotFromResult(result, signed.renderSecrets);
        }
        const observed = observeJobCreateFromRead(
          readJobCreate(),
          result.response
        );
        reviseJobCreate((current) =>
          reconcileJobCreateObservation(current, attempt, observed)
        );
        if (observed.tag === "observed") {
          const scope = readCurrentProjectScope();
          if (scope?.projectRef === observed.snapshot.projectRef) {
            selectJobAndLoadDetails(selectJobRead(
              jobSelectionTarget(scope, attempt.draft.identity.jobRef),
              result.response
            ));
          }
        }
        publishJobCreateObservation({ status: "idle" });
        return observed.tag === "collision"
          ? developerSnapshotFromReadUpdate(result, {
              cause: "aggregation-conflict",
              responseStatus: result.httpStatus,
              message: jobCreateMessage(observed)
            }, signed.renderSecrets)
          : developerSnapshotFromResult(result, signed.renderSecrets);
      },
      fail: (phase, error) => {
        publishJobCreateObservation(
          jobCreateObservationFromFailure(attempt, {
            message: phase === "preparation"
              ? safeSignedActionError(
                  error,
                  "Job reference could not be checked."
                )
              : "Job reference could not be checked."
          })
        );
      }
    });
  }

  function cancelJobCreatePreparation(candidate: JobCreateWorkflow) {
    if (candidate.tag !== "signing" || readJobCreate() !== candidate) return;
    signedRequestLifetimes.cancel("job-create");
    const failed = recordJobCreatePreHandoffFailure(
      candidate,
      candidate.resume.tag === "editing"
        ? "Preparation cancelled. Nothing was sent."
        : "Retry preparation cancelled."
    );
    endJobCreateSigningBeforeHandoff(candidate, failed);
  }

  function stopWaitingForJobSubmission(candidate: JobCreateWorkflow) {
    if (
      candidate.tag !== "awaiting-confirmation" ||
      readJobCreate() !== candidate
    ) return;
    signedRequestLifetimes.cancel("job-create");
    const stopped = stopWaitingForJobCreate(candidate);
    reviseJobCreate((current) =>
      stopWaitingForJobCreateRuntime(current, candidate, stopped)
    );
  }

  function stopTrackingJobSubmission(candidate: JobCreateWorkflow) {
    if (candidate.tag !== "unconfirmed" || readJobCreate() !== candidate) return;
    cancelJobCreateObservation();
    changeJobCreateTracking(stopTrackingJobCreate(candidate));
  }

  function resumeTrackingJobSubmission(candidate: JobCreateWorkflow) {
    const currentCredential = readCredentialContext().credential;
    if (
      candidate.tag !== "not-tracked" ||
      readJobCreate() !== candidate ||
      readCredentialImportOpen() ||
      new URL(candidate.attempt.url).origin !== apiClientRef.current.origin ||
      candidate.attempt.actorRef !== currentCredential?.principalRef
    ) return;
    changeJobCreateTracking(resumeTrackingJobCreate(candidate));
  }

  function startDifferentJobSubmission(candidate: JobCreateWorkflow) {
    if (
      (candidate.tag !== "not-tracked" && candidate.tag !== "collision") ||
      readJobCreate() !== candidate
    ) return;
    const nextIdentity = ports.createJobSubmissionIdentity();
    signedRequestLifetimes.cancel("job-create");
    cancelJobCreateObservation();
    replaceJobCreate(
      startDifferentJobCreate(candidate, nextIdentity)
    );
  }

  const signingReadiness = credentialSigningReadiness(
    credential,
    apiClient.origin
  );
  const currentCredentialScope = credentialRequestScope(
    apiClient.origin,
    credentialRevision,
    credential?.principalRef
  );
  const currentProjectScope = admittedProjectRequestScope(
    currentCredentialScope,
    projectSelection
  );
  const currentJobScope = admittedJobRequestScope(
    currentProjectScope,
    jobSelection
  );
  const currentCancellationAuthority = jobCancellationAuthority({
    apiOrigin: apiClient.origin,
    credential,
    scope: currentProjectScope,
    selectedJob: selectedJobState,
    cancellation: jobCancellation,
    credentialImportOpen
  });
  const cancellationTarget = jobCancellationTarget(
    currentCancellationAuthority
  );
  const cancellationConfirmable =
    prepareCurrentJobCancellation(currentCancellationAuthority) !== undefined;
  const jobCreateObservationAdmission = jobCreateObservationDecision(
    jobCreate,
    {
      apiOrigin: apiClient.origin,
      actorRef: credential?.principalRef ?? null,
      credentialImportOpen,
      credentialReady: signingReadiness === "ready"
    }
  );
  const admittedJobCreateObservation = admitJobCreateObservation(
    jobCreate,
    jobCreateObservation
  );
  const jobCreateRetry = jobCreateRetryDecision(jobCreate, {
    apiOrigin: apiClient.origin,
    actorRef: credential?.principalRef ?? null,
    credentialImportOpen
  });
  const cancellationRetryBlock =
    currentJobCancellationRetryBlock(currentCancellationAuthority);
  const credentialLockedBySignedMutation = signedMutationLocksCredential();
  const credentialChangeLocked = credentialLockedBySignedMutation ||
    credentialPersistence.busy;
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
      admittedJobCreateObservation.status === "idle"
    ) {
      void checkJobCreateReference(jobCreateObservationAdmission);
    }
  }, [
    admittedJobCreateObservation,
    jobCreateObservationAdmission,
    jobCreate.tag
  ]);
  const currentJobCreateDraft = jobCreateDraft(jobCreate);
  const currentAnalysisKindSelection = currentProjectScope === undefined
    ? undefined
    : analysisKindSelectionTarget(
        analysisKindDiscovery,
        currentJobCreateDraft.analysisKindRef
      );
  const currentAnalysisProviderScope = admittedAnalysisProviderRequestScope(
    currentProjectScope,
    currentAnalysisKindSelection
  );
  const credentialRemembered = credentialPersistence.remembered;
  const credentialPersistenceConflict =
    "conflict" in credentialPersistence.state
      ? credentialPersistence.state.conflict
      : undefined;
  const canKeepCredentialSessionOnly =
    credentialPersistence.browserValueRemembered ||
    (
      credentialPersistence.state.status === "error" &&
      credentialPersistence.state.retry === "keep-session-only"
    );
  const primaryCredentialRetentionAction = credentialRemembered
    ? "keep-session-only"
    : "remember";
  const showAdditionalKeepSessionOnly =
    canKeepCredentialSessionOnly &&
    primaryCredentialRetentionAction !== "keep-session-only";
  const credentialStatus = credentialImportStatus(
    credential,
    credentialPersistence.state
  );
  const authenticationStatus = authenticationVerificationMessage(
    authenticationVerification
  );

  return (
    <div className="workspace-sections">
      <section
        className="workspace-panel"
        aria-label="Signing"
        aria-busy={importing}
        aria-describedby={importError === null ? undefined : "credential-import-error"}
      >
        <h3>Signing</h3>
        {credentialStatus === undefined ? null : (
          <p className="credential-status" role="status">
            {credentialStatus}
          </p>
        )}
        {credential !== null ? (
          <>
            <PreviewFacts layout="rows" facts={[
              { label: "Principal", value: credential.principalRef },
              {
                label: "Status",
                value: credentialPersistenceLabel(credentialPersistence.state)
              },
              { label: "ID", value: credential.credentialId },
              {
                label: "Public key fingerprint",
                value: credential.publicKeyFingerprint
              },
              ...(credential.ignoredDocumentKeys.length > 0
                ? [{
                    label: "Ignored fields",
                    value: credential.ignoredDocumentKeys.join(", ")
                  }]
                : [])
            ]} />
            {!credentialImportOpen ? (
              <>
                <div className="credential-actions">
                  <button
                    type="button"
                    className={
                      primaryCredentialRetentionAction === "remember"
                        ? "primary-button"
                        : "secondary-button"
                    }
                    onClick={() => {
                      if (primaryCredentialRetentionAction === "remember") {
                        rememberCurrentCredential();
                        return;
                      }
                      void credentialPersistence.keepSessionOnly(credential);
                    }}
                    disabled={credentialChangeLocked}
                    aria-busy={
                      primaryCredentialRetentionAction === "remember"
                        ? credentialPersistence.state.status === "saving"
                        : credentialPersistence.state.status ===
                          "keeping-session-only"
                    }
                  >
                    {primaryCredentialRetentionAction === "remember"
                      ? "Remember in this browser"
                      : "Keep session-only"}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    ref={replaceButtonRef}
                    onClick={beginCredentialImport}
                    disabled={credentialChangeLocked}
                    aria-describedby={
                      credentialLockedBySignedMutation
                        ? "credential-change-lock"
                        : undefined
                    }
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void forgetCredential()}
                    disabled={credentialChangeLocked}
                    aria-busy={
                      credentialPersistence.state.status === "forgetting"
                    }
                    aria-describedby={
                      credentialLockedBySignedMutation
                        ? "credential-change-lock"
                        : undefined
                    }
                  >
                    Forget
                  </button>
                  {showAdditionalKeepSessionOnly ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void credentialPersistence.keepSessionOnly(
                        credential
                      )}
                      disabled={credentialChangeLocked}
                      aria-busy={
                        credentialPersistence.state.status ===
                          "keeping-session-only"
                      }
                    >
                      Keep session-only
                    </button>
                  ) : null}
                </div>
                {credentialLockedBySignedMutation ? (
                  <p id="credential-change-lock" className="credential-status">
                    Finish or resolve the current Job change before replacing
                    or forgetting its signing credential.
                  </p>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
        {credential === null || credentialImportOpen ? (
          <>
            <label className="field" htmlFor="credential-file">
              <span>API user signing credential JSON</span>
              <input
                id="credential-file"
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(event) => void handleCredentialFileChange(event)}
                disabled={importing || credentialChangeLocked}
              />
            </label>
            <div className="paste-import">
              <label className="preview-block" htmlFor="credential-json">
                <span>Credential JSON</span>
                <textarea
                  id="credential-json"
                  ref={pasteInputRef}
                  autoComplete="off"
                  placeholder={CREDENTIAL_JSON_IMPORT_HINT}
                  value={credentialJsonDraft}
                  onChange={handleCredentialJsonChange}
                  onPaste={handleCredentialJsonPaste}
                  disabled={importing || credentialChangeLocked}
                />
              </label>
              <div className="credential-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={importCredentialJsonDraft}
                  disabled={
                    importing ||
                    credentialChangeLocked ||
                    credentialImportDraftForSubmission(credentialImport) ===
                      undefined
                  }
                  aria-busy={importing}
                >
                  Import typed JSON
                </button>
                {credential !== null || importing ? (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={cancelCredentialImport}
                    disabled={credentialChangeLocked}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
        {credentialPersistence.state.status === "error" ? (
          <p className="message-error" role="alert">
            {credentialPersistence.state.message}
          </p>
        ) : null}
        {credentialPersistenceConflict !== undefined ? (
          <p className="message-warning" role="alert">
            {credentialPersistenceConflict}
          </p>
        ) : null}
        {importError !== null ? (
          <p id="credential-import-error" className="message-error credential-import-message" role="alert">
            {importError}
          </p>
        ) : null}
      </section>
      <section
        className="workspace-panel"
        aria-label="API authentication"
      >
        <h3>API authentication</h3>
        <div className="workflow-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => void verifyAuthentication()}
            disabled={authenticationVerification.status === "running"}
            aria-busy={authenticationVerification.status === "running"}
          >
            Verify API authentication
          </button>
          {authenticationStatus === undefined ? null : (
            <span role="status">
              {authenticationStatus}
            </span>
          )}
        </div>
      </section>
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
        signingCredential={credential}
        currentPrincipalRef={credential?.principalRef ?? null}
        currentProjectScope={currentProjectScope}
        currentJobScope={currentJobScope}
        projectDiscovery={projectDiscovery}
        analysisKindDiscovery={analysisKindDiscovery}
        analysisProviderDiscovery={analysisProviderDiscovery}
        analysisProviderScope={currentAnalysisProviderScope}
        projectRef={projectRef}
        apiOrigin={apiClient.origin}
        jobList={jobList}
        selectedJobState={selectedJobState}
        selectedJobRead={selectedJobRead}
        jobProviderSelection={jobProviderSelection}
        jobProviderSelectionRecovery={jobProviderSelectionRecoveryState}
        jobDescriptionUpdate={jobDescriptionUpdate}
        jobCancellation={jobCancellation}
        jobCancellationTarget={cancellationTarget}
        jobCancellationConfirmable={cancellationConfirmable}
        cancellationRetryBlock={cancellationRetryBlock}
        executionAttempts={executionAttempts}
        analysisResults={analysisResults}
        analysisResultRead={analysisResultRead}
        jobCreateDraft={currentJobCreateDraft}
        jobCreate={jobCreate}
        jobCreateRetry={jobCreateRetry}
        jobCreateObservation={admittedJobCreateObservation}
        jobCreateObservationDecision={jobCreateObservationAdmission}
        credentialImportOpen={credentialImportOpen}
        developerRequestHistory={developerRequestHistory}
        onProjectRefChange={selectDiscoveredProject}
        onAnalysisKindRefChange={selectAnalysisKind}
        onLoadProjects={() => {
          if (currentCredentialScope !== undefined) {
            void runProjectDiscovery(refreshTarget(currentCredentialScope));
          }
        }}
        onLoadMoreProjects={(page) => void runProjectDiscovery(page)}
        onLoadAnalysisKinds={() => {
          if (currentProjectScope !== undefined) {
            void runAnalysisKindDiscovery(refreshTarget(currentProjectScope));
          }
        }}
        onLoadMoreAnalysisKinds={(page) => {
          void runAnalysisKindDiscovery(page);
        }}
        onReadAnalysisProviders={(target) => {
          void runAnalysisProviderDiscovery(target);
        }}
        onRunJobList={() => {
          if (currentProjectScope !== undefined) {
            void runJobListFromCurrentCredential(refreshTarget(currentProjectScope));
          }
        }}
        onLoadMoreJobs={(page) => void runJobListFromCurrentCredential(page)}
        onSelectJob={selectRetainedJob}
        onReadSelectedJob={() => {
          const selected = readSelectedJobState();
          if (selected !== undefined) void readSelectedJobDetails(selected);
        }}
        onReadJobProviderSelection={() => {
          void readSelectedJobProviderSelection();
        }}
        onBeginJobProviderSelectionEdit={beginSelectedJobProviderSelectionEdit}
        onSetJobProviderSelectionDraft={setSelectedJobProviderSelectionDraft}
        onPreviewJobProviderSelection={previewSelectedJobProviderSelection}
        onCancelJobProviderSelectionEdit={cancelSelectedJobProviderSelectionEdit}
        onConfirmJobProviderSelection={confirmSelectedJobProviderSelection}
        onUpdateJobDescription={(description) => {
          void updateSelectedJobDescription(description);
        }}
        onCancelJobDescriptionPreparation={cancelDescriptionUpdatePreparation}
        onStopTrackingJobDescription={stopTrackingDescriptionUpdate}
        onResumeTrackingJobDescription={resumeTrackingDescriptionUpdate}
        onDiscardJobDescriptionRecovery={discardDescriptionUpdateRecovery}
        onBeginJobCancellation={beginJobCancellation}
        onKeepSelectedJob={() => keepSelectedJob(jobCancellation)}
        onConfirmJobCancellation={() => confirmJobCancellation(jobCancellation)}
        onRetryJobCancellation={() => retryJobCancellation(jobCancellation)}
        onStopWaitingForJobCancellation={() => {
          stopWaitingForJobCancellation(jobCancellation);
        }}
        onCancelJobCancellationPreparation={() => {
          cancelJobCancellationPreparation(jobCancellation);
        }}
        onStopTrackingJobCancellation={() => {
          stopTrackingJobCancellation(jobCancellation);
        }}
        onDiscardJobCancellationReceiptRecovery={() => {
          acceptCancelledJobWithoutReceipt(jobCancellation);
        }}
        onResumeTrackingJobCancellation={() => {
          resumeTrackingJobCancellation(jobCancellation);
        }}
        onDiscardJobCancellationRecovery={() => {
          if (
            jobCancellation.status === "not-tracked" &&
            readJobCancellation() === jobCancellation
          ) {
            publishJobCancellation({ status: "idle" });
          }
        }}
        onRefreshExecutionAttempts={() => {
          if (currentJobScope !== undefined) {
            void runExecutionAttemptListForSelectedJob(
              refreshTarget(currentJobScope)
            );
          }
        }}
        onLoadMoreExecutionAttempts={(page) => {
          void runExecutionAttemptListForSelectedJob(page);
        }}
        onRefreshResults={() => {
          if (currentJobScope !== undefined) {
            void runAnalysisResultListForSelectedJob(refreshTarget(currentJobScope));
          }
        }}
        onLoadMoreResults={(page) => void runAnalysisResultListForSelectedJob(page)}
        onOpenResult={(read) => void openAnalysisResult(read)}
        onJobCreateDescriptionChange={updateJobCreateDescription}
        onJobCreateSpecificationChange={updateJobCreateSpecification}
        onRetrySameJobSubmission={() => retrySameJobSubmission(jobCreateRetry)}
        onCheckJobReference={() => {
          void checkJobCreateReference(jobCreateObservationAdmission);
        }}
        onCancelJobCreatePreparation={() => cancelJobCreatePreparation(jobCreate)}
        onStopWaitingForJobSubmission={() => stopWaitingForJobSubmission(jobCreate)}
        onStopTrackingJobSubmission={() => stopTrackingJobSubmission(jobCreate)}
        onResumeTrackingJobSubmission={() => resumeTrackingJobSubmission(jobCreate)}
        onStartDifferentJobSubmission={() => startDifferentJobSubmission(jobCreate)}
        onStartNewJobSubmission={() => startNewJobSubmission(jobCreate)}
        onOpenCreatedJob={openCommittedJob}
        onRunJobCreate={() => submitJobCreate(jobCreate)}
        />
      </FeatureErrorBoundary>
    </div>
  );
}

/** Admit auth-owned credential metadata into API request identity. */
function admitApiSigningCredential(
  credential: ImportedSigningCredential
): ApiSigningCredential {
  return Object.freeze({
    ...credential,
    principalRef: requirePrincipalRef(
      "Imported signing credential principal reference",
      credential.principalRef
    )
  });
}

function WorkspaceControls({
  signingReadiness,
  signingCredential,
  currentPrincipalRef,
  currentProjectScope,
  currentJobScope,
  projectDiscovery,
  analysisKindDiscovery,
  analysisProviderDiscovery,
  analysisProviderScope,
  projectRef,
  apiOrigin,
  jobList,
  selectedJobState,
  selectedJobRead,
  jobProviderSelection,
  jobProviderSelectionRecovery,
  jobDescriptionUpdate,
  jobCancellation,
  jobCancellationTarget,
  jobCancellationConfirmable,
  cancellationRetryBlock,
  executionAttempts,
  analysisResults,
  analysisResultRead,
  jobCreateDraft,
  jobCreate,
  jobCreateRetry,
  jobCreateObservation,
  jobCreateObservationDecision,
  credentialImportOpen,
  developerRequestHistory,
  onProjectRefChange,
  onAnalysisKindRefChange,
  onLoadProjects,
  onLoadMoreProjects,
  onLoadAnalysisKinds,
  onLoadMoreAnalysisKinds,
  onReadAnalysisProviders,
  onRunJobList,
  onLoadMoreJobs,
  onSelectJob,
  onReadSelectedJob,
  onReadJobProviderSelection,
  onBeginJobProviderSelectionEdit,
  onSetJobProviderSelectionDraft,
  onPreviewJobProviderSelection,
  onCancelJobProviderSelectionEdit,
  onConfirmJobProviderSelection,
  onUpdateJobDescription,
  onCancelJobDescriptionPreparation,
  onStopTrackingJobDescription,
  onResumeTrackingJobDescription,
  onDiscardJobDescriptionRecovery,
  onBeginJobCancellation,
  onKeepSelectedJob,
  onConfirmJobCancellation,
  onRetryJobCancellation,
  onCancelJobCancellationPreparation,
  onStopWaitingForJobCancellation,
  onStopTrackingJobCancellation,
  onDiscardJobCancellationReceiptRecovery,
  onResumeTrackingJobCancellation,
  onDiscardJobCancellationRecovery,
  onRefreshExecutionAttempts,
  onLoadMoreExecutionAttempts,
  onRefreshResults,
  onLoadMoreResults,
  onOpenResult,
  onJobCreateDescriptionChange,
  onJobCreateSpecificationChange,
  onRetrySameJobSubmission,
  onCheckJobReference,
  onCancelJobCreatePreparation,
  onStopWaitingForJobSubmission,
  onStopTrackingJobSubmission,
  onResumeTrackingJobSubmission,
  onStartDifferentJobSubmission,
  onStartNewJobSubmission,
  onOpenCreatedJob,
  onRunJobCreate,
}: {
  signingReadiness: SigningReadiness;
  signingCredential: ApiSigningCredential | null;
  currentPrincipalRef: string | null;
  currentProjectScope: ProjectRequestScope | undefined;
  currentJobScope: JobRequestScope | undefined;
  projectDiscovery: ProjectDiscoveryState;
  analysisKindDiscovery: AnalysisKindDiscoveryState;
  analysisProviderDiscovery: AnalysisProviderDiscoveryState;
  analysisProviderScope: AnalysisProviderRequestScope | undefined;
  projectRef: ProjectRef | null;
  apiOrigin: string;
  jobList: JobListState;
  selectedJobState: SelectedJobState;
  selectedJobRead: SelectedJobReadState;
  jobProviderSelection: JobProviderSelectionWorkflow;
  jobProviderSelectionRecovery: JobProviderSelectionUnconfirmed | null;
  jobDescriptionUpdate: JobDescriptionUpdateState;
  jobCancellation: JobCancellationState;
  jobCancellationTarget: JobCancellationTarget | undefined;
  jobCancellationConfirmable: boolean;
  cancellationRetryBlock: JobCancellationRetryBlock | null;
  executionAttempts: ExecutionAttemptListState;
  analysisResults: AnalysisResultListState;
  analysisResultRead: AnalysisResultReadState;
  jobCreateDraft: JobCreateDraft;
  jobCreate: JobCreateWorkflow;
  jobCreateRetry: JobCreateRetryDecision;
  jobCreateObservation: JobCreateObservationState;
  jobCreateObservationDecision: JobCreateObservationDecision;
  credentialImportOpen: boolean;
  developerRequestHistory: readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
  onProjectRefChange: (target: ProjectSelectionTarget) => void;
  onAnalysisKindRefChange: (target: AnalysisKindSelectionTarget) => void;
  onLoadProjects: () => void;
  onLoadMoreProjects: (page: ProjectPageTarget) => void;
  onLoadAnalysisKinds: () => void;
  onLoadMoreAnalysisKinds: (page: AnalysisKindPageTarget) => void;
  onReadAnalysisProviders: (target: AnalysisProviderReadTarget) => void;
  onRunJobList: () => void;
  onLoadMoreJobs: (page: JobListPageTarget) => void;
  onSelectJob: (target: JobSelectionTarget) => void;
  onReadSelectedJob: () => void;
  onReadJobProviderSelection: () => void;
  onBeginJobProviderSelectionEdit: () => void;
  onSetJobProviderSelectionDraft: (providerRefs: readonly ProviderRef[]) => void;
  onPreviewJobProviderSelection: () => void;
  onCancelJobProviderSelectionEdit: () => void;
  onConfirmJobProviderSelection: () => void;
  onUpdateJobDescription: (description: string) => void;
  onCancelJobDescriptionPreparation: (
    candidate: JobDescriptionPreparing
  ) => void;
  onStopTrackingJobDescription: (
    candidate: JobDescriptionUnconfirmed
  ) => void;
  onResumeTrackingJobDescription: (
    candidate: JobDescriptionNotTracked
  ) => void;
  onDiscardJobDescriptionRecovery: (
    candidate: JobDescriptionNotTracked
  ) => void;
  onBeginJobCancellation: (target: JobCancellationTarget) => void;
  onKeepSelectedJob: () => void;
  onConfirmJobCancellation: () => void;
  onRetryJobCancellation: () => void;
  onCancelJobCancellationPreparation: () => void;
  onStopWaitingForJobCancellation: () => void;
  onStopTrackingJobCancellation: () => void;
  onDiscardJobCancellationReceiptRecovery: () => void;
  onResumeTrackingJobCancellation: () => void;
  onDiscardJobCancellationRecovery: () => void;
  onRefreshExecutionAttempts: () => void;
  onLoadMoreExecutionAttempts: (page: ExecutionAttemptPageTarget) => void;
  onRefreshResults: () => void;
  onLoadMoreResults: (page: AnalysisResultPageTarget) => void;
  onOpenResult: (read: AnalysisResultReadTarget) => void;
  onJobCreateDescriptionChange: (description: string) => void;
  onJobCreateSpecificationChange: (specification: string) => void;
  onRetrySameJobSubmission: () => void;
  onCheckJobReference: () => void;
  onCancelJobCreatePreparation: () => void;
  onStopWaitingForJobSubmission: () => void;
  onStopTrackingJobSubmission: () => void;
  onResumeTrackingJobSubmission: () => void;
  onStartDifferentJobSubmission: () => void;
  onStartNewJobSubmission: () => void;
  onOpenCreatedJob: () => void;
  onRunJobCreate: () => void;
}) {
  const latestDeveloperRequest = developerRequestHistory[0];
  const earlierDeveloperRequests = developerRequestHistory.slice(1);
  const jobCreateNotTrackedOriginMatches =
    jobCreate.tag !== "not-tracked" ||
    new URL(jobCreate.attempt.url).origin === apiOrigin;
  const jobCreateNotTrackedActorMatches =
    jobCreate.tag !== "not-tracked" ||
    jobCreate.attempt.actorRef === currentPrincipalRef;
  const jobCreateCanResumeTracking =
    jobCreate.tag === "not-tracked" &&
    jobCreateNotTrackedOriginMatches &&
    jobCreateNotTrackedActorMatches &&
    !credentialImportOpen;
  const jobCreateRetryAllowed = jobCreateRetry.status === "ready";
  const jobCreateObservationStatus =
    jobCreateObservation.status === "running"
      ? "Checking whether the Job exists. No submission will be sent."
      : jobCreateObservationDecision.status === "blocked"
        ? jobCreateObservationBlockedMessage(jobCreateObservationDecision)
        : jobCreateObservation.status === "not-visible" ||
            jobCreateObservation.status === "failure"
          ? jobCreateObservation.message
          : "";
  const jobCreateNextActionRef = useRef<HTMLButtonElement>(null);
  const jobCreateEditingRef = useRef<HTMLTextAreaElement>(null);
  const jobCreateRecoveryStatusRef = useRef<HTMLParagraphElement>(null);
  const jobCreateActionGroupRef = useRef<HTMLDivElement>(null);
  const jobCreateFocusOwned = useFocusOwnership(jobCreateActionGroupRef);
  const previousJobCreateTag = useRef(jobCreate.tag);
  useEffect(() => {
    const previousTag = previousJobCreateTag.current;
    previousJobCreateTag.current = jobCreate.tag;
    if (!jobCreateFocusOwned.current) return;
    if (
      jobCreate.tag === "editing" &&
      (previousTag === "not-tracked" || previousTag === "collision")
    ) {
      jobCreateEditingRef.current?.focus();
    } else if (
      jobCreate.tag === "unconfirmed" ||
      jobCreate.tag === "not-tracked" ||
      jobCreate.tag === "committed" ||
      jobCreate.tag === "observed" ||
      jobCreate.tag === "collision" ||
      jobCreate.tag === "rejected" ||
      jobCreate.tag === "signing" ||
      (jobCreate.tag === "editing" &&
        (previousTag === "signing" || previousTag === "committed"))
    ) {
      const focusTarget = jobCreateRetry.status === "blocked"
        ? jobCreateRecoveryStatusRef.current
        : jobCreateNextActionRef.current ?? jobCreateRecoveryStatusRef.current;
      focusTarget?.focus();
    } else if (jobCreate.tag === "awaiting-confirmation") {
      jobCreateNextActionRef.current?.focus();
    }
  }, [jobCreate.tag, jobCreateRetry.status]);

  if (signingReadiness === "credential-required") {
    return null;
  }

  if (signingReadiness === "https-required") {
    return <p role="alert">Signed requests require an HTTPS API origin.</p>;
  }

  if (signingCredential === null) return null;

  const jobCreateDraftLocked = !jobCreateCanEdit(jobCreate);
  const projectScopeLocked =
    !jobCreateCanChangeScope(jobCreate) ||
    jobCancellationLocksProjectScope(jobCancellation) ||
    jobDescriptionUpdateLocksContext(jobDescriptionUpdate) ||
    jobProviderSelectionMutationLocksContext(jobProviderSelection);
  const jobCreateProjectRef =
    jobCreate.tag === "editing" ? projectRef : jobCreate.attempt.projectRef;
  const frozenRecoveryProjectRef =
    (jobCreate.tag === "unconfirmed" || jobCreate.tag === "not-tracked") &&
    projectRef === null
      ? jobCreate.attempt.projectRef
      : null;
  const descriptionTarget = jobDescriptionUpdateTarget(currentJobScope);
  const selectedJobResourceSelection: SelectedJobResourceSelection =
    selectedJobState?.observation === "conflicted"
      ? { identityConflictJobRef: selectedJobState.target.selection }
      : currentJobScope === undefined
        ? {}
        : { currentJobScope };
  const descriptionRecovery =
    jobDescriptionUpdate.status === "unconfirmed" ||
      jobDescriptionUpdate.status === "not-tracked"
      ? jobDescriptionUpdate
      : null;
  const availableJobProviders = analysisProviderScope === undefined ||
      selectedJobState === undefined ||
      selectedJobState.snapshot.analysisKindRef !==
        analysisProviderScope.analysisKindRef
    ? []
    : analysisProviderItemsForScope(
        analysisProviderDiscovery,
        analysisProviderScope
      );
  const selectedDescriptionRecovery =
    descriptionRecovery !== null &&
    selectedJobState !== undefined &&
    jobDescriptionUpdateMatchesTarget(
      descriptionRecovery,
      descriptionTarget
    )
      ? descriptionRecovery
      : null;
  const selectedNonRecoveryDescriptionUpdate =
    selectedJobState !== undefined &&
    descriptionRecovery === null &&
    jobDescriptionUpdate.status !== "idle" &&
    jobDescriptionUpdate.jobRef === selectedJobState.target.selection
      ? jobDescriptionUpdate
      : null;
  const selectedDescriptionUpdate =
    selectedDescriptionRecovery ?? selectedNonRecoveryDescriptionUpdate;
  const canResumeDescriptionTracking =
    selectedDescriptionRecovery?.status === "not-tracked";
  const showJobProviderSelection =
    selectedJobState !== undefined ||
    jobProviderSelection.status !== "idle" ||
    jobProviderSelectionRecovery !== null;
  const showJobLifecycle =
    selectedJobState !== undefined || jobCancellation.status !== "idle";
  const jobListRefresh = jobListRefreshAdmission(
    jobList,
    jobDescriptionUpdate,
    currentProjectScope
  );
  const cancellationObservation = currentJobCancellationObservation(
    jobList,
    currentProjectScope,
    jobCancellation
  );
  const cancellationLifecycleCancelled =
    cancellationObservation !== undefined &&
    jobCancellationLifecycleIsCancelled(
      jobCancellation,
      cancellationObservation
    );
  const selectedJobRef = selectedJobState?.target.selection ?? null;
  const jobCreateStart = jobCreateStartAdmission({
    workflow: jobCreate,
    currentWorkflow: jobCreate,
    credential: signingCredential,
    credentialImportOpen,
    apiOrigin,
    projectLoading: projectDiscoveryRefreshRunning(projectDiscovery),
    scope: currentProjectScope,
    analysisKinds: analysisKindDiscovery
  });
  const jobCreateStatusMessage =
    jobCreateRetry.status === "blocked"
      ? jobCreateRetryBlockedMessage(jobCreateRetry)
      : jobCreate.tag === "editing" && jobCreateStart.status === "blocked"
        ? jobCreateStartBlockedMessage(jobCreateStart.reason)
        : jobCreateMessage(jobCreate);
  const descriptionUpdateStart = jobDescriptionUpdateStartAdmission({
    credential: signingCredential,
    credentialImportOpen,
    scope: currentJobScope,
    selectedJob: selectedJobState,
    jobList,
    update: jobDescriptionUpdate
  });
  const jobCreateBusyCommand =
    jobCreate.tag === "signing" || jobCreate.tag === "awaiting-confirmation"
      ? jobCreateCommandLabel(jobCreate)
      : null;

  return (
    <>
      <section
        className="workspace-panel"
        aria-label="Project scope"
      >
        <div className="job-list-controls">
          <div>
            <h3>Project</h3>
            {frozenRecoveryProjectRef === null ? null : (
              <p>
                The unconfirmed submission keeps its original project while
                workspace scope is reset.
              </p>
            )}
          </div>
          {frozenRecoveryProjectRef === null ? (
            <button
              type="button"
              className="secondary-button"
              onClick={onLoadProjects}
              disabled={
                projectDiscovery.status === "running" || projectScopeLocked
              }
              aria-busy={
                projectDiscovery.status === "running" &&
                projectDiscovery.loadingCursor === undefined
              }
            >
              {projectDiscovery.status === "idle"
                ? "Load projects"
                : "Refresh projects"}
            </button>
          ) : null}
        </div>
        {frozenRecoveryProjectRef === null ? (
          <>
            <ProjectDiscoveryView
              state={projectDiscovery}
              selectedProjectRef={projectRef}
              disabled={projectScopeLocked}
              onSelect={onProjectRefChange}
              onLoadMore={onLoadMoreProjects}
            />
            {projectRef !== null ? (
              <AnalysisKindDiscoveryView
                state={analysisKindDiscovery}
                selectedAnalysisKindRef={jobCreateDraft.analysisKindRef}
                disabled={jobCreateDraftLocked}
                onSelect={onAnalysisKindRefChange}
                onReload={onLoadAnalysisKinds}
                onLoadMore={onLoadMoreAnalysisKinds}
              />
            ) : null}
          </>
        ) : (
          <PreviewFacts facts={[{
            label: "Submission being recovered",
            value: frozenRecoveryProjectRef
          }]} />
        )}
      </section>
      <section className="workspace-panel" aria-label="Create job">
        <h3>Create job</h3>
        <details className="submission-identity">
          <summary>Advanced submission identity</summary>
          <PreviewFacts facts={[
            { label: "Project", value: jobCreateProjectRef || "Not selected" },
            {
              label: "Analysis kind",
              value: jobCreateDraft.analysisKindRef ?? "Not selected"
            },
            {
              label: "Job reference",
              value: jobCreateDraft.identity?.jobRef ?? "Not assigned"
            },
            {
              label: "Operation reference",
              value: jobCreateDraft.identity?.operationRef ?? "Not assigned"
            }
          ]} />
        </details>
        <div className="preview-block">
          <textarea
            className="job-description-input"
            aria-label="Job description"
            value={jobCreateDraft.description}
            readOnly={jobCreateDraftLocked}
            placeholder={JOB_DESCRIPTION_HINT}
            onChange={(event) =>
              onJobCreateDescriptionChange(event.currentTarget.value)
            }
          />
        </div>
        <div className="preview-block">
          <textarea
            className="job-analysis-input"
            aria-label="Analysis input"
            ref={jobCreateEditingRef}
            value={jobCreateDraft.specification}
            readOnly={jobCreateDraftLocked}
            placeholder={JOB_ANALYSIS_INPUT_HINT}
            onChange={(event) =>
              onJobCreateSpecificationChange(event.currentTarget.value)
            }
          />
        </div>
        <div className="workflow-actions" ref={jobCreateActionGroupRef}>
          {jobCreate.tag === "unconfirmed" ? (
            <JobCreateUnconfirmedRecovery
              statusMessage={
                jobCreateStatusMessage ?? jobCreateMessage(jobCreate)
              }
              statusRef={jobCreateRecoveryStatusRef}
              observation={jobCreateObservation}
              observationDecision={jobCreateObservationDecision}
              observationStatus={jobCreateObservationStatus}
              retryAllowed={jobCreateRetryAllowed}
              retryButtonRef={jobCreateNextActionRef}
              onRetry={onRetrySameJobSubmission}
              onStopTracking={onStopTrackingJobSubmission}
            />
          ) : jobCreate.tag === "not-tracked" ? (
            <>
              <button
                type="button"
                className="secondary-button"
                onClick={onCheckJobReference}
                aria-describedby={
                  jobCreateObservationStatus === ""
                    ? undefined
                    : "job-create-observation-status"
                }
                disabled={
                  jobCreateObservation.status === "running" ||
                  jobCreateObservationDecision.status !== "ready"
                }
                aria-busy={jobCreateObservation.status === "running"}
              >
                Check again
              </button>
              {jobCreateObservationStatus === "" ? null : (
                <span id="job-create-observation-status" role="status">
                  {jobCreateObservationStatus}
                </span>
              )}
            </>
          ) : null}
          {jobCreate.tag === "unconfirmed" ? null :
          jobCreate.tag === "not-tracked" ? (
            <>
              <button
                type="button"
                className="secondary-button"
                ref={jobCreateCanResumeTracking ? jobCreateNextActionRef : undefined}
                onClick={onResumeTrackingJobSubmission}
                disabled={!jobCreateCanResumeTracking}
              >
                Resume same submission
              </button>
              <button
                type="button"
                className="secondary-button"
                ref={!jobCreateCanResumeTracking ? jobCreateNextActionRef : undefined}
                onClick={onStartDifferentJobSubmission}
                aria-describedby="job-create-different-submission-warning"
              >
                Start different submission
              </button>
              <span
                id="job-create-different-submission-warning"
                className="message-warning"
                role="alert"
              >
                The earlier Job may already exist. Starting a different
                submission rotates both identifiers and stops exact recovery.
              </span>
              {!jobCreateNotTrackedOriginMatches ? (
                <span role="status">
                  Restore {new URL(jobCreate.attempt.url).origin} to resume the
                  same submission, or start a different submission here.
                </span>
              ) : null}
              {!jobCreateNotTrackedActorMatches ? (
                <span role="status">
                  This submission was signed as {jobCreate.attempt.actorRef}.
                  Import a credential for that principal to resume it, or start
                  a different submission here.
                </span>
              ) : null}
            </>
          ) : jobCreate.tag === "collision" ? (
            <button
              type="button"
              className="primary-button"
              onClick={onStartDifferentJobSubmission}
              ref={jobCreateNextActionRef}
            >
              Start different submission
            </button>
          ) : jobCreate.tag === "committed" ? (
            <>
              <button
                type="button"
                className="secondary-button"
                ref={jobCreateNextActionRef}
                onClick={onOpenCreatedJob}
                disabled={
                  currentProjectScope?.projectRef !==
                    jobCreate.response.projectRef
                }
              >
                Open created Job
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={onStartNewJobSubmission}
              >
                Start new submission
              </button>
            </>
          ) : jobCreate.tag === "observed" ? (
            <button
              type="button"
              className="primary-button"
              ref={jobCreateNextActionRef}
              onClick={onStartNewJobSubmission}
            >
              Start new submission
            </button>
          ) : jobCreate.tag === "signing" ? (
            <>
              <button
                type="button"
                className="secondary-button"
                disabled
                aria-busy="true"
              >
                {jobCreateBusyCommand}
              </button>
              <button
                type="button"
                className="secondary-button"
                ref={jobCreateNextActionRef}
                onClick={onCancelJobCreatePreparation}
              >
                {jobCreate.resume.tag === "editing"
                  ? "Cancel preparation"
                  : "Cancel retry preparation"}
              </button>
            </>
          ) : jobCreate.tag === "awaiting-confirmation" ? (
            <>
              <button
                type="button"
                className="secondary-button"
                disabled
                aria-busy="true"
              >
                {jobCreateBusyCommand}
              </button>
              <button
                type="button"
                className="secondary-button"
                ref={jobCreateNextActionRef}
                onClick={onStopWaitingForJobSubmission}
              >
                Stop waiting
              </button>
            </>
          ) : jobCreate.tag === "rejected" ? (
            <button
              type="button"
              className="secondary-button"
              ref={jobCreateNextActionRef}
              onClick={onRetrySameJobSubmission}
              disabled={!jobCreateRetryAllowed}
            >
              Try same submission again
            </button>
          ) : (
            <AdmittedButton
              className="primary-button"
              ref={jobCreateNextActionRef}
              onClick={onRunJobCreate}
              blocked={jobCreateStart.status === "blocked"}
              aria-describedby={
                jobCreateStatusMessage === undefined
                  ? undefined
                  : "job-create-admission-status"
              }
            >
              Create job
            </AdmittedButton>
          )}
          {jobCreate.tag === "unconfirmed" ||
          jobCreateStatusMessage === undefined ? null : (
            <span id="job-create-admission-status" role="status">
              {jobCreateStatusMessage}
            </span>
          )}
        </div>
        <JobCreateResultView jobCreate={jobCreate} />
      </section>
      <AnalysisProviderDirectoryPanel
        state={analysisProviderDiscovery}
        scope={analysisProviderScope}
        onRead={onReadAnalysisProviders}
      />
      <section className="workspace-panel" aria-label="Job list">
        <div className="job-list-controls">
          <div>
            <h3>Jobs</h3>
            <p id="job-list-scope-status">
              {jobListRefresh.status === "blocked" &&
              jobListRefresh.reason === "description-mutating"
                ? "Finish preparing the description update before refreshing Jobs."
                : jobListRefresh.status === "blocked" &&
                    jobListRefresh.reason === "list-running"
                  ? "Wait for the current Jobs request to finish."
                : projectRef === null
                  ? "No project selected."
                  : <>Selected project: <strong>{projectRef}</strong></>}
            </p>
          </div>
          <AdmittedButton
            className="secondary-button"
            onClick={onRunJobList}
            blocked={jobListRefresh.status === "blocked"}
            aria-describedby="job-list-scope-status"
            busy={
              jobList.status === "running" &&
              jobList.loadingCursor === undefined
            }
          >
            {jobList.status === "idle" ? "Load jobs" : "Refresh jobs"}
          </AdmittedButton>
        </div>
        <JobListResultView
          jobList={jobList}
          selectedJobRef={selectedJobRef}
          selectionDisabled={
            jobDescriptionUpdateLocksContext(jobDescriptionUpdate) ||
            jobProviderSelectionMutationLocksContext(jobProviderSelection)
          }
          onSelectJob={onSelectJob}
          onLoadMore={onLoadMoreJobs}
          onRetry={onRunJobList}
        />
      </section>
      <section className="workspace-panel" aria-label="Selected Job">
        {descriptionRecovery !== null &&
        selectedDescriptionRecovery === null ? (
          <JobDescriptionRecoveryPanel
            state={descriptionRecovery}
            canResume={canResumeDescriptionTracking}
            onStopTracking={onStopTrackingJobDescription}
            onResumeTracking={onResumeTrackingJobDescription}
            onDiscardRecovery={onDiscardJobDescriptionRecovery}
          />
        ) : null}
        {selectedJobState === undefined ? (
          <section
            id="selected-job-details"
            className="selected-job-panel"
            aria-label="Selected Job details"
          >
            <h3>Selected job</h3>
            <p>No job selected.</p>
          </section>
        ) : (
          <SelectedJobDetails
            key={selectedJobState.target.selection}
            selectedJob={selectedJobState}
            readState={selectedJobRead}
            updateState={selectedDescriptionUpdate}
            updateDisabled={descriptionUpdateStart.status === "blocked"}
            onUpdate={onUpdateJobDescription}
            onCancelPreparation={onCancelJobDescriptionPreparation}
            canResumeTracking={canResumeDescriptionTracking}
            onStopTracking={onStopTrackingJobDescription}
            onResumeTracking={onResumeTrackingJobDescription}
            onDiscardRecovery={onDiscardJobDescriptionRecovery}
            onRead={onReadSelectedJob}
          />
        )}
        {showJobLifecycle ? (
          <JobLifecyclePanels
            selectedJob={selectedJobState}
            state={jobCancellation}
            beginTarget={jobCancellationTarget}
            confirmationAllowed={jobCancellationConfirmable}
            retryBlock={cancellationRetryBlock}
            currentApiOrigin={apiOrigin}
            currentPrincipalRef={currentPrincipalRef}
            cancellationLifecycleCancelled={cancellationLifecycleCancelled}
            credentialImportOpen={credentialImportOpen}
            onBegin={onBeginJobCancellation}
            onKeep={onKeepSelectedJob}
            onConfirm={onConfirmJobCancellation}
            onRetry={onRetryJobCancellation}
            onCancelPreparation={onCancelJobCancellationPreparation}
            onStopWaiting={onStopWaitingForJobCancellation}
            onStopTracking={onStopTrackingJobCancellation}
            onDiscardReceiptRecovery={onDiscardJobCancellationReceiptRecovery}
            onResumeTracking={onResumeTrackingJobCancellation}
            onDiscardRecovery={onDiscardJobCancellationRecovery}
          />
        ) : null}
      </section>
      {showJobProviderSelection ? (
        <JobProviderSelectionPanel
          state={jobProviderSelection}
          recovery={jobProviderSelectionRecovery}
          selection={selectedJobResourceSelection}
          availableProviders={availableJobProviders}
          updatesBlocked={jobProviderSelectionRecovery !== null}
          onRead={onReadJobProviderSelection}
          onBeginEdit={onBeginJobProviderSelectionEdit}
          onSetDraft={onSetJobProviderSelectionDraft}
          onPreview={onPreviewJobProviderSelection}
          onCancelEdit={onCancelJobProviderSelectionEdit}
          onConfirm={onConfirmJobProviderSelection}
        />
      ) : null}
      <ExecutionAttemptsPanel
        {...selectedJobResourceSelection}
        listState={executionAttempts}
        onRefresh={onRefreshExecutionAttempts}
        onLoadMore={onLoadMoreExecutionAttempts}
      />
      <AnalysisResultsPanel
        {...selectedJobResourceSelection}
        listState={analysisResults}
        readState={analysisResultRead}
        onRefresh={onRefreshResults}
        onLoadMore={onLoadMoreResults}
        onOpen={onOpenResult}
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

function JobCreateResultView({ jobCreate }: { jobCreate: JobCreateWorkflow }) {
  if (jobCreate.tag === "observed") {
    return (
      <div className="job-create-result">
        <PreviewFacts facts={[
          { label: "Project", value: jobCreate.snapshot.projectRef },
          { label: "Analysis kind", value: jobCreate.snapshot.analysisKindRef },
          { label: "State", value: jobStateLabel(jobCreate.snapshot.state) }
        ]} />
      </div>
    );
  }
  if (jobCreate.tag !== "committed") {
    return null;
  }
  return (
    <div className="job-create-result">
      <p>
        {jobCreate.response.replayed ? "Already submitted" : "Submitted"} ({
          jobCreate.httpStatus
        }): {jobCreate.response.jobRef}
      </p>
      <PreviewFacts facts={[
        { label: "Project", value: jobCreate.response.projectRef },
        { label: "Analysis kind", value: jobCreate.response.analysisKindRef },
        {
          label: "Specification fingerprint",
          value: jobCreate.response.specificationFingerprint
        }
      ]} />
    </div>
  );
}

function ProjectDiscoveryView({
  state,
  selectedProjectRef,
  disabled,
  onSelect,
  onLoadMore
}: {
  state: ProjectDiscoveryState;
  selectedProjectRef: ProjectRef | null;
  disabled: boolean;
  onSelect: (target: ProjectSelectionTarget) => void;
  onLoadMore: (page: ProjectPageTarget) => void;
}) {
  const projects =
    state.status === "idle" ? [] : state.projects;
  const page = projectPageTarget(state);
  const pageActionVisible = page !== undefined ||
    (state.status === "running" && state.loadingCursor !== undefined);
  const pageActionDisabled = disabled || page === undefined;
  const displayedProjects =
    selectedProjectRef !== null &&
    !projects.some((project) => project.projectRef === selectedProjectRef) &&
    state.status === "success" &&
    state.nextCursor !== null
      ? [...projects, { projectRef: selectedProjectRef }]
      : projects;
  if (state.status === "idle") {
    return null;
  }
  if (state.status !== "success" && state.status !== "running" && projects.length === 0) {
    return <p role="alert">{discoveryMessage(state, "Project discovery failed")}</p>;
  }
  if (state.status === "running" && projects.length === 0) {
    return <p role="status">Loading projects.</p>;
  }
  if (state.status === "success" && projects.length === 0) {
    return <p role="status">No projects are available for this credential.</p>;
  }
  return (
    <div className="scope-controls">
      {state.status !== "success" && state.status !== "running" ? (
        <>
          <p role="alert">{discoveryMessage(state, "Project discovery failed")}</p>
          {page === undefined ? null : (
            <button
              type="button"
              className="secondary-button"
              disabled={disabled}
              onClick={() => onLoadMore(page)}
            >
              Retry project page
            </button>
          )}
        </>
      ) : null}
      <div className="field">
        <select
          id="project-scope"
          aria-label="Project"
          value={selectedProjectRef ?? ""}
          disabled={disabled}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === "") {
              const target = projectSelectionTarget(state, null);
              if (target !== undefined) onSelect(target);
              return;
            }
            const selected = displayedProjects.find(
              (project) => project.projectRef === value
            );
            if (selected !== undefined) {
              const target = projectSelectionTarget(state, selected.projectRef);
              if (target !== undefined) onSelect(target);
            }
          }}
        >
          <option value="">Choose a project</option>
          {displayedProjects.map((project) => (
            <option key={project.projectRef} value={project.projectRef}>
              {project.projectRef}
            </option>
          ))}
        </select>
      </div>
      {pageActionVisible ? (
        <button
          type="button"
          className="secondary-button"
          onClick={() => {
            if (page !== undefined && !disabled) onLoadMore(page);
          }}
          disabled={pageActionDisabled}
          aria-busy={state.status === "running"}
        >
          Load more projects
        </button>
      ) : null}
    </div>
  );
}

function AnalysisKindDiscoveryView({
  state,
  selectedAnalysisKindRef,
  disabled,
  onSelect,
  onReload,
  onLoadMore
}: {
  state: AnalysisKindDiscoveryState;
  selectedAnalysisKindRef: AnalysisKindRef | null;
  disabled: boolean;
  onSelect: (target: AnalysisKindSelectionTarget) => void;
  onReload: () => void;
  onLoadMore: (page: AnalysisKindPageTarget) => void;
}) {
  const kinds =
    state.status === "idle"
      ? []
      : state.analysisKinds;
  const target = analysisKindPageTarget(state);
  const visibleCursor = target?.cursor ?? (
    state.status === "running" ? state.loadingCursor ?? null : null
  );
  const pageActionDisabled = disabled || target === undefined;
  const displayedKinds =
    selectedAnalysisKindRef !== null &&
    !kinds.some((kind) => kind.analysisKindRef === selectedAnalysisKindRef) &&
    state.status === "success" &&
    state.nextCursor !== null
      ? [
          ...kinds,
          { analysisKindRef: selectedAnalysisKindRef, name: selectedAnalysisKindRef }
        ]
      : kinds;
  if (state.status === "idle") {
    return (
      <div className="scope-controls">
        <button type="button" className="secondary-button" onClick={onReload} disabled={disabled}>
          Load analysis kinds
        </button>
      </div>
    );
  }
  if (state.status !== "success" && state.status !== "running" && kinds.length === 0) {
    return (
      <div className="scope-controls">
        <p role="alert">{discoveryMessage(state, "Analysis-kind discovery failed")}</p>
        <button type="button" className="secondary-button" onClick={onReload} disabled={disabled}>
          Retry analysis kinds
        </button>
      </div>
    );
  }
  if (state.status === "running" && kinds.length === 0) {
    return <p role="status">Loading analysis kinds.</p>;
  }
  if (state.status === "success" && kinds.length === 0) {
    return (
      <div className="scope-controls">
        <p role="status">No analysis kinds are available for this project.</p>
        <button type="button" className="secondary-button" onClick={onReload} disabled={disabled}>
          Refresh analysis kinds
        </button>
      </div>
    );
  }
  return (
    <div className="scope-controls">
      {state.status !== "success" && state.status !== "running" ? (
        <>
          <p role="alert">{discoveryMessage(state, "Analysis-kind discovery failed")}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => target === undefined ? onReload() : onLoadMore(target)}
            disabled={disabled}
          >
            Retry analysis kinds
          </button>
        </>
      ) : null}
      <div className="field">
        <select
          id="analysis-kind-scope"
          aria-label="Analysis kind"
          value={selectedAnalysisKindRef ?? ""}
          disabled={disabled}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === "") {
              const target = analysisKindSelectionTarget(state, null);
              if (target !== undefined) onSelect(target);
              return;
            }
            const selected = displayedKinds.find(
              (kind) => kind.analysisKindRef === value
            );
            if (selected !== undefined) {
              const target = analysisKindSelectionTarget(
                state,
                selected.analysisKindRef
              );
              if (target !== undefined) onSelect(target);
            }
          }}
        >
          <option value="">Choose an analysis kind</option>
          {displayedKinds.map((kind) => (
            <option key={kind.analysisKindRef} value={kind.analysisKindRef}>
              {kind.name} ({kind.analysisKindRef})
            </option>
          ))}
        </select>
      </div>
      {visibleCursor !== null ? (
        <button
          type="button"
          className="secondary-button"
          onClick={() => {
            if (state.status !== "running" && !disabled && target !== undefined) {
              onLoadMore(target);
            }
          }}
          disabled={pageActionDisabled}
          aria-busy={state.status === "running"}
        >
          Load more analysis kinds
        </button>
      ) : null}
    </div>
  );
}

function credentialCanSign(
  credential: ImportedSigningCredential | null,
  apiOrigin: string
): credential is ImportedSigningCredential {
  return credential !== null && !apiOrigin.startsWith("http://");
}

function jobCreateCommandLabel(
  workflow: JobCreateSigningWorkflow | JobCreateAwaitingWorkflow
): string {
  switch (workflow.resume.tag) {
    case "editing":
      return "Create job";
    case "rejected":
      return "Try same submission again";
    case "unconfirmed":
      return "Retry same submission";
  }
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

function jobCancellationAuthority({
  apiOrigin,
  credential,
  scope,
  selectedJob,
  cancellation,
  credentialImportOpen
}: {
  apiOrigin: string;
  credential: ImportedSigningCredential | null;
  scope: ProjectRequestScope | undefined;
  selectedJob: SelectedJobState;
  cancellation: JobCancellationState;
  credentialImportOpen: boolean;
}): JobCancellationAuthority {
  return Object.freeze({
    apiOrigin,
    actorRef: credential?.principalRef ?? null,
    scope,
    selectedJob,
    cancellation,
    credentialReady: credentialCanSign(credential, apiOrigin),
    credentialImportOpen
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
  analysisKinds
}: {
  workflow: JobCreateWorkflow;
  currentWorkflow: JobCreateWorkflow;
  credential: ImportedSigningCredential | null;
  credentialImportOpen: boolean;
  apiOrigin: string;
  projectLoading: boolean;
  scope: ProjectRequestScope | undefined;
  analysisKinds: AnalysisKindDiscoveryState;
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
  const kindTarget = workflow.draft.analysisKindRef === null
    ? undefined
    : analysisKindSelectionTarget(
        analysisKinds,
        workflow.draft.analysisKindRef
      );
  if (
    kindTarget === undefined ||
    admitAnalysisKindSelection(analysisKinds, scope, kindTarget) === undefined
  ) {
    return { status: "blocked", reason: "analysis-kind-required" };
  }
  return { status: "ready", credential, scope, workflow };
}

function jobCreateStartBlockedMessage(
  reason: Extract<JobCreateStartAdmission, { status: "blocked" }>["reason"]
): string {
  switch (reason) {
    case "credential-import":
      return "Finish or cancel credential import before creating a Job.";
    case "credential-required":
      return "Import a signing credential under an HTTPS API origin before creating a Job.";
    case "project-loading":
      return "Wait for Project loading to finish before creating a Job.";
    case "project-required":
      return "No project selected.";
    case "analysis-kind-required":
      return "No Analysis kind selected.";
    case "workflow-unavailable":
      return "Finish or resolve the current submission before creating another Job.";
  }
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

function JobLifecyclePanels({
  selectedJob,
  state,
  beginTarget,
  confirmationAllowed,
  retryBlock,
  currentApiOrigin,
  currentPrincipalRef,
  cancellationLifecycleCancelled,
  credentialImportOpen,
  onBegin,
  onKeep,
  onConfirm,
  onRetry,
  onCancelPreparation,
  onStopWaiting,
  onStopTracking,
  onDiscardReceiptRecovery,
  onResumeTracking,
  onDiscardRecovery
}: {
  selectedJob: SelectedJobState;
  state: JobCancellationState;
  beginTarget: JobCancellationTarget | undefined;
  confirmationAllowed: boolean;
  retryBlock: JobCancellationRetryBlock | null;
  currentApiOrigin: string;
  currentPrincipalRef: string | null;
  cancellationLifecycleCancelled: boolean;
  credentialImportOpen: boolean;
  onBegin: (target: JobCancellationTarget) => void;
  onKeep: () => void;
  onConfirm: () => void;
  onRetry: () => void;
  onCancelPreparation: () => void;
  onStopWaiting: () => void;
  onStopTracking: () => void;
  onDiscardReceiptRecovery: () => void;
  onResumeTracking: () => void;
  onDiscardRecovery: () => void;
}) {
  const selectedJobSnapshot = selectedJob?.snapshot ?? null;
  const selectedJobObservation = selectedJob?.observation ?? null;
  const panelGroupRef = useRef<HTMLDivElement>(null);
  const lifecyclePanelRef = useRef<HTMLElement>(null);
  const focusOwned = useFocusOwnership(panelGroupRef);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const nextActionRef = useRef<HTMLButtonElement>(null);
  const outcomeRef = useRef<HTMLDivElement>(null);
  const restoreCancelFocus = useRef(false);
  const previousStatus = useRef<JobCancellationState["status"] | null>(null);
  useEffect(() => {
    const priorStatus = previousStatus.current;
    previousStatus.current = state.status;
    if (priorStatus === state.status) return;
    if (!focusOwned.current) {
      restoreCancelFocus.current = false;
      return;
    }
    if (state.status === "confirming") {
      confirmButtonRef.current?.focus();
    } else if (
      state.status === "preparing" ||
      state.status === "running" ||
      state.status === "unconfirmed"
    ) {
      nextActionRef.current?.focus();
    } else if (state.status === "idle" && restoreCancelFocus.current) {
      restoreCancelFocus.current = false;
      cancelButtonRef.current?.focus();
    } else {
      outcomeRef.current?.focus();
    }
  }, [state.status]);
  const actorMatches = jobCancellationActorMatches(
    state,
    currentPrincipalRef
  );
  const stateAttempt = jobCancellationAttempt(state);
  const cancellationBlocksNewAttempt =
    !jobCancellationCanBeginConfirmation(state);
  const cancellationTargetsSelectedJob =
    stateAttempt !== undefined &&
    selectedJob !== undefined &&
    stateAttempt.apiOrigin === selectedJob.target.scope.apiOrigin &&
    stateAttempt.projectRef === selectedJob.target.scope.projectRef &&
    stateAttempt.jobRef === selectedJob.target.selection;
  return (
    <div ref={panelGroupRef} className="job-lifecycle-group">
      {selectedJobSnapshot === null ? null : (
        <section
          ref={lifecyclePanelRef}
          className="job-cancellation-panel"
          aria-label="Selected Job actions"
          tabIndex={-1}
        >
        {selectedJobObservation === "conflicted" ? (
          <p role="alert">
            This Job reference was returned with conflicting identity details.
            State-dependent actions remain unavailable; select another Job or refresh
            after the API data is corrected.
          </p>
        ) : null}
        {beginTarget !== undefined ? (
          <button
            type="button"
            className="secondary-button"
            onClick={() => onBegin(beginTarget)}
            ref={cancelButtonRef}
          >
            Cancel Job
          </button>
        ) : selectedJobSnapshot?.state === "submitted" &&
            selectedJobObservation !== "current" ? (
          <p role="status">
            {selectedJobObservation === "conflicted"
              ? "Cancellation is unavailable while Job identity details conflict."
              : "Refresh jobs before cancelling from previously loaded data."}
          </p>
        ) : selectedJobSnapshot?.state === "submitted" &&
            stateAttempt !== undefined &&
            cancellationBlocksNewAttempt ? (
          cancellationTargetsSelectedJob ? null : (
            <p role="status">
              Resolve the cancellation for <strong>{stateAttempt.jobRef}</strong>
              {" "}below before cancelling this Job.
            </p>
          )
        ) : selectedJobSnapshot?.state === "submitted" &&
            credentialImportOpen ? (
          <p role="status">
            Finish or cancel credential replacement before cancelling this Job.
          </p>
        ) : null}
        </section>
      )}

      {state.status !== "idle" || selectedJobSnapshot?.state === "cancelled" ? (
        <section
          className="job-cancellation-panel"
          aria-label="Cancellation attempt"
        >
          {state.status === "confirming" ? (
            <div
              className="workflow-actions"
              role="group"
              aria-describedby="job-cancellation-confirmation-description"
            >
              <p id="job-cancellation-confirmation-description">
                Cancellation is permanent. It prevents new productive provider
                work but does not stop a provider process already running or
                remove existing results.
              </p>
              <button
                type="button"
                className="primary-button"
                onClick={onConfirm}
                ref={confirmButtonRef}
                aria-label={`Confirm cancellation for ${state.intent.jobRef}`}
                disabled={!confirmationAllowed}
              >
                Confirm cancellation
              </button>
              {!confirmationAllowed ? (
                <p role="status">
                  Confirm only while the current credential is ready and this
                  submitted Job remains selected after a successful refresh.
                </p>
              ) : null}
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  restoreCancelFocus.current = true;
                  onKeep();
                }}
              >
                Keep Job
              </button>
            </div>
          ) : state.status === "preparing" ? (
            <div className="workflow-actions">
              <p role="status">
                {jobCancellationIsRetry(state)
                  ? `Preparing retry for ${state.jobRef}.`
                  : `Preparing cancellation for ${state.jobRef}.`}
              </p>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  restoreCancelFocus.current = true;
                  onCancelPreparation();
                }}
                ref={nextActionRef}
              >
                {jobCancellationIsRetry(state)
                  ? "Cancel retry preparation"
                  : "Cancel preparation"}
              </button>
            </div>
          ) : state.status === "running" ? (
            <div className="workflow-actions">
              <p role="status">Cancelling job.</p>
              <button
                type="button"
                className="secondary-button"
                onClick={onStopWaiting}
                ref={nextActionRef}
              >
                Stop waiting
              </button>
            </div>
          ) : state.status === "unconfirmed" ? (
            <div className="workflow-actions">
              <p role="alert">
                {cancellationLifecycleCancelled
                  ? "The API reports this Job as cancelled, but no valid cancellation receipt is available. Retry the same cancellation to recover a receipt, or discard receipt recovery."
                  : state.message}
              </p>
              <button
                type="button"
                className="primary-button"
                onClick={onRetry}
                ref={retryBlock === null ? nextActionRef : undefined}
                disabled={retryBlock !== null}
              >
                {cancellationLifecycleCancelled
                  ? "Retry to recover receipt"
                  : "Retry same cancellation"}
              </button>
              {retryBlock === "api-origin" ? (
                <p role="status">
                  Restore API origin <strong>{state.apiOrigin}</strong> before
                  retrying this request.
                </p>
              ) : null}
              {retryBlock === "actor" ? (
                <p role="status">
                  This cancellation was signed as <strong>{state.actorRef}</strong>.
                  Import a credential for that principal to retry it.
                </p>
              ) : null}
              {retryBlock === "project" ? (
                <p role="status">
                  Restore Project <strong>{state.projectRef}</strong> before
                  retrying this cancellation.
                </p>
              ) : null}
              {retryBlock === "credential-import" ? (
                <p role="status">
                  Finish or cancel credential replacement before retrying.
                </p>
              ) : null}
              {retryBlock === "credential-not-ready" ? (
                <p role="status">
                  Import the required signing credential under an HTTPS API
                  origin before retrying.
                </p>
              ) : null}
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  if (cancellationLifecycleCancelled) {
                    lifecyclePanelRef.current?.focus();
                    onDiscardReceiptRecovery();
                  } else {
                    onStopTracking();
                  }
                }}
                ref={retryBlock === null ? undefined : nextActionRef}
              >
                {cancellationLifecycleCancelled
                  ? "Discard receipt recovery"
                  : "Pause cancellation recovery"}
              </button>
              {cancellationLifecycleCancelled ? (
                <p role="status">
                  Discarding recovery clears the saved attempt. The Job remains
                  cancelled.
                </p>
              ) : null}
            </div>
          ) : state.status === "committed" ? (
            <div ref={outcomeRef} tabIndex={-1}>
              <details>
                <summary>Cancellation receipt</summary>
                <PreviewFacts facts={[
                  { label: "Actor", value: state.response.actorRef },
                  { label: "Operation", value: state.response.operationRef },
                  {
                    label: "Request fingerprint",
                    value: state.response.requestFingerprint
                  },
                  {
                    label: "Cancelled",
                    value: <>
                      <RelativeTime timestamp={state.response.cancelledAt} /> ({
                        formatTimestampForDisplay(state.response.cancelledAt)
                      })
                    </>
                  },
                  { label: "HTTP status", value: state.httpStatus }
                ]} />
              </details>
            </div>
          ) : state.status === "idle" && selectedJobSnapshot?.state === "cancelled" ? (
            <div ref={outcomeRef} tabIndex={-1}>
              <p role="status">
                This Job is cancelled, but a cancellation receipt is not available
                in this session.
              </p>
              <details>
                <summary>Cancellation receipt</summary>
                <PreviewFacts facts={[
                  { label: "Job", value: selectedJobSnapshot.jobRef }
                ]} />
              </details>
            </div>
          ) : state.status === "not-tracked" ? (
            <div ref={outcomeRef} tabIndex={-1}>
              <p role="alert">{state.message}</p>
              <button
                type="button"
                className="secondary-button"
                onClick={onResumeTracking}
                disabled={
                  state.apiOrigin !== currentApiOrigin ||
                  !actorMatches ||
                  credentialImportOpen
                }
              >
                Resume cancellation recovery
              </button>
              {state.apiOrigin !== currentApiOrigin ? (
                <p role="status">
                  Restore API origin <strong>{state.apiOrigin}</strong> to resume
                  this cancellation.
                </p>
              ) : null}
              {!actorMatches ? (
                <p role="status">
                  This cancellation was signed as <strong>{state.actorRef}</strong>.
                  Import a credential for that principal to resume it.
                </p>
              ) : null}
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  restoreCancelFocus.current = true;
                  lifecyclePanelRef.current?.focus();
                  onDiscardRecovery();
                }}
              >
                Discard cancellation recovery
              </button>
            </div>
          ) : state.status === "rejected" || state.status === "invalid" ? (
            <div ref={outcomeRef} tabIndex={-1}>
              <p role="alert">{state.message}</p>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function JobListResultView({
  jobList,
  selectedJobRef,
  selectionDisabled,
  onSelectJob,
  onLoadMore,
  onRetry
}: {
  jobList: JobListState;
  selectedJobRef: JobRef | null;
  selectionDisabled: boolean;
  onSelectJob: (target: JobSelectionTarget) => void;
  onLoadMore: (page: JobListPageTarget) => void;
  onRetry: () => void;
}) {
  if (jobList.status === "idle") {
    return null;
  }
  if (jobList.status === "running" && jobList.response === null) {
    return (
      <p role="status">
        Loading jobs.
      </p>
    );
  }
  const response: JobListSuccess | null =
    jobList.status === "success" || jobList.status === "running"
      ? jobList.response
      : "response" in jobList
        ? jobList.response ?? null
        : null;
  const failureMessage =
    jobList.status === "success" || jobList.status === "running"
      ? null
      : jobListMessage(jobList);
  const nextCursor =
    jobList.status === "success"
      ? jobList.response.nextCursor
      : jobList.status === "running" && jobList.loadingCursor !== undefined
        ? jobList.loadingCursor ?? null
        : null;
  const pageTarget = jobListPageTarget(jobList);
  const pageActionDisabled = pageTarget === undefined;

  return (
    <div className="job-list-result">
      {failureMessage !== null ? (
        <div>
          <p role="alert">{failureMessage}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              if (pageTarget === undefined) {
                onRetry();
                return;
              }
              onLoadMore(pageTarget);
            }}
          >
            {pageTarget?.kind === "continuation"
              ? "Retry loading more jobs"
              : "Retry jobs"}
          </button>
        </div>
      ) : null}
      <p role="status">
        {jobList.status === "running" && jobList.loadingCursor !== undefined
          ? `Loading more jobs. ${response?.jobs.length ?? 0} already loaded.`
          : jobList.status === "running"
            ? `Refreshing jobs. ${response?.jobs.length ?? 0} previously loaded job${response?.jobs.length === 1 ? " remains" : "s remain"} visible.`
            : failureMessage !== null &&
                response !== null &&
                pageTarget?.kind === "continuation"
              ? `The next page could not be loaded. ${response.jobs.length} job${response.jobs.length === 1 ? " remains" : "s remain"} visible.`
              : failureMessage !== null && response !== null
              ? `${response.jobs.length} previously loaded job${response.jobs.length === 1 ? " remains" : "s remain"} visible.`
              : response?.jobs.length === 0
                ? "No jobs."
                : `${response?.jobs.length ?? 0} job${response?.jobs.length === 1 ? "" : "s"}.`}
      </p>
      {response !== null && response.jobs.length > 0 ? (
        <ul
          role="radiogroup"
          aria-label="Select a Job"
        >
          {response.jobs.map((job) => (
            <li key={job.jobRef}>
              <label className="job-list-option">
                <input
                  type="radio"
                  name="selected-job"
                  checked={selectedJobRef === job.jobRef}
                  disabled={selectionDisabled}
                  aria-controls="selected-job-details"
                  onChange={() => {
                    const target = retainedJobSelectionTarget(jobList, job.jobRef);
                    if (target !== undefined) onSelectJob(target);
                  }}
                />
                <strong className="job-description">{job.description}</strong>
                <span>{job.jobRef}</span>
                <span>
                  Created <RelativeTime timestamp={job.createdAt} />; {job.analysisKindRef}; Job state: {jobStateLabel(job.state)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {nextCursor !== null ? (
        <button
          type="button"
          className="secondary-button"
          onClick={() => {
            if (pageTarget !== undefined) {
              onLoadMore(pageTarget);
            }
          }}
          disabled={pageActionDisabled}
          aria-busy={jobList.status === "running"}
        >
          Load more jobs
        </button>
      ) : null}
    </div>
  );
}

function JobDescriptionRecoveryPanel({
  state,
  canResume,
  onStopTracking,
  onResumeTracking,
  onDiscardRecovery
}: {
  state: JobDescriptionRecovery;
  canResume: boolean;
  onStopTracking: (candidate: JobDescriptionUnconfirmed) => void;
  onResumeTracking: (candidate: JobDescriptionNotTracked) => void;
  onDiscardRecovery: (candidate: JobDescriptionNotTracked) => void;
}) {
  return (
    <section className="selected-job-panel" aria-label="Description update recovery">
      <h3>Description update recovery</h3>
      <p role="status">{state.message}</p>
      <PreviewFacts facts={[
        { label: "Job", value: state.jobRef },
        { label: "Project", value: state.projectRef },
        { label: "Principal", value: state.actorRef },
        { label: "API origin", value: state.apiOrigin }
      ]} />
      <div className="workflow-actions">
        <JobDescriptionRecoveryAction
          state={state}
          canResume={canResume}
          onStopTracking={onStopTracking}
          onResumeTracking={onResumeTracking}
          onDiscardRecovery={onDiscardRecovery}
        />
      </div>
    </section>
  );
}

function JobDescriptionRecoveryAction({
  state,
  canResume,
  onStopTracking,
  onResumeTracking,
  onDiscardRecovery
}: {
  state: JobDescriptionRecovery;
  canResume: boolean;
  onStopTracking: (candidate: JobDescriptionUnconfirmed) => void;
  onResumeTracking: (candidate: JobDescriptionNotTracked) => void;
  onDiscardRecovery: (candidate: JobDescriptionNotTracked) => void;
}) {
  return state.status === "unconfirmed" ? (
    <button
      type="button"
      className="secondary-button"
      onClick={() => onStopTracking(state)}
    >
      Pause description recovery
    </button>
  ) : (
    <>
      <button
        type="button"
        className="secondary-button"
        disabled={!canResume}
        onClick={() => onResumeTracking(state)}
      >
        Resume description recovery
      </button>
      <button
        type="button"
        className="secondary-button"
        onClick={() => onDiscardRecovery(state)}
      >
        Discard description recovery
      </button>
    </>
  );
}

function SelectedJobDetails({
  selectedJob,
  readState,
  updateState,
  updateDisabled,
  onUpdate,
  onCancelPreparation,
  canResumeTracking,
  onStopTracking,
  onResumeTracking,
  onDiscardRecovery,
  onRead
}: {
  selectedJob: SelectedJob;
  readState: SelectedJobReadState;
  updateState: Exclude<
    JobDescriptionUpdateState,
    { status: "idle" }
  > | null;
  updateDisabled: boolean;
  onUpdate: (description: string) => void;
  onCancelPreparation: (
    candidate: JobDescriptionPreparing
  ) => void;
  canResumeTracking: boolean;
  onStopTracking: (candidate: JobDescriptionUnconfirmed) => void;
  onResumeTracking: (candidate: JobDescriptionNotTracked) => void;
  onDiscardRecovery: (candidate: JobDescriptionNotTracked) => void;
  onRead: () => void;
}) {
  const snapshot = selectedJob.snapshot;
  const relevantRead = readState.status !== "idle" &&
      sameJobSelectionTarget(readState.target, selectedJob.target)
    ? readState
    : null;
  const currentDescription = snapshot.description;
  const [editor, setEditor] = useState<{
    draft: string;
    editBase: string | null;
  }>(() => ({
    draft: currentDescription,
    editBase: null
  }));
  const { draft, editBase } = editor;
  useEffect(() => {
    setEditor((current) => {
      if (current.editBase === null) {
        return current.draft === currentDescription
          ? current
          : { draft: currentDescription, editBase: null };
      }
      return current.draft === currentDescription
        ? { draft: currentDescription, editBase: null }
        : current;
    });
  }, [currentDescription]);

  const relevantUpdate = updateState;
  const unconfirmed = relevantUpdate?.status === "unconfirmed"
    ? relevantUpdate
    : null;
  const notTracked = relevantUpdate?.status === "not-tracked"
    ? relevantUpdate
    : null;
  const recovery = unconfirmed ?? notTracked;
  const retryingSameDescription =
    unconfirmed !== null && draft === unconfirmed.description;
  const draftChanged = draft !== currentDescription;
  const remoteChanged = editBase !== null &&
    currentDescription !== editBase &&
    draftChanged;
  const preparing = relevantUpdate?.status === "preparing"
    ? relevantUpdate
    : null;
  const running = relevantUpdate?.status === "running";
  const busy = preparing !== null || running;
  const statusMessage = relevantUpdate === null
    ? ""
    : relevantUpdate.status === "preparing"
      ? "Preparing description update."
      : relevantUpdate.status === "running"
        ? "Saving description."
      : relevantUpdate.status === "unconfirmed"
        ? relevantUpdate.message
        : relevantUpdate.status === "not-tracked"
          ? relevantUpdate.message
          : relevantUpdate.status === "observed"
            ? relevantUpdate.message
            : relevantUpdate.status === "saved" &&
                draft === relevantUpdate.description
              ? "Description saved."
              : relevantUpdate.status === "invalid" &&
                  draft === relevantUpdate.attemptedDescription
                ? relevantUpdate.message
                : "";
  return (
    <section
      id="selected-job-details"
      className="selected-job-panel"
      aria-label="Selected Job details"
    >
      <h3>Selected job</h3>
      {selectedJob.observation === "retained" ? (
        <p className="message-warning" role="status">
          Showing details from the last successful refresh. Refresh jobs before
          acting on them.
        </p>
      ) : null}
      <div className="job-description-editor">
        <div className="preview-block">
          <textarea
            className="job-description-input"
            aria-label="Human description"
            value={draft}
            readOnly={busy}
            placeholder={JOB_DESCRIPTION_HINT}
            aria-describedby="job-description-status"
            onChange={(event) => {
              const nextDraft = event.currentTarget.value;
              setEditor((current) => ({
                draft: nextDraft,
                editBase: nextDraft === currentDescription
                  ? null
                  : current.editBase ?? currentDescription
              }));
            }}
          />
        </div>
        {remoteChanged ? (
          <p role="alert">
            The current description changed while you were editing. Your
            draft is preserved; reset it to use the newly loaded value.
          </p>
        ) : null}
        <div className="workflow-actions">
          <button
            type="button"
            className="primary-button"
            disabled={
              updateDisabled ||
              busy ||
              notTracked !== null ||
              !draftChanged ||
              (unconfirmed !== null && !retryingSameDescription)
            }
            aria-busy={busy}
            onClick={() => onUpdate(draft)}
          >
            {retryingSameDescription
              ? "Retry same description"
              : "Save description"}
          </button>
          {draftChanged && !busy ? (
            <button
              type="button"
              className="secondary-button"
              onClick={() => setEditor({
                draft: currentDescription,
                editBase: null
              })}
            >
              Reset draft
            </button>
          ) : null}
          {preparing !== null ? (
            <button
              type="button"
              className="secondary-button"
              onClick={() => onCancelPreparation(preparing)}
            >
              Cancel description preparation
            </button>
          ) : null}
          <span id="job-description-status" role="status">
            {unconfirmed !== null && !retryingSameDescription
              ? "Retry the unconfirmed value exactly, or refresh jobs before sending a different edit."
              : statusMessage}
          </span>
          {recovery !== null ? (
            <JobDescriptionRecoveryAction
              state={recovery}
              canResume={canResumeTracking}
              onStopTracking={onStopTracking}
              onResumeTracking={onResumeTracking}
              onDiscardRecovery={onDiscardRecovery}
            />
          ) : null}
        </div>
      </div>
      {selectedJob.observation === "conflicted" ? (
        <p className="message-error" role="alert">
          Analysis input is unavailable because this Job was returned with
          conflicting identity details.
        </p>
      ) : selectedJob.specification !== undefined ? (
        <div className="preview-block">
          <textarea
            className="job-analysis-input"
            readOnly
            aria-label="Selected Job analysis input"
            value={selectedJob.specification}
          />
        </div>
      ) : relevantRead?.status === "error" ? (
        <div className="workflow-actions">
          <p className="message-error" role="alert">{relevantRead.message}</p>
          <button type="button" className="secondary-button" onClick={onRead}>
            Try loading analysis input again
          </button>
        </div>
      ) : (
        <p className="message-hint" role="status">Loading analysis input.</p>
      )}
      <PreviewFacts facts={[
        { label: "Reference", value: snapshot.jobRef },
        { label: "State", value: jobStateLabel(snapshot.state) },
        {
          label: "Created",
          value: <>
            <RelativeTime timestamp={snapshot.createdAt} /> ({
              formatTimestampForDisplay(snapshot.createdAt)
            })
          </>
        },
        { label: "Project", value: snapshot.projectRef },
        { label: "Analysis kind", value: snapshot.analysisKindRef },
        { label: "Actor", value: snapshot.actorRef },
        { label: "Operation", value: snapshot.operationRef },
        { label: "Request fingerprint", value: snapshot.requestFingerprint },
        {
          label: "Specification fingerprint",
          value: snapshot.specificationFingerprint
        }
      ]} />
    </section>
  );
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
  actorRef: string;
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

function credentialImportStatus(
  credential: ImportedSigningCredential | null,
  persistence: CredentialPersistenceState
): string | undefined {
  if (credential === null && persistence.status === "checking") {
    return "Checking this browser for a remembered credential.";
  }
  return credential === null
    ? "Choose a JSON file or paste a credential."
    : undefined;
}

function credentialPersistenceLabel(
  persistence: CredentialPersistenceState
): string {
  switch (persistence.status) {
    case "checking":
      return "Credential ready. Checking browser storage.";
    case "saving":
      return "Credential ready. Saving in this browser.";
    case "keeping-session-only":
      return "Credential ready for this session. Removing the saved browser copy.";
    case "forgetting":
      return "Credential ready. Removing the saved browser copy.";
    case "remembered":
      return "Credential ready and saved in this browser.";
    case "remembered-other-origin":
      return "Credential ready for this session. A credential is saved for another API origin.";
    case "another-credential-remembered":
      return "Credential ready for this session. A different credential is saved in this browser.";
    case "error":
      return "Credential ready for this session. Browser storage status is unknown.";
    case "session-only":
      return "Credential ready for this session only.";
  }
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

function authenticationVerificationStateFromResult(
  result: AuthenticationVerificationResult,
  secrets: readonly string[] = []
): AuthenticationVerificationState {
  if (result.status === "network-error" || result.status === "timeout") {
    return {
      status: result.status,
      message: redactText(result.message, secrets)
    };
  }
  if (result.status === "malformed-response") {
    return {
      status: result.status,
      httpStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    };
  }
  if (result.status === "success") {
    return result;
  }
  if (result.status === "authentication-failure") {
    return {
      status: "authentication-failure",
      httpStatus: result.httpStatus,
      title: redactText(problemSummary(result.problem), secrets)
    };
  }
  return {
    status: "problem",
    httpStatus: result.httpStatus,
    title: redactText(problemSummary(result.problem), secrets)
  };
}

function developerSnapshotFromSignedRead<Owner extends ReadDeveloperOwner>(
  request: SignedRequestRun<Owner>,
  signed: SignedBodylessContext<"GET">,
  sensitiveQueryNames: readonly string[] = []
): DeveloperSnapshot<Owner> {
  return developerRequestSnapshot({
    owner: request.lease.owner,
    method: signed.signedRequest.method,
    url: signed.signedRequest.url,
    headers: signed.signedRequest.headers,
    secrets: signed.renderSecrets,
    sensitiveQueryNames
  });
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

function discoveryMessage(state: DiscoveryFailure, fallback: string): string {
  if ("title" in state) return `${fallback} (${state.httpStatus}): ${state.title}`;
  if (state.status === "response-too-large") return `${state.message} (${state.httpStatus})`;
  return state.message;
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

function authenticationVerificationMessage(
  verification: AuthenticationVerificationState
): string | undefined {
  switch (verification.status) {
    case "idle":
      return undefined;
    case "running":
      return "Verifying signed request.";
    case "invalid":
      return verification.message;
    case "success":
      // Include a green check‑mark to visually indicate success.
      return `✅ Signed verification request accepted (HTTP ${verification.httpStatus}).`;
    case "authentication-failure":
      return `Verification request rejected (HTTP ${verification.httpStatus}): ${verification.title}`;
    case "problem":
      return `Verification request failed (HTTP ${verification.httpStatus}): ${verification.title}`;
    case "malformed-response":
      return `Verification response did not match the API contract (HTTP ${verification.httpStatus}).`;
    case "network-error":
      return "Verification request failed before a response was received.";
    case "timeout":
      return "Verification request timed out before a response was received.";
  }
}

function jobListMessage(
  jobList: Exclude<
    JobListState,
    { status: "idle" | "running" | "success" }
  >
): string {
  switch (jobList.status) {
    case "invalid":
      return jobList.message;
    case "authentication-failure":
      return `Authentication failure (${jobList.httpStatus}): ${jobList.title}`;
    case "problem":
      return `Problem (${jobList.httpStatus}): ${jobList.title}`;
    case "malformed-success":
      return `Malformed job-list response (${jobList.httpStatus}): ${jobList.title}`;
    case "aggregation-conflict":
      return `Job-list conflict (${jobList.httpStatus}): ${jobList.title}`;
    case "network-error":
      return `Network error: ${jobList.message}`;
    case "timeout":
      return jobList.message;
    case "response-too-large":
      return `${jobList.message} (${jobList.httpStatus})`;
  }
}

function jobStateLabel(state: JobListItem["state"]): string {
  return state.charAt(0).toUpperCase() + state.slice(1);
}
