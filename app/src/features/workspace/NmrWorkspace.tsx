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

import {
  CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES,
  ClientSigningImportError,
  clientSigningDocumentFitsByteLimit,
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../auth/client-signing-credential";
import {
  browserRememberedSigningCredentialStore
} from "../../auth/remembered-signing-credential";
import { redactText } from "../../diagnostics/redaction";
import {
  buildRfc9421SigningMaterial,
  requireRfc9421SignedRequest,
  type Rfc9421SignedRequest,
  signRfc9421SigningMaterial
} from "../../auth/rfc9421-signing";
import {
  buildAuthenticationVerificationUrl,
  runAuthenticationVerification,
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
  JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
  JOB_LIST_MAX_ITEMS,
  PROJECT_LIST_MAX_ITEMS,
  requireJobCreateSpecification
} from "../../api/contract";
import {
  buildJobCancellationUrl,
  runJobCancellation
} from "../../api/job-cancellation";
import {
  acceptCancelledJobWithoutReceipt as acceptCancelledJobWithoutReceiptState,
  cancelJobCancellationPreparation as cancelJobCancellationPreparationState,
  dismissJobCancellationConfirmation,
  hasUnresolvedJobCancellationEvidence,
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
  createCredentialImportWorkflow,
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
  createJobCancellationRuntime,
  discardJobCancellationEvidence,
  recordJobCancellationHandoff,
  recordJobCancellationSettled,
  resetJobCancellationRuntimeForContext,
  reviseJobCancellationEvidence,
  stopWaitingForJobCancellationRuntime,
  transitionJobCancellationRuntime,
  unpinJobCancellationEvidence,
  type JobCancellationRuntimeState
} from "./job-cancellation-runtime";
import {
  buildJobCreateUrl,
  buildUnsignedJobCreateBody,
  runJobCreate,
  type JobCreateResult
} from "../../api/job-create";
import { createJobCreateOperationRef } from "../../api/job-create-operation-ref";
import {
  createJobRef,
  type JobRef
} from "../../api/job-ref";
import {
  JobDescriptionError,
  type JobDescription,
  requireJobDescription
} from "../../api/job-description";
import {
  buildJobDescriptionUpdateUrl,
  buildUnsignedJobDescriptionUpdateBody,
  runJobDescriptionUpdate,
  type JobDescriptionUpdateResult
} from "../../api/job-description-update";
import type { ProjectRef } from "../../api/project-ref";
import { RequestInputError } from "../../api/request-input-error";
import {
  buildJobListUrl,
  runJobList,
  type JobListItem,
  type JobListResult,
  type JobListSuccess
} from "../../api/job-list";
import {
  buildJobReadUrl,
  runJobRead,
  type JobReadResult
} from "../../api/job-read";
import {
  buildProjectListUrl,
  runProjectList,
  type ProjectListResult
} from "../../api/project-list";
import {
  buildAnalysisKindListUrl,
  runAnalysisKindList,
  type AnalysisKindListResult
} from "../../api/analysis-kind-list";
import {
  buildJobAnalysisResultListUrl,
  runJobAnalysisResultList,
  type JobAnalysisResultListResult
} from "../../api/job-analysis-result-list";
import {
  buildJobAnalysisResultReadUrl,
  runJobAnalysisResultRead,
  type JobAnalysisResultReadResult
} from "../../api/job-analysis-result-read";
import type { RuntimeConfig } from "../../config/runtime-config";
import {
  DEVELOPER_REQUEST_HISTORY_LIMIT,
  useDeveloperRequestLedger,
  type DeveloperRequestHistoryEntry,
  type DeveloperRequestRun
} from "../../diagnostics/developer-request-ledger";
import { verboseLog } from "../../diagnostics/verbose-log";
import {
  readVerboseLogging as readStoredVerboseLogging,
  writeVerboseLogging
} from "../../diagnostics/verbose-preference-storage";
import {
  problemSummary
} from "../../api/problem-response";
import { AnalysisResultsPanel } from "./AnalysisResultsPanel";
import { RelativeTime } from "../RelativeTime";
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
  type JobCreateIdentity,
  type JobCreateRetryDecision,
  type JobCreateSettledWorkflow,
  type JobCreateSigningWorkflow,
  type JobCreateUnconfirmedWorkflow,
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
  createJobCreateRuntime,
  endJobCreateBeforeHandoff,
  ensureJobCreateRuntimeIdentity,
  jobCreateContextChangeRetainsEvidence,
  reconcileJobCreateObservation,
  recordJobCreateHandoff,
  recordJobCreatePortFailureRuntime,
  recordJobCreateSettled,
  replaceJobCreateRuntime,
  resetJobCreateRuntimeForContext,
  reviseJobCreateEvidence,
  startJobCreateSigningRuntime,
  stopWaitingForJobCreateRuntime,
  type JobCreateRuntimeState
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
  selectJobSnapshot,
  type SelectedJob,
  type SelectedJobState
} from "./selected-job-state";
import { admitReadTarget, refreshTarget } from "./page-target";
import {
  admittedJobRequestScope,
  sameJobRequestScope,
  sameJobSelectionTarget,
  type JobRequestScope,
  type JobSelectionTarget
} from "./job-request-scope";
import {
  cancelJobDescriptionUpdatePreparation,
  failJobDescriptionUpdateBeforeHandoff,
  handOffJobDescriptionUpdate,
  jobDescriptionUpdateAuthorityMatches,
  jobDescriptionUpdateHasTabLocalRecovery,
  jobDescriptionUpdateLocksContext,
  observeJobDescriptionUpdate,
  prepareJobDescriptionUpdate,
  recordJobDescriptionUpdateRejection,
  recordJobDescriptionUpdateSuccess,
  recordUnconfirmedJobDescriptionUpdate,
  resumeTrackingJobDescriptionUpdate,
  stopTrackingJobDescriptionUpdate,
  type JobDescriptionUpdateAuthority,
  type JobDescriptionUpdateState
} from "./job-description-update-workflow";
import {
  createJobDescriptionUpdateRuntime,
  discardJobDescriptionUpdateRecoveryRuntime,
  endJobDescriptionUpdateBeforeHandoff,
  reconcileJobDescriptionUpdateObservation,
  recordJobDescriptionUpdateHandoff,
  recordJobDescriptionUpdateSettled,
  resetJobDescriptionUpdateRuntimeForContext,
  reviseJobDescriptionUpdateEvidence,
  transitionJobDescriptionUpdateRuntime,
  type JobDescriptionUpdateRuntimeState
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
  type MutationEvidenceLedger,
  type MutationTrace
} from "./mutation-evidence-ledger";
import {
  developerSnapshotFromJobCancellationResult,
  developerSnapshotFromJobCreateResult,
  developerSnapshotFromJobDescriptionUpdateResult,
  developerSnapshotFromReadFailure,
  developerSnapshotFromReadUpdate,
  developerSnapshotFromResult,
  developerSnapshotHeading,
  developerSnapshotText,
  freezeDeveloperSnapshot,
  developerRequestSnapshot,
  jobCreateRenderSecrets,
  jobListRenderSecrets,
  MUTATION_DEVELOPER_OWNERS,
  paginationRenderSecrets,
  type DeveloperSnapshot,
  type JobCancellationDeveloperSnapshot,
  type JobCreateDeveloperSnapshot,
  type JobDescriptionUpdateDeveloperSnapshot,
  type MutationDeveloperOwner,
  type MutationDeveloperSnapshot,
  type ReadDeveloperOwner,
  type ReadFailureContext
} from "./developer-request-evidence";

function soleItemWhenComplete<T>(
  items: readonly T[],
  complete: boolean
): T | undefined {
  return complete && items.length === 1 ? items[0] : undefined;
}

const SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE =
  "The selected Job was returned with conflicting identity details.";

const DEFAULT_WORKSPACE_PORTS = {
  importClientSigningJson,
  rememberedSigningCredentialStore: browserRememberedSigningCredentialStore,
  buildSigningMaterial: buildRfc9421SigningMaterial,
  signSigningMaterial: signRfc9421SigningMaterial,
  buildAuthenticationVerificationUrl,
  runAuthenticationVerification,
  buildJobCreateUrl,
  buildUnsignedJobCreateBody,
  runJobCreate,
  buildJobDescriptionUpdateUrl,
  buildUnsignedJobDescriptionUpdateBody,
  runJobDescriptionUpdate,
  buildJobCancellationUrl,
  runJobCancellation,
  buildJobListUrl,
  runJobList,
  buildJobReadUrl,
  runJobRead,
  buildProjectListUrl,
  runProjectList,
  buildAnalysisKindListUrl,
  runAnalysisKindList,
  buildJobAnalysisResultListUrl,
  runJobAnalysisResultList,
  buildJobAnalysisResultReadUrl,
  runJobAnalysisResultRead
};
type WorkspacePorts = Omit<
  typeof DEFAULT_WORKSPACE_PORTS,
  "buildSigningMaterial" | "signSigningMaterial"
> & {
  buildSigningMaterial: (
    input: Parameters<typeof buildRfc9421SigningMaterial>[0]
  ) => ReturnType<typeof buildRfc9421SigningMaterial>;
  signSigningMaterial: (
    credential: Parameters<typeof signRfc9421SigningMaterial>[0],
    material: Parameters<typeof signRfc9421SigningMaterial>[1]
  ) => ReturnType<typeof signRfc9421SigningMaterial>;
};

type NmrWorkspaceProps = {
  runtimeConfig: RuntimeConfig;
  workspacePorts?: Partial<WorkspacePorts>;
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
type JobDescriptionRecovery =
  | JobDescriptionUnconfirmed
  | JobDescriptionNotTracked;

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

function createJobSubmissionIdentity(): JobCreateIdentity {
  return {
    jobRef: createJobRef(),
    operationRef: createJobCreateOperationRef()
  };
}

type MutationDeveloperEvidence = MutationEvidenceLedger<
  MutationDeveloperOwner,
  MutationDeveloperSnapshot
>;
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

type SignedJsonBodyContext<Method extends "PATCH" | "POST"> = {
  signedRequest: Rfc9421SignedRequest<Method, string>;
  renderSecrets: string[];
};

type SignedJobCreateContext = SignedJsonBodyContext<"POST">;

type SigningMaterialContext = {
  material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>;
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
  const [rememberAfterImport, setRememberAfterImport] = useState(false);
  const {
    state: credentialImport,
    read: readCredentialImport,
    publish: publishCredentialImport
  } = usePublishedState<CredentialImportWorkflow>(
    createCredentialImportWorkflow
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
  const jobSelection = selectedJobState?.target;
  const {
    state: jobDescriptionUpdateRuntime,
    read: readJobDescriptionUpdateRuntime,
    revise: reviseJobDescriptionUpdateRuntime
  } = usePublishedState<
    JobDescriptionUpdateRuntimeState<JobDescriptionUpdateDeveloperSnapshot>
  >(createJobDescriptionUpdateRuntime);
  const jobDescriptionUpdate = jobDescriptionUpdateRuntime.workflow;
  function readJobDescriptionUpdate() {
    return readJobDescriptionUpdateRuntime().workflow;
  }
  function transitionJobDescriptionUpdate(workflow: JobDescriptionUpdateState) {
    reviseJobDescriptionUpdateRuntime((current) =>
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
      readSelectedJobState()?.target
    );
  }
  function readJobDescriptionUpdateAuthority(): JobDescriptionUpdateAuthority {
    return jobDescriptionUpdateAuthority(
      apiClientRef.current.origin,
      readCredentialContext().credential,
      readCurrentJobScope()
    );
  }
  const {
    state: jobCancellationRuntime,
    read: readJobCancellationRuntime,
    revise: reviseJobCancellationRuntime
  } = usePublishedState<
    JobCancellationRuntimeState<JobCancellationDeveloperSnapshot>
  >(createJobCancellationRuntime);
  const jobCancellation = jobCancellationRuntime.workflow;
  function readJobCancellation() {
    return readJobCancellationRuntime().workflow;
  }
  function publishJobCancellation(workflow: JobCancellationState) {
    reviseJobCancellationRuntime((current) =>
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
    state: jobCreateRuntime,
    read: readJobCreateRuntime,
    revise: reviseJobCreateRuntime
  } = usePublishedState<JobCreateRuntimeState<JobCreateDeveloperSnapshot>>(
    () => createJobCreateRuntime(createJobCreateWorkflow({
      identity: null,
      analysisKindRef: null,
      description: "",
      specification: ""
    }))
  );
  const jobCreate = jobCreateRuntime.workflow;
  function readJobCreate() {
    return readJobCreateRuntime().workflow;
  }
  function readSelectedAnalysisKindRef() {
    return jobCreateDraft(readJobCreate()).analysisKindRef;
  }
  function credentialChangeIsLocked(): boolean {
    return jobCreateLocksCredential(readJobCreate()) ||
      jobCancellationLocksCredential(readJobCancellation()) ||
      jobDescriptionUpdateLocksContext(readJobDescriptionUpdate()) ||
      credentialPersistence.busy;
  }
  const {
    state: jobCreateObservation,
    read: readJobCreateObservation,
    publish: publishJobCreateObservation
  } = usePublishedState<JobCreateObservationState>({ status: "idle" });
  const [signedRequestLifetimes] = useState(createRequestLifetimeRegistry);
  const {
    history: developerRequestHistory,
    focusedRequest: focusedDeveloperRequest,
    begin: beginDeveloperRequestRun,
    publish: publishDeveloperSnapshot,
    publishOrClear: publishDeveloperSnapshotOrClear,
    discardPending: discardPendingDeveloperRequest,
    revise: revisePublishedDeveloperSnapshot,
    readFocusedRequest: readFocusedDeveloperRequest,
    clearFocus: clearDeveloperRequestFocus,
    clearFocusWhen: clearDeveloperRequestFocusWhen
  } = useDeveloperRequestLedger<DeveloperSnapshot>();
  function beginSignedRequest<Owner extends SignedRequestOwner>(
    owner: Owner
  ): SignedRequestRun<Owner> {
    const request = Object.freeze({
      ...beginDeveloperRequestRun(owner),
      lease: signedRequestLifetimes.begin(owner)
    });
    request.lease.signal.addEventListener(
      "abort",
      () => discardPendingDeveloperRequest(request),
      { once: true }
    );
    return request;
  }
  function releaseSignedRequest(
    request: SignedRequestRun<SignedRequestOwner>
  ) {
    discardPendingDeveloperRequest(request);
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
              snapshot.owner === "job-description-update"
            ? "The GUI stopped waiting before the API confirmed whether this mutation was accepted."
            : "The GUI stopped waiting for this request."
        }
      });
      reviseStoppedMutationEvidence(stopped, request.requestRunId);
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
  function reviseStoppedMutationEvidence(
    snapshot: DeveloperSnapshot,
    mutationRunId: number
  ) {
    if (snapshot.owner === "job-create") {
      reviseJobCreateRuntime((current) => reviseJobCreateEvidence(
        current,
        mutationRunId,
        () => ({ ...snapshot, owner: "job-create" })
      ));
    } else if (snapshot.owner === "job-cancellation") {
      reviseJobCancellationRuntime((current) => reviseJobCancellationEvidence(
        current,
        mutationRunId,
        () => ({ ...snapshot, owner: "job-cancellation" })
      ));
    } else if (snapshot.owner === "job-description-update") {
      reviseJobDescriptionUpdateRuntime((current) =>
        reviseJobDescriptionUpdateEvidence(
          current,
          mutationRunId,
          () => ({ ...snapshot, owner: "job-description-update" })
        )
      );
    }
  }
  function publishPendingDeveloperSnapshot<Owner extends SignedRequestOwner>(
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
  function publishSignedRequestSnapshotOrClear<
    Owner extends SignedRequestOwner
  >(
    snapshot: DeveloperSnapshot<Owner> | null,
    request: SignedRequestRun<Owner>
  ) {
    publishDeveloperSnapshotOrClear(
      snapshot === null ? null : freezeDeveloperSnapshot(snapshot),
      request
    );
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
      publishPendingDeveloperSnapshot(requestSnapshot, request);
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
      verboseLog({
        enabled: readCurrentVerboseLogging(),
        label: lease.owner,
        headers: signed.signedRequest.headers,
        status: signedReadResultStatus(result)
      });
    } catch (error) {
      if (!requestIsCurrent()) return;
      fail(failureContext?.phase ?? "preparation", error);
      publishSignedRequestSnapshotOrClear(
        failureContext === null
          ? null
          : developerSnapshotFromReadFailure(failureContext),
        request
      );
    } finally {
      releaseSignedRequest(request);
    }
  }
  const mutationDeveloperEvidence: MutationDeveloperEvidence = {
    ...(jobCancellationRuntime.evidence === undefined
      ? {}
      : { "job-cancellation": jobCancellationRuntime.evidence }),
    ...(jobCreateRuntime.evidence === undefined
      ? {}
      : { "job-create": jobCreateRuntime.evidence }),
    ...(jobDescriptionUpdateRuntime.evidence === undefined
      ? {}
      : { "job-description-update": jobDescriptionUpdateRuntime.evidence })
  };
  const {
    state: verboseLogging,
    read: readCurrentVerboseLogging,
    publish: setVerboseLogging
  } = usePublishedState(readStoredVerboseLogging());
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
  // The latest clicked signed action owns the shared developer details panel;
  // individual result states are still guarded by their own generations.
  function recordCancellationHandoff(
    preparing: JobCancellationPreparing,
    running: JobCancellationRunning,
    snapshot: JobCancellationDeveloperSnapshot,
    request: SignedRequestRun<"job-cancellation">
  ): boolean {
    const next = reviseJobCancellationRuntime((current) =>
      recordJobCancellationHandoff(
        current,
        preparing,
        running,
        snapshot,
        request.requestRunId
      )
    );
    if (
      next.workflow !== running ||
      next.activeHandoffRunId !== request.requestRunId
    ) return false;
    publishSignedRequestSnapshot(snapshot, request);
    return true;
  }

  function recordCancellationSettled(
    running: JobCancellationRunning,
    outcome: JobCancellationSettled,
    snapshot: JobCancellationDeveloperSnapshot,
    request: SignedRequestRun<"job-cancellation">
  ): boolean {
    const next = reviseJobCancellationRuntime((current) =>
      recordJobCancellationSettled(
        current,
        running,
        outcome,
        snapshot,
        request.requestRunId
      )
    );
    if (
      next.workflow !== outcome ||
      next.evidence?.latest.mutationRunId !== request.requestRunId
    ) return false;
    publishSignedRequestSnapshot(snapshot, request);
    return true;
  }

  function discardCancellationEvidence(workflow?: JobCancellationState) {
    reviseJobCancellationRuntime((current) =>
      discardJobCancellationEvidence(
        workflow === undefined
          ? current
          : transitionJobCancellationRuntime(current, workflow)
      )
    );
    clearDeveloperRequestFocusWhen(
      (snapshot) => snapshot.owner === "job-cancellation"
    );
  }

  function unpinCancellationEvidence(workflow: JobCancellationState) {
    reviseJobCancellationRuntime((current) =>
      unpinJobCancellationEvidence(current, workflow)
    );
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
    const next = reviseJobCreateRuntime((current) =>
      startJobCreateSigningRuntime(current, signing)
    );
    return next.workflow === signing;
  }

  function endJobCreateSigningBeforeHandoff(
    signing: JobCreateSigningWorkflow,
    outcome: JobCreateWorkflow
  ) {
    reviseJobCreateRuntime((current) =>
      endJobCreateBeforeHandoff(current, signing, outcome)
    );
  }

  function changeJobCreateTracking(outcome: JobCreateWorkflow) {
    reviseJobCreateRuntime((current) =>
      changeJobCreateTrackingRuntime(current, outcome)
    );
  }

  function replaceJobCreateAndDiscardEvidence(
    replacement: JobCreateReplacement
  ) {
    reviseJobCreateRuntime((current) =>
      replaceJobCreateRuntime(
        resolveJobCreateReplacement(current.workflow, replacement)
      )
    );
    clearDeveloperRequestFocusWhen(
      (snapshot) => snapshot.owner === "job-create"
    );
  }

  function recordJobCreateHandoffRuntime(
    signing: JobCreateSigningWorkflow,
    awaiting: JobCreateAwaitingWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">
  ): boolean {
    const next = reviseJobCreateRuntime((current) =>
      recordJobCreateHandoff(
        current,
        signing,
        awaiting,
        snapshot,
        request.requestRunId
      )
    );
    if (
      next.workflow !== awaiting ||
      next.activeHandoffRunId !== request.requestRunId
    ) return false;
    publishSignedRequestSnapshot(snapshot, request);
    return true;
  }

  function recordJobCreatePortFailureAndDetails(
    awaiting: JobCreateAwaitingWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">,
    message: string
  ): boolean {
    const next = reviseJobCreateRuntime((current) =>
      recordJobCreatePortFailureRuntime(
        current,
        awaiting,
        request.requestRunId,
        snapshot,
        message
      )
    );
    if (
      next.workflow.tag !== "unconfirmed" ||
      next.evidence?.latest.mutationRunId !== request.requestRunId
    ) return false;
    publishSignedRequestSnapshot(snapshot, request);
    return true;
  }

  function recordJobCreateSettledAndDetails(
    awaiting: JobCreateAwaitingWorkflow,
    outcome: JobCreateSettledWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    request: SignedRequestRun<"job-create">
  ): boolean {
    const next = reviseJobCreateRuntime((current) =>
      recordJobCreateSettled(
        current,
        awaiting,
        outcome,
        request.requestRunId,
        snapshot
      )
    );
    if (
      next.workflow !== outcome ||
      next.evidence?.latest.mutationRunId !== request.requestRunId
    ) return false;
    publishSignedRequestSnapshot(snapshot, request);
    return true;
  }

  function stopWaitingForJobCreateAndReviseDetails(
    awaiting: JobCreateAwaitingWorkflow,
    stopped: JobCreateUnconfirmedWorkflow,
    revise: (snapshot: JobCreateDeveloperSnapshot) => JobCreateDeveloperSnapshot
  ) {
    const runtime = readJobCreateRuntime();
    if (
      runtime.workflow.tag !== "awaiting-confirmation" ||
      runtime.workflow !== awaiting
    ) return;
    const runId = runtime.activeHandoffRunId;
    if (runId === undefined) return;
    reviseJobCreateRuntime((current) =>
      stopWaitingForJobCreateRuntime(current, awaiting, stopped, revise)
    );
    revisePublishedDeveloperSnapshot(
      runId,
      "job-create",
      (snapshot) => revise({ ...snapshot, owner: "job-create" })
    );
  }

  const ports = useMemo<WorkspacePorts>(
    () => workspacePorts === undefined
      ? DEFAULT_WORKSPACE_PORTS
      : { ...DEFAULT_WORKSPACE_PORTS, ...workspacePorts },
    [workspacePorts]
  );

  function installCredential(imported: ImportedSigningCredential) {
    const credential = admitApiSigningCredential(imported);
    invalidateSignedResults("credential-change");
    reviseCredentialContext((current) => ({
      credential,
      revision: current.revision + 1
    }));
    reviseJobCreateRuntime((current) =>
      ensureJobCreateRuntimeIdentity(current, createJobSubmissionIdentity)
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
    const preserveCancellationEvidence =
      hasUnresolvedJobCancellationEvidence(readJobCancellation());
    const preserveJobCreateEvidence =
      jobCreateContextChangeRetainsEvidence(readJobCreate(), reason);
    signedRequestLifetimes.cancelAll();
    publishAuthenticationVerification({ status: "idle" });
    publishProjectDiscovery({ status: "idle" });
    publishAnalysisKindDiscovery({ status: "idle" });
    publishProjectSelection(undefined);
    publishJobList({ status: "idle" });
    publishSelectedJobState(undefined);
    publishSelectedJobRead({ status: "idle" });
    const nextDescriptionRuntime = reviseJobDescriptionUpdateRuntime((current) =>
      resetJobDescriptionUpdateRuntimeForContext(current, reason)
    );
    const preserveDescriptionEvidence =
      nextDescriptionRuntime.evidence?.unresolved !== undefined;
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    reviseJobCancellationRuntime((current) =>
      resetJobCancellationRuntimeForContext(current, reason)
    );
    publishJobCreateObservation({ status: "idle" });
    reviseJobCreateRuntime((current) =>
      resetJobCreateRuntimeForContext(
        current,
        reason,
        createJobSubmissionIdentity
      )
    );
    const focused = readFocusedDeveloperRequest();
    if (
      focused === undefined ||
      !(
        (focused.phase === "detailed" &&
          focused.snapshot.owner === "job-cancellation" &&
          preserveCancellationEvidence) ||
        (focused.phase === "detailed" &&
          focused.snapshot.owner === "job-create" && preserveJobCreateEvidence) ||
        (focused.phase === "detailed" &&
          focused.snapshot.owner === "job-description-update" &&
          preserveDescriptionEvidence)
      )
    ) {
      clearDeveloperRequestFocus();
    }
  }

  useEffect(() => {
    writeVerboseLogging(verboseLogging);
  }, [verboseLogging]);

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
    unpinCancellationEvidence(reconciled);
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
      jobDescriptionUpdateLocksContext(readJobDescriptionUpdate())
    ) {
      return;
    }
    const nextProjectRef = target.selection;
    signedRequestLifetimes.cancelMany([
      "job-list",
      "job-read",
      "job-description-update",
      "analysis-kind-list",
      "job-create",
      "result-list",
      "result-read"
    ]);
    publishJobList({ status: "idle" });
    publishSelectedJobState(undefined);
    publishSelectedJobRead({ status: "idle" });
    clearResolvedJobDescriptionUpdate();
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    publishJobCancellation(
      dismissJobCancellationConfirmation(readJobCancellation())
    );
    publishAnalysisKindDiscovery({ status: "idle" });
    clearDeveloperRequestFocusWhen(
      (snapshot) => [
        "analysis-kind-list",
        "job-list",
        "job-read",
        "job-description-update",
        "result-list",
        "result-read"
      ].includes(snapshot.owner)
    );
    publishProjectSelection(target);
    replaceJobCreateAndDiscardEvidence((current) =>
      editJobCreateDraft(
        current,
        { analysisKindRef: null },
        createJobSubmissionIdentity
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
    signedRequestLifetimes.cancel("job-create");
    replaceJobCreateAndDiscardEvidence((current) =>
      editJobCreateDraft(
        current,
        { analysisKindRef: nextAnalysisKindRef },
        createJobSubmissionIdentity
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
    replaceJobCreateAndDiscardEvidence((current) =>
      editJobCreateDraft(
        current,
        { specification },
        createJobSubmissionIdentity
      )
    );
  }

  function updateJobCreateDescription(description: string) {
    if (!jobCreateCanEdit(readJobCreate())) {
      return;
    }
    signedRequestLifetimes.cancel("job-create");
    replaceJobCreateAndDiscardEvidence((current) =>
      editJobCreateDraft(
        current,
        { description },
        createJobSubmissionIdentity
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
    replaceJobCreateAndDiscardEvidence(
      startNewJobCreate(candidate, createJobSubmissionIdentity())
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
      if (rememberAfterImport) {
        void credentialPersistence.remember(admitted);
      } else {
        void credentialPersistence.keepSessionOnly(admitted);
      }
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
    setRememberAfterImport(false);
    resetFileInput();
    focusAfterImportRef.current = "paste";
  }

  function rememberCurrentCredential() {
    const current = readCredentialContext().credential;
    if (
      current === null ||
      credentialChangeIsLocked() ||
      credentialPersistence.busy
    ) return;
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
      clearDeveloperRequestFocusWhen(
        (snapshot) => snapshot.owner === "authentication-verification"
      );
      return;
    }

    const credential = currentCredential.credential;
    publishAuthenticationVerification({ status: "running" });
    const request = beginSignedRequest("authentication-verification");
    await executeSignedRead({
      request,
      prepare: () => buildSignedBodylessContext<"GET">({
        credential,
        url: ports.buildAuthenticationVerificationUrl(currentApiClient),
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
        const url = ports.buildProjectListUrl(apiClientRef.current, {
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
        const url = ports.buildAnalysisKindListUrl(apiClientRef.current, {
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
        const url = ports.buildJobListUrl(apiClientRef.current, {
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
                freshJob.jobRef,
                freshJob.description
              );
              reviseJobDescriptionUpdateRuntime((current) =>
                reconcileJobDescriptionUpdateObservation(
                  current,
                  descriptionUpdate,
                  observedUpdate
                )
              );
            }
          }
          reviseJobCancellationRuntime((current) => {
            const workflow = current.workflow;
            const next = workflow.status === "confirming" &&
                  (freshJobs.some(
                    (job) =>
                      job.jobRef === workflow.intent.jobRef &&
                      job.state !== "submitted"
                  ) ||
                    (cursor === undefined &&
                      result.status === "success" &&
                      result.response.nextCursor === null &&
                      !freshJobs.some(
                        (job) => job.jobRef === workflow.intent.jobRef
                      )))
                ? dismissJobCancellationConfirmation(workflow)
                : workflow;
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
      (!jobDescriptionUpdateAuthorityMatches(
          retryAnchor,
          readJobDescriptionUpdateAuthority()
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
      const url = ports.buildJobDescriptionUpdateUrl(apiClientRef.current, {
        jobRef: scope.jobRef
      });
      const body = ports.buildUnsignedJobDescriptionUpdateBody({ description });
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
        reviseJobDescriptionUpdateRuntime((current) =>
          endJobDescriptionUpdateBeforeHandoff(
            current,
            preparing,
            failJobDescriptionUpdateBeforeHandoff(
              preparing,
              retryAnchor === null
                ? "Description update authority changed before request handoff. No request was sent."
                : "The retry authority changed before handoff, so no retry was sent."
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
      const handedOff = reviseJobDescriptionUpdateRuntime((current) =>
        recordJobDescriptionUpdateHandoff(
          current,
          preparing,
          running,
          requestSnapshot,
          request.requestRunId
        )
      );
      if (
        handedOff.workflow !== running ||
        handedOff.activeHandoffRunId !== request.requestRunId
      ) return;
      handoff = { workflow: running, snapshot: requestSnapshot };
      publishPendingDeveloperSnapshot(requestSnapshot, request);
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
      const settled = reviseJobDescriptionUpdateRuntime((current) =>
        recordJobDescriptionUpdateSettled(
          current,
          running,
          outcome,
          settledSnapshot,
          request.requestRunId
        )
      );
      if (
        settled.workflow !== outcome ||
        settled.evidence?.latest.mutationRunId !== request.requestRunId
      ) return;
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
      verboseLog({
        enabled: readCurrentVerboseLogging(),
        label: request.lease.owner,
        headers: signed.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(request.lease)) return;
      const currentHandoff = handoff;
      if (currentHandoff === null) {
        const message = safeSignedActionError(
          error,
          "Description update could not be prepared. No request was sent."
        );
        reviseJobDescriptionUpdateRuntime((current) =>
          endJobDescriptionUpdateBeforeHandoff(
            current,
            preparing,
            failJobDescriptionUpdateBeforeHandoff(preparing, message)
          )
        );
        publishSignedRequestSnapshotOrClear(null, request);
      } else {
        const message =
          "The description request was handed off, but its outcome is unconfirmed. Retry the same value.";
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
        const settled = reviseJobDescriptionUpdateRuntime((current) =>
          recordJobDescriptionUpdateSettled(
            current,
            currentHandoff.workflow,
            outcome,
            failedSnapshot,
            request.requestRunId
          )
        );
        if (settled.workflow === outcome) {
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
    reviseJobDescriptionUpdateRuntime((current) =>
      current.workflow === candidate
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
    reviseJobDescriptionUpdateRuntime((current) =>
      current.workflow === candidate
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
    const authority = readJobDescriptionUpdateAuthority();
    reviseJobDescriptionUpdateRuntime((current) =>
      current.workflow === candidate
        ? transitionJobDescriptionUpdateRuntime(
            current,
            resumeTrackingJobDescriptionUpdate(candidate, authority)
          )
        : current
    );
  }

  function discardDescriptionUpdateRecovery(
    candidate: JobDescriptionNotTracked
  ) {
    reviseJobDescriptionUpdateRuntime((current) =>
      discardJobDescriptionUpdateRecoveryRuntime(current, candidate)
    );
  }

  function applyJobSelection(next: SelectedJobState): boolean {
    if (jobDescriptionUpdateLocksContext(readJobDescriptionUpdate())) {
      return false;
    }
    const current = readSelectedJobState();
    if (current === undefined && next === undefined) return false;
    if (
      current !== undefined &&
      next !== undefined &&
      current.target.selection === next.target.selection &&
      sameProjectRequestScope(current.target.scope, next.target.scope)
    ) {
      convergeSelectedJobObservation(reselectJobSnapshot(current, next));
      return false;
    }
    signedRequestLifetimes.cancelMany([
      "job-read",
      "job-description-update",
      "result-list",
      "result-read"
    ]);
    publishSelectedJobState(next);
    publishSelectedJobRead({ status: "idle" });
    clearResolvedJobDescriptionUpdate();
    publishJobCancellation(
      dismissJobCancellationConfirmation(readJobCancellation())
    );
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    clearDeveloperRequestFocusWhen(
      (snapshot) =>
        snapshot.owner === "job-description-update" ||
        snapshot.owner === "result-list" ||
        snapshot.owner === "result-read"
    );
    return true;
  }

  /** Supersede stale detail work and refill detail absent from a newer snapshot. */
  function convergeSelectedJobObservation(next: SelectedJobState) {
    const current = readSelectedJobState();
    if (next === current) return;
    signedRequestLifetimes.cancel("job-read");
    publishSelectedJobRead({ status: "idle" });
    publishSelectedJobState(next);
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
        const url = ports.buildJobReadUrl(apiClientRef.current, {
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
        const admitted = selectJobRead(candidate.target.scope, result.response);
        if (admitted === undefined) {
          const message = "Job details did not match the selected project.";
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
        publishSelectedJobState(reconciled);
        publishSelectedJobRead({ status: "idle" });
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

  function beginJobCancellation(target: JobCancellationTarget) {
    const authority = readJobCancellationAuthority();
    const next = beginAdmittedJobCancellation(authority, target);
    if (next === undefined) return;
    discardCancellationEvidence(next);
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
    const retrying = jobCancellationIsRetry(preparing);
    if (!retrying) discardCancellationEvidence();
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
        "The signing principal changed before cancellation. Start again with the current credential.",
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
        "Cancellation scope changed before signing. Refresh Jobs and start again.",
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
      const url = ports.buildJobCancellationUrl(currentApiClient, preparing.jobRef);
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
          "Cancellation authority changed before request handoff. Refresh Jobs and start again.",
          "The earlier cancellation remains unconfirmed. Its retry was not handed off because signing authority changed."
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
      settleDeveloperRequestWhenAborted(requestSnapshot, request);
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
      verboseLog({
        enabled: readCurrentVerboseLogging(),
        label: request.lease.owner,
        headers: signed.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      if (handoff !== null) {
        const failed = recordJobCancellationPortFailure(handoff.workflow);
        const outcome = {
          kind: "client" as const,
          cause: "port-failure" as const,
          message:
            "The cancellation transport failed after request handoff; its outcome is unconfirmed."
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
      if (!retrying && handoff === null) {
        discardCancellationEvidence();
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
    const retrying = jobCancellationIsRetry(candidate);
    signedRequestLifetimes.cancel("job-cancellation");
    const cancelled = cancelJobCancellationPreparationState(candidate);
    if (!retrying) {
      discardCancellationEvidence(cancelled);
    } else {
      publishJobCancellation(cancelled);
    }
  }

  function stopWaitingForJobCancellation(candidate: JobCancellationState) {
    const runtime = readJobCancellationRuntime();
    if (candidate.status !== "running" || runtime.workflow !== candidate) return;
    signedRequestLifetimes.cancel("job-cancellation");
    const stopped = stopWaitingForJobCancellationState(candidate);
    const revise = (snapshot: JobCancellationDeveloperSnapshot) => ({
      ...snapshot,
      outcome: {
        kind: "client" as const,
        cause: "stopped-waiting" as const,
        message: "Stopped waiting for the Job-cancellation response."
      }
    });
    const requestRunId = runtime.activeHandoffRunId;
    const next = reviseJobCancellationRuntime((current) =>
      stopWaitingForJobCancellationRuntime(current, candidate, stopped, revise)
    );
    if (
      next.workflow !== stopped ||
      requestRunId === undefined
    ) return;
    revisePublishedDeveloperSnapshot(
      requestRunId,
      "job-cancellation",
      (snapshot) => revise({ ...snapshot, owner: "job-cancellation" })
    );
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
    unpinCancellationEvidence(accepted);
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
        const url = ports.buildJobAnalysisResultListUrl(currentApiClient, {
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
      resultSchemaId: item.resultSchemaId,
      resultFingerprint: item.resultFingerprint,
      resultByteLength: item.resultByteLength,
      createdAt: item.createdAt
    };
    await executeSignedRead({
      request,
      prepare: () => {
        const url = ports.buildJobAnalysisResultReadUrl(currentApiClient, {
          jobRef,
          analysisResultRef: item.analysisResultRef
        });
        return buildSignedBodylessContext<"GET">({
          credential,
          url,
          expectedApiOrigin: admitted.scope.apiOrigin,
          ports,
          scopeSecrets: [jobRef, item.analysisResultRef, item.resultFingerprint]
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
        projectRef: admission.scope.projectRef,
        ports
      });
    } catch (error) {
      replaceJobCreateAndDiscardEvidence((current) =>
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
        "Enter a valid HTTPS signing credential before creating a job."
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
          `Import a credential for ${signing.attempt.actorRef} before retrying this submission.`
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
      publishSignedRequestSnapshotOrClear(null, request);
      releaseSignedRequest(request);
      return;
    }
    settleDeveloperRequestWhenAborted(requestSnapshot, request);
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
        "The API did not confirm whether this job was accepted. Retry the same submission.";
      const failureSnapshot: JobCreateDeveloperSnapshot = {
        ...requestSnapshot,
        outcome: {
          kind: "client",
          cause: "port-failure",
          message:
            "The Job-create request was handed off, but the client port did not return an outcome."
        }
      };
      const recorded = recordJobCreatePortFailureAndDetails(
        awaiting,
        failureSnapshot,
        request,
        failureMessage
      );
      if (recorded) {
        verboseLog({
          enabled: readCurrentVerboseLogging(),
          label: request.lease.owner,
          headers: signedJobCreate.signedRequest.headers,
          status: "unconfirmed"
        });
      }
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
    if (nextJobCreate.tag === "committed") {
      const scope = readCurrentProjectScope();
      const snapshot = committedJobCreateSnapshot(nextJobCreate);
      if (
        scope !== undefined &&
        scope.projectRef === nextJobCreate.response.projectRef &&
        snapshot !== undefined
      ) {
        signedRequestLifetimes.cancel("job-list");
        publishJobList({ status: "idle" });
        selectJobAndLoadDetails(selectJobSnapshot(scope, snapshot));
      }
    }
    verboseLog({
      enabled: readCurrentVerboseLogging(),
      label: request.lease.owner,
      headers: signedJobCreate.signedRequest.headers,
      status: "httpStatus" in result ? result.httpStatus : result.status
    });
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
    clearDeveloperRequestFocusWhen(
      (snapshot) => snapshot.owner === "job-create-observation"
    );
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
        const url = ports.buildJobReadUrl(currentApiClient, {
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
        reviseJobCreateRuntime((current) =>
          reconcileJobCreateObservation(current, attempt, observed)
        );
        if (observed.tag === "observed") {
          const scope = readCurrentProjectScope();
          if (scope?.projectRef === observed.snapshot.projectRef) {
            selectJobAndLoadDetails(selectJobRead(scope, result.response));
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
    const revise = (snapshot: JobCreateDeveloperSnapshot) => ({
      ...snapshot,
      outcome: {
        kind: "client" as const,
        cause: "stopped-waiting" as const,
        message: jobCreateMessage(stopped)
      }
    });
    stopWaitingForJobCreateAndReviseDetails(candidate, stopped, revise);
    verboseLog({
      enabled: readCurrentVerboseLogging(),
      label: "job-create",
      status: "stopped-waiting"
    });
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
    const nextIdentity = createJobSubmissionIdentity();
    signedRequestLifetimes.cancel("job-create");
    cancelJobCreateObservation();
    replaceJobCreateAndDiscardEvidence(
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
  const credentialChangeLocked = credentialChangeIsLocked();
  const tabLocalMutationRecovery =
    jobCreateHasTabLocalRecovery(jobCreate) ||
    hasUnresolvedJobCancellationEvidence(jobCancellation) ||
    jobDescriptionUpdateHasTabLocalRecovery(jobDescriptionUpdate);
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
  const credentialRemembered = credentialPersistence.remembered;
  const credentialPersistenceBusy = credentialPersistence.busy;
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

  return (
    <section className="diagnostic-panel" aria-labelledby="app-title">
      <div className="diagnostic-main">
        <div>
          <p className="eyebrow">NMR API v1</p>
          <h1 id="app-title">NMR workspace</h1>
        </div>
        <form
          className="credential-form"
          aria-label="Credential"
          aria-busy={importing}
          onSubmit={(event) => event.preventDefault()}
        >
          <div
            className="credential-import-group"
            role="group"
            aria-label="Credential import"
            aria-describedby={
              importError === null
                ? "credential-trust credential-import-status"
                : "credential-trust credential-import-status credential-import-error"
            }
          >
            <p id="credential-trust" className="credential-trust-statement">
              Paste credential JSON to import it immediately, or choose a file.
              By default the private key stays only in this page's memory. If
              you choose to remember it, this browser stores the non-extractable
              signing key; the JSON and PEM are never stored or sent to the API.
            </p>
            <p
              id="credential-import-status"
              className="credential-status"
              role="status"
            >
              {credentialImportStatus(
                credential,
                credentialImport,
                credentialPersistence.state
              )}
            </p>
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
                      value={credentialJsonDraft}
                      onChange={handleCredentialJsonChange}
                      onPaste={handleCredentialJsonPaste}
                      disabled={importing || credentialChangeLocked}
                    />
                  </label>
                  <div className="credential-actions">
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={rememberAfterImport}
                        onChange={(event) =>
                          setRememberAfterImport(event.currentTarget.checked)
                        }
                        disabled={importing || credentialChangeLocked}
                      />
                      Remember this credential in this browser
                    </label>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={importCredentialJsonDraft}
                      disabled={
                        credentialChangeLocked ||
                        credentialImportDraftForSubmission(credentialImport) ===
                          undefined
                      }
                    >
                      {importing ? "Importing credential" : "Import typed JSON"}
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
            ) : (
              <fieldset className="credential-summary">
                <legend>Loaded credential</legend>
                <dl className="preview-facts">
                  <div>
                    <dt>Signing principal</dt>
                    <dd>{credential.principalRef}</dd>
                  </div>
                  <div>
                    <dt>Signing</dt>
                    <dd>{credentialPersistenceLabel(
                      credentialPersistence.state
                    )}</dd>
                  </div>
                </dl>
                <details>
                  <summary>Signing details</summary>
                  <dl className="preview-facts">
                    <div>
                      <dt>Credential ID</dt>
                      <dd>{credential.credentialId}</dd>
                    </div>
                    <div>
                      <dt>Public key fingerprint</dt>
                      <dd>{credential.publicKeyFingerprint}</dd>
                    </div>
                    {credential.ignoredDocumentKeys.length > 0 ? (
                      <div>
                        <dt>Ignored credential fields</dt>
                        <dd>{credential.ignoredDocumentKeys.join(", ")}</dd>
                      </div>
                    ) : null}
                  </dl>
                </details>
                <div className="credential-actions">
                  {!credentialRemembered ? (
                    <button
                      type="button"
                      className="primary-button"
                      onClick={rememberCurrentCredential}
                      disabled={
                        credentialChangeLocked || credentialPersistenceBusy
                      }
                    >
                      {credentialPersistence.state.status === "saving"
                        ? "Remembering credential"
                        : "Remember in this browser"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="secondary-button"
                    ref={replaceButtonRef}
                    onClick={beginCredentialImport}
                    disabled={credentialChangeLocked}
                    aria-describedby={
                      credentialChangeLocked ? "credential-change-lock" : undefined
                    }
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void forgetCredential()}
                    disabled={
                      credentialChangeLocked || credentialPersistenceBusy
                    }
                    aria-describedby={
                      credentialChangeLocked ? "credential-change-lock" : undefined
                    }
                  >
                    Forget
                  </button>
                </div>
                {credentialChangeLocked ? (
                  <p id="credential-change-lock" className="credential-status">
                    Finish or resolve the current signed mutation before
                    replacing this credential.
                  </p>
                ) : null}
                {canKeepCredentialSessionOnly ? (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => void credentialPersistence.keepSessionOnly(
                      credential
                    )}
                    disabled={credentialChangeLocked}
                  >
                    Keep session-only
                  </button>
                ) : null}
              </fieldset>
            )}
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
          </div>
        </form>
      </div>
      <ul className="state-list" aria-label="Workflow state">
        <li>
          <span>Credential</span>
          <strong>{credential === null ? "Not loaded" : "Loaded"}</strong>
        </li>
        <li>
          <span>Request signing</span>
          <strong role="status">
            {signingReadiness === "ready" ? "Ready" : "Unavailable"}
          </strong>
        </li>
        <li>
          <span>API origin</span>
          <strong>{apiClient.origin}</strong>
        </li>
        <li>
          <span>API authentication</span>
          <strong>{authenticationVerificationMessage(authenticationVerification)}</strong>
        </li>
      </ul>
      {tabLocalMutationRecovery ? (
        <p className="message-warning" role="alert">
          Exact retry details exist only in this tab. Reloading or closing it
          discards mutation recovery, even if you re-import the credential.
        </p>
      ) : null}
      <WorkspacePanel
        signingReadiness={signingReadiness}
        signingCredential={credential}
        currentPrincipalRef={credential?.principalRef ?? null}
        currentProjectScope={currentProjectScope}
        currentJobScope={currentJobScope}
        authenticationVerification={authenticationVerification}
        projectDiscovery={projectDiscovery}
        analysisKindDiscovery={analysisKindDiscovery}
        projectRef={projectRef}
        apiOrigin={apiClient.origin}
        jobList={jobList}
        selectedJobState={selectedJobState}
        selectedJobRead={selectedJobRead}
        jobDescriptionUpdate={jobDescriptionUpdate}
        jobCancellation={jobCancellation}
        jobCancellationTarget={cancellationTarget}
        jobCancellationConfirmable={cancellationConfirmable}
        cancellationRetryBlock={cancellationRetryBlock}
        analysisResults={analysisResults}
        analysisResultRead={analysisResultRead}
        jobCreateDraft={currentJobCreateDraft}
        jobCreate={jobCreate}
        jobCreateRetry={jobCreateRetry}
        jobCreateObservation={admittedJobCreateObservation}
        jobCreateObservationDecision={jobCreateObservationAdmission}
        credentialImportOpen={credentialImportOpen}
        verboseLogging={verboseLogging}
        developerRequestHistory={developerRequestHistory}
        focusedDeveloperRequest={focusedDeveloperRequest}
        mutationDeveloperEvidence={mutationDeveloperEvidence}
        onVerifyAuthentication={() => void verifyAuthentication()}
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
            discardCancellationEvidence({ status: "idle" });
          }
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
        onRunJobCreate={() => submitJobCreate(jobCreate)}
        onVerboseLoggingChange={setVerboseLogging}
      />
    </section>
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

function WorkspacePanel({
  signingReadiness,
  signingCredential,
  currentPrincipalRef,
  currentProjectScope,
  currentJobScope,
  authenticationVerification,
  projectDiscovery,
  analysisKindDiscovery,
  projectRef,
  apiOrigin,
  jobList,
  selectedJobState,
  selectedJobRead,
  jobDescriptionUpdate,
  jobCancellation,
  jobCancellationTarget,
  jobCancellationConfirmable,
  cancellationRetryBlock,
  analysisResults,
  analysisResultRead,
  jobCreateDraft,
  jobCreate,
  jobCreateRetry,
  jobCreateObservation,
  jobCreateObservationDecision,
  credentialImportOpen,
  verboseLogging,
  developerRequestHistory,
  focusedDeveloperRequest,
  mutationDeveloperEvidence,
  onVerifyAuthentication,
  onProjectRefChange,
  onAnalysisKindRefChange,
  onLoadProjects,
  onLoadMoreProjects,
  onLoadAnalysisKinds,
  onLoadMoreAnalysisKinds,
  onRunJobList,
  onLoadMoreJobs,
  onSelectJob,
  onReadSelectedJob,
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
  onRunJobCreate,
  onVerboseLoggingChange
}: {
  signingReadiness: SigningReadiness;
  signingCredential: ApiSigningCredential | null;
  currentPrincipalRef: string | null;
  currentProjectScope: ProjectRequestScope | undefined;
  currentJobScope: JobRequestScope | undefined;
  authenticationVerification: AuthenticationVerificationState;
  projectDiscovery: ProjectDiscoveryState;
  analysisKindDiscovery: AnalysisKindDiscoveryState;
  projectRef: ProjectRef | null;
  apiOrigin: string;
  jobList: JobListState;
  selectedJobState: SelectedJobState;
  selectedJobRead: SelectedJobReadState;
  jobDescriptionUpdate: JobDescriptionUpdateState;
  jobCancellation: JobCancellationState;
  jobCancellationTarget: JobCancellationTarget | undefined;
  jobCancellationConfirmable: boolean;
  cancellationRetryBlock: JobCancellationRetryBlock | null;
  analysisResults: AnalysisResultListState;
  analysisResultRead: AnalysisResultReadState;
  jobCreateDraft: JobCreateDraft;
  jobCreate: JobCreateWorkflow;
  jobCreateRetry: JobCreateRetryDecision;
  jobCreateObservation: JobCreateObservationState;
  jobCreateObservationDecision: JobCreateObservationDecision;
  credentialImportOpen: boolean;
  verboseLogging: boolean;
  developerRequestHistory: readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
  focusedDeveloperRequest: DeveloperRequestHistoryEntry<DeveloperSnapshot> | undefined;
  mutationDeveloperEvidence: MutationDeveloperEvidence;
  onVerifyAuthentication: () => void;
  onProjectRefChange: (target: ProjectSelectionTarget) => void;
  onAnalysisKindRefChange: (target: AnalysisKindSelectionTarget) => void;
  onLoadProjects: () => void;
  onLoadMoreProjects: (page: ProjectPageTarget) => void;
  onLoadAnalysisKinds: () => void;
  onLoadMoreAnalysisKinds: (page: AnalysisKindPageTarget) => void;
  onRunJobList: () => void;
  onLoadMoreJobs: (page: JobListPageTarget) => void;
  onSelectJob: (target: JobSelectionTarget) => void;
  onReadSelectedJob: () => void;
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
  onRunJobCreate: () => void;
  onVerboseLoggingChange: (enabled: boolean) => void;
}) {
  const currentDeveloperRequestRunId = focusedDeveloperRequest?.requestRunId;
  const visibleMutationEvidence = MUTATION_DEVELOPER_OWNERS.flatMap((owner) => {
    const record = mutationDeveloperEvidence[owner];
    if (record === undefined) return [];
    const visible: Array<{
      owner: MutationDeveloperOwner;
      kind: "unresolved" | "latest";
      trace: MutationTrace<MutationDeveloperSnapshot>;
    }> = [];
    if (
      record.unresolved !== undefined &&
      record.unresolved.mutationRunId !== currentDeveloperRequestRunId
    ) {
      visible.push({ owner, kind: "unresolved", trace: record.unresolved });
    }
    if (
      record.latest.mutationRunId !== currentDeveloperRequestRunId &&
      record.latest.mutationRunId !== record.unresolved?.mutationRunId
    ) {
      visible.push({ owner, kind: "latest", trace: record.latest });
    }
    return visible;
  });
  const earlierDeveloperRequests = developerRequestHistory.filter(
    (entry) => entry.requestRunId !== currentDeveloperRequestRunId
  );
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
      ? "Checking the preserved Job reference without resubmitting."
      : jobCreateObservationDecision.status === "blocked"
        ? jobCreateObservationBlockedMessage(jobCreateObservationDecision)
        : jobCreateObservation.status === "not-visible" ||
            jobCreateObservation.status === "failure"
          ? jobCreateObservation.message
          : "";
  const jobCreateStatusMessage =
    jobCreateRetry.status === "blocked"
      ? jobCreateRetryBlockedMessage(jobCreateRetry)
      : jobCreateMessage(jobCreate);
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
    return (
      <section className="preview-panel" aria-label="NMR workspace">
        <h2>Workspace</h2>
        <p>Signed requests require an HTTPS API origin.</p>
      </section>
    );
  }

  if (signingCredential === null) return null;

  const jobCreateDraftLocked = !jobCreateCanEdit(jobCreate);
  const projectScopeLocked =
    !jobCreateCanChangeScope(jobCreate) ||
    jobCancellationLocksProjectScope(jobCancellation) ||
    jobDescriptionUpdateLocksContext(jobDescriptionUpdate);
  const jobCreateProjectRef =
    jobCreate.tag === "editing" ? projectRef : jobCreate.attempt.projectRef;
  const frozenRecoveryProjectRef =
    (jobCreate.tag === "unconfirmed" || jobCreate.tag === "not-tracked") &&
    projectRef === null
      ? jobCreate.attempt.projectRef
      : null;
  const descriptionAuthority = jobDescriptionUpdateAuthority(
    apiOrigin,
    signingCredential,
    currentJobScope
  );
  const descriptionRecovery =
    jobDescriptionUpdate.status === "unconfirmed" ||
      jobDescriptionUpdate.status === "not-tracked"
      ? jobDescriptionUpdate
      : null;
  const canResumeDescriptionTracking =
    descriptionRecovery?.status === "not-tracked" &&
    jobDescriptionUpdateAuthorityMatches(
      descriptionRecovery,
      descriptionAuthority
    );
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
  const descriptionUpdateStart = jobDescriptionUpdateStartAdmission({
    credential: signingCredential,
    credentialImportOpen,
    scope: currentJobScope,
    selectedJob: selectedJobState,
    jobList,
    update: jobDescriptionUpdate
  });

  return (
    <section className="preview-panel" aria-label="NMR workspace">
      <h2>Workspace</h2>
      <dl className="preview-facts">
        <div>
          <dt>Signing principal</dt>
          <dd>{currentPrincipalRef}</dd>
        </div>
      </dl>
      <div className="workflow-actions">
        <button
          type="button"
          className="secondary-button"
          onClick={onVerifyAuthentication}
          disabled={authenticationVerification.status === "running"}
          aria-busy={authenticationVerification.status === "running"}
        >
          {authenticationVerification.status === "running"
            ? "Verifying authentication"
            : "Verify API authentication"}
        </button>
        <span>Optional; each operation authenticates its own signed request.</span>
        <span role="status">
          {authenticationVerificationMessage(authenticationVerification)}
        </span>
      </div>
      <section className="scope-panel" aria-label="Project scope">
        <div className="scope-heading">
          <div>
            <h3>Project scope</h3>
            <p>
              {frozenRecoveryProjectRef === null
                ? "Choose once; job discovery and submission use the same project."
                : "The unconfirmed submission keeps its original project while workspace scope is reset."}
            </p>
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
              {projectDiscovery.status === "running" &&
              projectDiscovery.loadingCursor === undefined
                ? "Loading projects"
                : "Load projects"}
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
          <dl className="preview-facts">
            <div>
              <dt>Submission being recovered</dt>
              <dd>{frozenRecoveryProjectRef}</dd>
            </div>
          </dl>
        )}
      </section>
      <section className="job-create-panel" aria-label="Create job">
        <h3>Create job</h3>
        <div className="job-create-controls">
          <details className="operation-ref-control">
            <summary>Advanced submission identity</summary>
            <label className="field" htmlFor="job-create-job-ref">
              <span>job_ref</span>
              <input
                id="job-create-job-ref"
                autoComplete="off"
                readOnly
                value={jobCreateDraft.identity?.jobRef ?? ""}
              />
            </label>
            <label className="field" htmlFor="job-create-operation-ref">
              <span>operation_ref</span>
              <input
                id="job-create-operation-ref"
                autoComplete="off"
                readOnly
                value={jobCreateDraft.identity?.operationRef ?? ""}
              />
            </label>
          </details>
          <dl className="preview-facts selected-scope-facts">
            <div><dt>Project</dt><dd>{jobCreateProjectRef || "Not selected"}</dd></div>
            <div><dt>Analysis kind</dt><dd>{jobCreateDraft.analysisKindRef ?? "Not selected"}</dd></div>
          </dl>
        </div>
        <label className="preview-block">
          <span>Job description</span>
          <textarea
            value={jobCreateDraft.description}
            readOnly={jobCreateDraftLocked}
            placeholder="Describe this Job for people who will find it later"
            onChange={(event) =>
              onJobCreateDescriptionChange(event.currentTarget.value)
            }
          />
        </label>
        <label className="preview-block">
          <span>Analysis input</span>
          <textarea
            ref={jobCreateEditingRef}
            value={jobCreateDraft.specification}
            readOnly={jobCreateDraftLocked}
            placeholder="Freeform provider input. Sent exactly as shown"
            onChange={(event) =>
              onJobCreateSpecificationChange(event.currentTarget.value)
            }
          />
        </label>
        <div className="workflow-actions" ref={jobCreateActionGroupRef}>
          {jobCreate.tag === "unconfirmed" ? (
            <JobCreateUnconfirmedRecovery
              statusMessage={jobCreateStatusMessage}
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
                {jobCreateObservation.status === "running"
                  ? "Checking whether the Job was created"
                  : "Check again"}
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
          ) : jobCreate.tag === "committed" || jobCreate.tag === "observed" ? (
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
                className="primary-button"
                disabled
                aria-busy="true"
              >
                {jobCreate.resume.tag === "editing"
                  ? "Preparing secure submission"
                  : "Preparing a safe retry"}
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
                className="primary-button"
                disabled
                aria-busy="true"
              >
                Waiting for API confirmation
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
              aria-describedby="job-create-admission-status"
            >
              Create job
            </AdmittedButton>
          )}
          {jobCreate.tag === "unconfirmed" ? null : (
            <span id="job-create-admission-status" role="status">
              {jobCreate.tag === "editing" && jobCreateStart.status === "blocked"
                ? jobCreateStartBlockedMessage(jobCreateStart.reason)
                : jobCreateStatusMessage}
            </span>
          )}
        </div>
        <JobCreateResultView jobCreate={jobCreate} />
      </section>
      <section className="job-list-panel" aria-label="Job list">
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
                  ? "Load projects and choose one to list jobs."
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
            {jobList.status === "running" &&
            jobList.loadingCursor === undefined
              ? "Listing jobs"
              : "List jobs"}
          </AdmittedButton>
        </div>
        <JobListResultView
          jobList={jobList}
          selectedJobRef={selectedJobRef}
          selectionDisabled={jobDescriptionUpdateLocksContext(
            jobDescriptionUpdate
          )}
          onSelectJob={onSelectJob}
          onLoadMore={onLoadMoreJobs}
          onRetry={onRunJobList}
        />
        {descriptionRecovery !== null &&
        descriptionRecovery.jobRef !== selectedJobRef ? (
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
            <h3>Selected Job details</h3>
            <p>Select a Job to inspect and manage it.</p>
          </section>
        ) : (
          <SelectedJobDetails
            key={selectedJobState.target.selection}
            selectedJob={selectedJobState}
            readState={selectedJobRead}
            updateState={jobDescriptionUpdate}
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
      </section>
      <AnalysisResultsPanel
        currentJobScope={currentJobScope}
        listState={analysisResults}
        readState={analysisResultRead}
        disabled={jobList.status === "running"}
        onRefresh={onRefreshResults}
        onLoadMore={onLoadMoreResults}
        onOpen={onOpenResult}
      />
      <details className="developer-panel">
        <summary>Developer details</summary>
        <div className="developer-panel-body">
          <div className="developer-panel-explanation">
            <p>
              This panel keeps redacted diagnostics for at most {DEVELOPER_REQUEST_HISTORY_LIMIT} request
              preparations and signed attempts in this tab, newest first. An entry appears when
              preparation starts; its redacted HTTP details appear after signing succeeds.
            </p>
            <p>
              Each JSON record identifies the GUI workflow, HTTP method, URL, and request headers.
              Known secrets, authorization, and signature values are redacted. When available, the
              outcome contains only an HTTP status and problem summary or a transport/client failure;
              request and response bodies are never included. Request ages update live; hover one for
              its exact start time. Reloading discards the history.
            </p>
            <p>
              Submission, description, or cancellation evidence may remain separately below when it is needed to
              explain or recover a mutation attempt; it does not represent another request.
            </p>
          </div>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={verboseLogging}
              onChange={(event) => onVerboseLoggingChange(event.currentTarget.checked)}
            />
            <span>Verbose console logging</span>
          </label>
          <p className="developer-logging-explanation">
            Verbose logging writes a smaller redacted workflow, header, and status record to the
            browser console for future requests.
          </p>
          <label className="preview-block">
            <span>
              Latest request and response details
              {focusedDeveloperRequest === undefined ? null : (
                <> · <RelativeTime timestamp={focusedDeveloperRequest.startedAt} /></>
              )}
            </span>
            <textarea
              readOnly
              aria-label="Request and response details"
              value={focusedDeveloperRequest?.phase === "pending"
                ? `${focusedDeveloperRequest.owner} · preparing request`
                : developerSnapshotText(
                    focusedDeveloperRequest?.phase === "detailed"
                      ? focusedDeveloperRequest.snapshot
                      : null
                  )}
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
                    {entry.phase === "pending"
                      ? `${entry.owner} · preparing request`
                      : developerSnapshotHeading(entry.snapshot)} ·{" "}
                    <RelativeTime timestamp={entry.startedAt} />
                  </span>
                  <textarea
                    readOnly
                    aria-label={`Earlier request and response details ${index + 1}`}
                    value={entry.phase === "pending"
                      ? "Request details are not available until signing completes."
                      : developerSnapshotText(entry.snapshot)}
                  />
                </label>
              ))}
            </div>
          </section>
          {visibleMutationEvidence.map(({ owner, kind, trace }) => (
            <label className="preview-block" key={`${owner}:${kind}`}>
              <span>
                {kind === "unresolved"
                  ? owner === "job-create"
                    ? "Unresolved Job submission evidence"
                    : owner === "job-description-update"
                      ? "Unresolved Job description evidence"
                      : "Unresolved Job cancellation evidence"
                  : owner === "job-create"
                    ? "Latest Job submission attempt details"
                    : owner === "job-description-update"
                      ? "Latest Job description attempt details"
                      : "Latest Job cancellation attempt details"}
              </span>
              <textarea
                readOnly
                value={developerSnapshotText(trace.snapshot)}
              />
            </label>
          ))}
        </div>
      </details>
    </section>
  );
}

function JobCreateResultView({ jobCreate }: { jobCreate: JobCreateWorkflow }) {
  if (jobCreate.tag === "observed") {
    return (
      <div className="job-create-result">
        <dl className="preview-facts">
          <div><dt>project_ref</dt><dd>{jobCreate.snapshot.projectRef}</dd></div>
          <div><dt>analysis_kind_ref</dt><dd>{jobCreate.snapshot.analysisKindRef}</dd></div>
          <div><dt>Job state</dt><dd>{jobStateLabel(jobCreate.snapshot.state)}</dd></div>
        </dl>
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
      <dl className="preview-facts">
        <div>
          <dt>project_ref</dt>
          <dd>{jobCreate.response.projectRef}</dd>
        </div>
        <div>
          <dt>analysis_kind_ref</dt>
          <dd>{jobCreate.response.analysisKindRef}</dd>
        </div>
        <div>
          <dt>specification fingerprint</dt>
          <dd>{jobCreate.response.specificationFingerprint}</dd>
        </div>
      </dl>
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
    return <p role="status">Load projects to choose a workspace.</p>;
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
      <label className="field" htmlFor="project-scope">
        <span className="field-heading">
          <span>Project</span>
          <span role="status">
            {state.status === "running" && state.loadingCursor !== undefined
              ? `Loading more projects; ${projects.length} visible.`
              : `${projects.length} project${projects.length === 1 ? "" : "s"} visible.`}
          </span>
        </span>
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
      </label>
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
          {state.status === "running" ? "Loading more projects" : "Load more projects"}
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
        <p role="status">Analysis kinds have not been loaded.</p>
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
      <label className="field" htmlFor="analysis-kind-scope">
        <span className="field-heading">
          <span>Analysis kind</span>
          <span role="status">
            {state.status === "running" && state.loadingCursor !== undefined
              ? `Loading more analysis kinds; ${kinds.length} visible.`
              : `${kinds.length} enabled analysis kind${kinds.length === 1 ? "" : "s"} visible.`}
          </span>
        </span>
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
      </label>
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
          {state.status === "running" ? "Loading more analysis kinds" : "Load more analysis kinds"}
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

function jobDescriptionUpdateAuthority(
  apiOrigin: string,
  credential: ImportedSigningCredential | null,
  scope: JobRequestScope | undefined
): JobDescriptionUpdateAuthority {
  return Object.freeze({
    apiOrigin,
    actorRef: credential?.principalRef ?? null,
    projectRef: scope?.projectRef ?? null,
    jobRef: scope?.jobRef ?? null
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
      return "Load projects and choose one before creating a Job.";
    case "analysis-kind-required":
      return "Choose an available Analysis kind before creating a Job.";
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
      <section
        ref={lifecyclePanelRef}
        className="job-cancellation-panel"
        aria-label="Selected Job actions"
        tabIndex={-1}
      >
        <h3>
          {selectedJobSnapshot === null
            ? "Selected Job actions"
            : `Actions for ${selectedJobSnapshot.jobRef}`}
        </h3>
        {selectedJobSnapshot === null ? (
          <p role="status">
            Choose a Job to inspect its lifecycle actions.
          </p>
        ) : null}
        {selectedJobObservation === "conflicted" ? (
          <p role="alert">
            This Job reference was returned with conflicting identity details.
            Lifecycle actions remain unavailable; select another Job or refresh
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
        ) : selectedJobSnapshot?.state === "cancelled" ? (
          <p role="status">This Job is cancelled.</p>
        ) : selectedJobSnapshot?.state === "submitted" &&
            selectedJobObservation !== "current" ? (
          <p role="status">
            {selectedJobObservation === "conflicted"
              ? "Cancellation is unavailable while Job identity details conflict."
              : "Refresh Jobs successfully before starting a cancellation from retained data."}
          </p>
        ) : selectedJobSnapshot?.state === "submitted" &&
            stateAttempt !== undefined &&
            cancellationBlocksNewAttempt ? (
          <p role="status">
            {cancellationTargetsSelectedJob
              ? "Cancellation controls for this Job are below."
              : <>
                  Resolve the cancellation for <strong>{stateAttempt.jobRef}</strong>
                  {" "}below before cancelling this Job.
                </>}
          </p>
        ) : selectedJobSnapshot?.state === "submitted" &&
            credentialImportOpen ? (
          <p role="status">
            Finish or cancel credential replacement before cancelling this Job.
          </p>
        ) : null}
      </section>

      {state.status !== "idle" ? (
        <section
          className="job-cancellation-panel"
          aria-label="Cancellation attempt"
        >
          <h3 id="job-cancellation-activity-title">
            Cancellation for {stateAttempt?.jobRef}
          </h3>

          {state.status === "confirming" ? (
            <div
              className="workflow-actions"
              role="group"
              aria-labelledby="job-cancellation-activity-title"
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
                  submitted Job remains selected in a fresh Job list.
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
                  ? `Preparing a safe retry for ${state.jobRef}.`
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
              <p role="status">Waiting for the cancellation response.</p>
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
                  : "Stop tracking cancellation"}
              </button>
              {cancellationLifecycleCancelled ? (
                <p role="status">
                  Discarding recovery clears the retained attempt; the Job
                  remains cancelled.
                </p>
              ) : null}
            </div>
          ) : state.status === "committed" ? (
            <div ref={outcomeRef} tabIndex={-1}>
              <p role="status">
                {state.response.replayed
                  ? "Cancellation already recorded."
                  : "Job cancelled."}{" "}
                The API will not admit new productive provider work for this Job.
              </p>
              <p>
                Cancelled <RelativeTime timestamp={state.response.cancelledAt} />
              </p>
              <details>
                <summary>Cancellation receipt</summary>
                <dl className="preview-facts">
                  <div><dt>Actor</dt><dd>{state.response.actorRef}</dd></div>
                  <div><dt>Operation</dt><dd>{state.response.operationRef}</dd></div>
                  <div><dt>Request fingerprint</dt><dd>{state.response.requestFingerprint}</dd></div>
                  <div><dt>HTTP status</dt><dd>{state.httpStatus}</dd></div>
                </dl>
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
                Resume same cancellation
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
    return (
      <p role="status">
        Job list not run.
      </p>
    );
  }
  if (jobList.status === "running" && jobList.response === null) {
    return (
      <p role="status">
        Listing jobs.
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
          ? `Loading more Jobs; ${response?.jobs.length ?? 0} shown.`
          : jobList.status === "running"
            ? `Refreshing Jobs; ${response?.jobs.length ?? 0} already shown.`
            : failureMessage !== null &&
                response !== null &&
                pageTarget?.kind === "continuation"
              ? `${response.jobs.length} Job${response.jobs.length === 1 ? "" : "s"} shown; the next page has not loaded.`
              : failureMessage !== null && response !== null
              ? `Refresh failed; ${response.jobs.length} previously loaded Job${response.jobs.length === 1 ? "" : "s"} shown.`
              : `${response?.jobs.length ?? 0} Job${response?.jobs.length === 1 ? "" : "s"} shown.`}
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
                  Created <RelativeTime timestamp={job.createdAt} />; {job.analysisKindRef}; Status: {jobStateLabel(job.state)}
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
          {jobList.status === "running" ? "Loading more jobs" : "Load more jobs"}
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
      <dl className="preview-facts">
        <div><dt>Job reference</dt><dd>{state.jobRef}</dd></div>
        <div><dt>Project reference</dt><dd>{state.projectRef}</dd></div>
        <div><dt>Signing principal</dt><dd>{state.actorRef}</dd></div>
        <div><dt>API origin</dt><dd>{state.apiOrigin}</dd></div>
      </dl>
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
      Stop tracking description update
    </button>
  ) : (
    <>
      <button
        type="button"
        className="secondary-button"
        disabled={!canResume}
        onClick={() => onResumeTracking(state)}
      >
        Resume tracking description update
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
  updateState: JobDescriptionUpdateState;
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
  const selectedJobRef = selectedJob.target.selection;
  const snapshot = selectedJob.snapshot;
  const relevantRead = readState.status !== "idle" &&
      sameJobSelectionTarget(readState.target, selectedJob.target)
    ? readState
    : null;
  const currentDescription = snapshot.description;
  const [draft, setDraft] = useState<string>(currentDescription);
  const [submittedDraft, setSubmittedDraft] = useState<string | null>(null);
  const [changedRemotely, setChangedRemotely] = useState(false);
  const baselineRef = useRef(currentDescription);
  useEffect(() => {
    const previousBaseline = baselineRef.current;
    const draftWasDirty = draft !== previousBaseline;
    if (draftWasDirty && currentDescription !== previousBaseline) {
      setChangedRemotely(currentDescription !== draft);
    } else if (!draftWasDirty) {
      setDraft(currentDescription);
      setChangedRemotely(false);
    }
    baselineRef.current = currentDescription;
  }, [currentDescription]);

  const relevantUpdate = updateState.status !== "idle" &&
      updateState.jobRef === selectedJobRef
    ? updateState
    : null;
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
              : relevantUpdate.status === "invalid" && draft === submittedDraft
                ? relevantUpdate.message
                : "";
  return (
    <section
      id="selected-job-details"
      className="selected-job-panel"
      aria-label="Selected Job details"
    >
      <h3>Selected Job details</h3>
      {selectedJob.observation === "retained" ? (
        <p className="message-warning" role="status">
          These details come from the previous successful Job list. Refresh
          Jobs to confirm the current state.
        </p>
      ) : null}
      {selectedJob.observation === "conflicted" ? (
        <p className="message-error" role="alert">
          Analysis input is unavailable because this Job was returned with
          conflicting identity details.
        </p>
      ) : selectedJob.specification !== undefined ? (
        <label className="preview-block">
          <span>Analysis input</span>
          <textarea
            readOnly
            aria-label="Selected Job analysis input"
            value={selectedJob.specification}
          />
        </label>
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
      <div className="job-description-editor">
            <label className="preview-block">
              <span>Human description</span>
              <textarea
                value={draft}
                readOnly={busy}
                aria-describedby="job-description-guidance job-description-status"
                onChange={(event) => setDraft(event.currentTarget.value)}
              />
            </label>
            <p id="job-description-guidance">
              A current human-facing label for this Job; changing it does not
              change the analysis.
            </p>
            {changedRemotely ? (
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
                onClick={() => {
                  setSubmittedDraft(draft);
                  onUpdate(draft);
                }}
              >
                {preparing !== null
                  ? "Preparing description update"
                  : running
                    ? "Saving description"
                  : retryingSameDescription
                    ? "Retry same description"
                    : "Save description"}
              </button>
              {draftChanged && !busy ? (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setDraft(currentDescription);
                    setChangedRemotely(false);
                  }}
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
                  ? "Retry the unconfirmed value exactly, or refresh Jobs before sending a different edit."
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
      <dl className="preview-facts">
            <div><dt>Job reference</dt><dd>{snapshot.jobRef}</dd></div>
            <div><dt>Status</dt><dd>{jobStateLabel(snapshot.state)}</dd></div>
            <div>
              <dt>Created</dt>
              <dd>
                <RelativeTime timestamp={snapshot.createdAt} /> ({snapshot.createdAt})
              </dd>
            </div>
            <div><dt>Project reference</dt><dd>{snapshot.projectRef}</dd></div>
            <div><dt>Analysis kind</dt><dd>{snapshot.analysisKindRef}</dd></div>
            <div><dt>Actor</dt><dd>{snapshot.actorRef}</dd></div>
            <div><dt>Operation reference</dt><dd>{snapshot.operationRef}</dd></div>
            <div><dt>Request fingerprint</dt><dd>{snapshot.requestFingerprint}</dd></div>
            <div>
              <dt>Specification fingerprint</dt>
              <dd>{snapshot.specificationFingerprint}</dd>
            </div>
      </dl>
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
  projectRef,
  ports
}: {
  actorRef: string;
  apiClient: ReturnType<typeof createApiClient>;
  draft: JobCreateDraft;
  projectRef: ProjectRef;
  ports: WorkspacePorts;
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
  const body = ports.buildUnsignedJobCreateBody({
    jobRef,
    operationRef,
    projectRef,
    analysisKindRef: draft.analysisKindRef,
    description,
    specification
  });
  const url = ports.buildJobCreateUrl(apiClient);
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

async function buildSignedJsonBodyContext<Method extends "PATCH" | "POST">({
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
  workflow: CredentialImportWorkflow,
  persistence: CredentialPersistenceState
): string {
  if (credential === null && persistence.status === "checking") {
    return "Checking this browser for a remembered credential.";
  }
  if (workflow.status === "importing") {
    return "Importing credential.";
  }
  if (workflow.status === "editing" && workflow.error !== undefined) {
    return "Credential import failed.";
  }
  if (credential !== null && workflow.status === "closed") {
    return "Credential loaded.";
  }
  return "Choose a JSON file or paste a credential.";
}

function credentialPersistenceLabel(
  persistence: CredentialPersistenceState
): string {
  switch (persistence.status) {
    case "checking":
      return "Ed25519 ready / checking browser retention";
    case "saving":
      return "Ed25519 ready / remembering in this browser";
    case "forgetting":
      return "Ed25519 ready / removing the browser copy";
    case "remembered":
      return "Ed25519 ready / remembered in this browser";
    case "remembered-other-origin":
      return "Ed25519 ready / remembered for another API origin";
    case "another-credential-remembered":
      return "Ed25519 ready / another credential is remembered in this browser";
    case "error":
      return "Ed25519 ready / browser retention unknown";
    case "session-only":
      return "Ed25519 ready / this session only";
  }
}

function safeSignedActionError(error: unknown, fallback: string): string {
  return error instanceof RequestInputError ? error.message : fallback;
}

function signedReadResultStatus(result: { status: string }): string | number {
  return "httpStatus" in result && typeof result.httpStatus === "number"
    ? result.httpStatus
    : result.status;
}

function safeJobCreateActionError(error: unknown): string {
  return safeSignedActionError(error, "Job create could not be signed.");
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
    ProjectListResult | AnalysisKindListResult | JobListResult,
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
    JobReadResult | JobAnalysisResultListResult | JobAnalysisResultReadResult,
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
): string {
  switch (verification.status) {
    case "idle":
      return "Not run";
    case "running":
      return "Verifying authentication";
    case "invalid":
      return verification.message;
    case "success":
      return `API authenticated the signed request (${verification.httpStatus})`;
    case "authentication-failure":
      return `Authentication failed (${verification.httpStatus}): ${verification.title}`;
    case "problem":
      return `Problem (${verification.httpStatus}): ${verification.title}`;
    case "malformed-response":
      return `${verification.message} (${verification.httpStatus})`;
    case "network-error":
      return `Network error: ${verification.message}`;
    case "timeout":
      return verification.message;
  }
}

function jobListMessage(jobList: Exclude<JobListState, { status: "success" }>): string {
  switch (jobList.status) {
    case "idle":
      return "Job list not run";
    case "running":
      return "Listing jobs";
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
  return state === "submitted" ? "Submitted" : "Cancelled";
}
