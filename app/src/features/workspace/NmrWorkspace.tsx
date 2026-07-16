import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import type { ChangeEvent } from "react";

import {
  ClientSigningImportError,
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../auth/client-signing-credential";
import { redactHeaderPreview, redactText } from "../../auth/redaction";
import {
  buildRfc9421SigningMaterial,
  signRfc9421SigningMaterial
} from "../../auth/rfc9421-signing";
import {
  buildAuthenticationVerificationUrl,
  runAuthenticationVerification,
  type AuthenticationVerificationResult
} from "../../api/authentication-verification";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import { createApiClient } from "../../api/client";
import { assertSignedRequestApiOrigin } from "../../api/signed-fetch-transport";
import {
  ANALYSIS_KIND_LIST_MAX_ITEMS,
  encodeQueryComponent,
  JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
  JOB_LIST_MAX_ITEMS,
  getJobSpecificationMaxDepth,
  parseJobSpecificationJson,
  PROJECT_LIST_MAX_ITEMS
} from "../../api/contract";
import {
  serializeJsonIntegerTreeInPropertyOrder,
  type JsonIntegerTree
} from "../../api/json-integer-tree";
import {
  buildJobCancellationUrl,
  runJobCancellation,
  type JobCancellationResult
} from "../../api/job-cancellation";
import {
  acceptCancelledJobWithoutReceipt as acceptCancelledJobWithoutReceiptState,
  cancelJobCancellationPreparation as cancelJobCancellationPreparationState,
  dismissJobCancellationConfirmation,
  hasUnresolvedJobCancellationEvidence,
  jobCancellationAttempt,
  jobCancellationActorMatches,
  jobCancellationIsRetry,
  jobCancellationLifecycleIsCancelled,
  jobCancellationLocksCredential,
  jobCancellationRetryBlock,
  markJobCancellationRunning,
  prepareJobCancellation,
  recordJobCancellationPortFailure,
  recordJobCancellationPreparationFailure,
  recordJobCancellationResult,
  reconcileStoppedJobCancellation,
  resetJobCancellationForContextChange,
  resumeTrackingJobCancellation as resumeTrackingJobCancellationState,
  stopTrackingJobCancellation as stopTrackingJobCancellationState,
  stopWaitingForJobCancellation as stopWaitingForJobCancellationState,
  type JobCancellationPreparing,
  type JobCancellationObservation,
  type JobCancellationRunning,
  type JobCancellationRetryBlock,
  type JobCancellationState
} from "./job-cancellation-workflow";
import {
  beginAdmittedJobCancellation,
  jobCancellationTarget,
  prepareCurrentJobCancellation,
  type JobCancellationAuthority,
  type JobCancellationTarget
} from "./job-cancellation-admission";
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
import type {
  AnalysisKindListCursorToken,
  AnalysisResultListCursorToken,
  JobListCursorToken,
  ProjectListCursorToken
} from "../../api/list-cursor-token";
import type { ResourceRef } from "../../api/resource-ref";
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
  type ProjectListItem,
  type ProjectListResult
} from "../../api/project-list";
import {
  buildAnalysisKindListUrl,
  runAnalysisKindList,
  type AnalysisKindListItem,
  type AnalysisKindListResult
} from "../../api/analysis-kind-list";
import {
  buildJobAnalysisResultListUrl,
  runJobAnalysisResultList,
  type AnalysisResultListItem,
  type JobAnalysisResultListResult
} from "../../api/job-analysis-result-list";
import {
  buildJobAnalysisResultReadUrl,
  runJobAnalysisResultRead,
  type JobAnalysisResultReadResult
} from "../../api/job-analysis-result-read";
import type { RuntimeConfig } from "../../config/runtime-config";
import { developerSnapshotUrl } from "../../diagnostics/developer-snapshot-url";
import { verboseLog } from "../../diagnostics/verbose-log";
import {
  readVerboseLogging,
  writeVerboseLogging
} from "../../diagnostics/verbose-preference-storage";
import type { ProblemResponseEvidence } from "../../problem/problem-response";
import { AnalysisResultsPanel } from "../analysis-results/AnalysisResultsPanel";
import {
  admitAnalysisResultRead,
  analysisResultPageTarget,
  sameAnalysisResultItem,
  type AnalysisResultListReadTarget,
  type AnalysisResultListState,
  type AnalysisResultPageTarget,
  type AnalysisResultReadTarget,
  type AnalysisResultReadState
} from "../analysis-results/analysis-result-state";
import { useFocusOwnership } from "../focus-ownership";
import {
  beginJobCreateSigning,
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
  observeJobCreateFromSnapshot,
  recordJobCreatePreparationFailure,
  recordJobCreatePreHandoffFailure,
  recordJobCreateResult,
  retryJobCreateUnchanged,
  resumeTrackingJobCreate,
  startDifferentJobCreate,
  startNewJobCreate,
  stopTrackingJobCreate,
  stopWaitingForJobCreate,
  type JobCreateDraft,
  type JobCreateEditingWorkflow,
  type JobCreateIdentity,
  type JobCreateRetryDecision,
  type JobCreateSigningWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "./job-create-workflow";
import {
  admitJobCreateObservation,
  jobCreateObservationBlockedMessage,
  jobCreateObservationDecision,
  jobCreateOwnsRecoveryAttempt,
  type JobCreateObservationDecision,
  type JobCreateObservationState
} from "./job-create-observation";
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
  startJobCreateSigningRuntime,
  stopWaitingForJobCreateRuntime,
  type JobCreateRuntimeState
} from "./job-create-runtime";
import {
  admitAnalysisKindSelection,
  analysisKindPageTarget,
  analysisKindRequestScope,
  analysisKindSelectionTarget,
  runningAnalysisKindDiscovery,
  type AnalysisKindDiscoveryState,
  type AnalysisKindPageTarget,
  type AnalysisKindReadTarget,
  type AnalysisKindSelectionTarget
} from "./analysis-kind-discovery-state";
import {
  admitJobSelection,
  isCurrentJobList,
  jobListResponseMatchesProject,
  jobListPageTarget,
  jobListRequestScope,
  retainedJobSelectionTarget,
  retainedJobPage,
  runningJobList,
  type JobListPageTarget,
  type JobListReadTarget,
  type JobListState
} from "./job-list-state";
import { admitReadTarget, refreshTarget } from "./page-target";
import {
  admittedJobRequestScope,
  jobSelectionTarget,
  sameJobRequestScope,
  type JobRequestScope,
  type JobSelectionTarget
} from "./job-request-scope";
import {
  admittedProjectRequestScope,
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  credentialRequestScope,
  sameCredentialRequestScope,
  type CredentialRequestScope
} from "./credential-request-scope";
import {
  admitProjectSelection,
  projectDiscoveryScope,
  projectPageTarget,
  projectSelectionTarget,
  runningProjectDiscovery,
  type ProjectDiscoveryState,
  type ProjectPageTarget,
  type ProjectReadTarget,
  type ProjectSelectionTarget
} from "./project-discovery-state";
import { createRequestLifetimeRegistry } from "./request-lifetime";
import { usePublishedState } from "./use-published-state";
import type { DiscoveryFailure } from "./discovery-failure";
import {
  discardMutationTrace,
  publishMutationTrace,
  reviseMutationTrace,
  unpinMutationTrace,
  type EvidencePublication,
  type MutationEvidenceLedger,
  type MutationTrace
} from "./mutation-evidence-ledger";

const MAX_CREDENTIAL_DOCUMENT_BYTES = 64 * 1024;
const CREDENTIAL_IMPORT_TOO_LARGE_MESSAGE =
  "Client-signing credential import failed. The document is invalid or exceeds the 64 KiB limit.";

type NmrWorkspaceProps = {
  runtimeConfig: RuntimeConfig;
  workspacePorts?: Partial<WorkspacePorts>;
};

type WorkspacePorts = {
  importClientSigningJson: typeof importClientSigningJson;
  buildSigningMaterial: typeof buildRfc9421SigningMaterial;
  signSigningMaterial: typeof signRfc9421SigningMaterial;
  buildAuthenticationVerificationUrl: typeof buildAuthenticationVerificationUrl;
  runAuthenticationVerification: typeof runAuthenticationVerification;
  buildJobCreateUrl: typeof buildJobCreateUrl;
  buildUnsignedJobCreateBody: typeof buildUnsignedJobCreateBody;
  runJobCreate: typeof runJobCreate;
  buildJobCancellationUrl: typeof buildJobCancellationUrl;
  runJobCancellation: typeof runJobCancellation;
  buildJobListUrl: typeof buildJobListUrl;
  runJobList: typeof runJobList;
  buildJobReadUrl: typeof buildJobReadUrl;
  runJobRead: typeof runJobRead;
  buildProjectListUrl: typeof buildProjectListUrl;
  runProjectList: typeof runProjectList;
  buildAnalysisKindListUrl: typeof buildAnalysisKindListUrl;
  runAnalysisKindList: typeof runAnalysisKindList;
  buildJobAnalysisResultListUrl: typeof buildJobAnalysisResultListUrl;
  runJobAnalysisResultList: typeof runJobAnalysisResultList;
  buildJobAnalysisResultReadUrl: typeof buildJobAnalysisResultReadUrl;
  runJobAnalysisResultRead: typeof runJobAnalysisResultRead;
};

type PreviewState =
  | { status: "idle" }
  | {
      status: "loading";
      credentialRevision: number;
      apiOrigin: string;
    }
  | { status: "https-required" }
  | {
      status: "invalid";
      credentialRevision: number;
      apiOrigin: string;
      message: string;
    }
  | {
      status: "ready";
      credentialRevision: number;
      apiOrigin: string;
      credentialId: string;
      fingerprint: string;
      signatureBase: string;
      verificationUrl: string;
      headersToSign: Record<string, string>;
    };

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

function currentJobCancellationObservation(
  jobList: JobListState,
  currentScope: ProjectRequestScope | undefined,
  cancellation: JobCancellationState
): JobCancellationObservation | undefined {
  const attempt = jobCancellationAttempt(cancellation);
  if (
    !isCurrentJobList(jobList, currentScope) ||
    attempt === undefined
  ) {
    return undefined;
  }
  const observed = jobList.response.jobs.find(
    (job) => job.jobRef === attempt.jobRef
  );
  return observed === undefined
    ? undefined
    : { apiOrigin: jobList.apiOrigin, jobRef: observed.jobRef, state: observed.state };
}

function createJobSubmissionIdentity(): JobCreateIdentity {
  return {
    jobRef: createJobRef(),
    operationRef: createJobCreateOperationRef()
  };
}

type DeveloperOutcome =
  | {
      kind: "response";
      status: number;
      summary?: never;
      requestId?: never;
    }
  | {
      kind: "response";
      status: number;
      summary: string;
      requestId?: string;
      contractIssues?: ProblemResponseEvidence["contractIssues"];
    }
  | {
      kind: "transport";
      cause: "timeout" | "network-error";
      message: string;
    }
  | {
      kind: "client";
      cause:
        | "malformed-response"
        | "response-too-large"
        | "aggregation-conflict";
      responseStatus: number;
      message: string;
    }
  | {
      kind: "client";
      cause: "response-processing-failure";
      responseStatus?: number;
      message: string;
    }
  | {
      kind: "client";
      cause:
        | "port-failure"
        | "stopped-waiting";
      message: string;
    };

type DeveloperSnapshot = {
  owner: "authentication-verification" | "project-list" | "analysis-kind-list" | "job-list" | "job-create-observation" | "job-create" | "job-cancellation" | "result-list" | "result-read";
  method: string;
  url: string;
  headers: Record<string, string>;
  outcome?: DeveloperOutcome;
};

type MutationOwner = "job-create" | "job-cancellation";
type ReadDeveloperOwner = Exclude<DeveloperSnapshot["owner"], MutationOwner>;
type ReadDeveloperSnapshot = DeveloperSnapshot & { owner: ReadDeveloperOwner };
type ReadFailurePhase = "port" | "response-processing";
type JobCreateDeveloperSnapshot = DeveloperSnapshot & { owner: "job-create" };
type JobCancellationDeveloperSnapshot = DeveloperSnapshot & {
  owner: "job-cancellation";
};
type MutationDeveloperSnapshot =
  | JobCreateDeveloperSnapshot
  | JobCancellationDeveloperSnapshot;
type JobCreateAwaitingWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "awaiting-confirmation" }
>;
type JobCreateSettledWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "unconfirmed" | "rejected" | "committed" }
>;
type DeveloperDetails = {
  snapshot: DeveloperSnapshot;
  mutationRunId?: number;
};
type MutationDeveloperEvidence = MutationEvidenceLedger<
  MutationOwner,
  MutationDeveloperSnapshot
>;
type JobCancellationDeveloperEvidence = MutationEvidenceLedger<
  "job-cancellation",
  JobCancellationDeveloperSnapshot
>;

type ReadRejection = {
  cause: "aggregation-conflict" | "malformed-response";
  responseStatus: number;
  message: string;
};

type ReadUpdate<State> = {
  state: State;
  rejection: ReadRejection | null;
};

type SignedBodylessContext<Method extends "GET" | "PUT"> = {
  signedRequest: Awaited<ReturnType<typeof signRfc9421SigningMaterial>> & {
    method: Method;
    body?: never;
  };
  redactedHeaders: Record<string, string>;
  renderSecrets: string[];
};


type SignedJobCreateContext = {
  signedRequest: Awaited<ReturnType<typeof signRfc9421SigningMaterial>> & {
    method: "POST";
    body: string;
  };
  redactedHeaders: Record<string, string>;
  renderSecrets: string[];
};

type SigningMaterialContext = {
  material: Awaited<ReturnType<typeof buildRfc9421SigningMaterial>>;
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
    state: credentialContext,
    read: readCredentialContext,
    revise: reviseCredentialContext
  } = usePublishedState({
    credential: null as ImportedSigningCredential | null,
    revision: 0
  });
  const { credential, revision: credentialRevision } = credentialContext;
  const {
    state: importMode,
    read: readImportMode,
    publish: publishImportMode
  } = usePublishedState<"file" | "paste" | null>("file");
  const [pastedJson, setPastedJson] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileReadAbortController = useRef<AbortController | null>(null);
  const pasteInputRef = useRef<HTMLTextAreaElement>(null);
  const replaceButtonRef = useRef<HTMLButtonElement>(null);
  const focusAfterImportRef = useRef<"file" | "paste" | "replace" | null>(null);
  const {
    state: preview,
    read: readPreview,
    publish: publishPreview
  } = usePublishedState<PreviewState>({ status: "idle" });
  const [authenticationVerification, setAuthenticationVerification] =
    useState<AuthenticationVerificationState>({ status: "idle" });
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
    state: jobSelection,
    read: readJobSelection,
    publish: publishJobSelection
  } = usePublishedState<JobSelectionTarget | undefined>(undefined);
  const selectedJobRef = jobSelection?.selection ?? null;
  function readCurrentJobScope() {
    return admittedJobRequestScope(
      readCurrentProjectScope(),
      readJobSelection()
    );
  }
  const {
    state: jobCancellation,
    read: readJobCancellation,
    publish: publishJobCancellation,
    revise: reviseJobCancellation
  } = usePublishedState<JobCancellationState>({ status: "idle" });
  function readJobCancellationAuthority(): JobCancellationAuthority {
    const currentCredential = readCredentialContext();
    const currentApiOrigin = apiClientRef.current.origin;
    return {
      scope: readCurrentProjectScope(),
      jobList: readJobList(),
      selectedJobRef: readCurrentJobScope()?.jobRef ?? null,
      cancellation: readJobCancellation(),
      credentialReady:
        currentCredential.credential !== null &&
        previewMatchesCurrentCredential(
          readPreview(),
          currentCredential.revision,
          currentApiOrigin
        ),
      credentialImportOpen: readImportMode() !== null
    };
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
  const [jobCreateRuntime, setJobCreateRuntime] = useState<
    JobCreateRuntimeState<JobCreateDeveloperSnapshot>
  >(() => createJobCreateRuntime(createJobCreateWorkflow({
    identity: null,
    analysisKindRef: null,
    specificationJson: "{}"
  })));
  const jobCreate = jobCreateRuntime.workflow;
  const jobCreateRef = useRef(jobCreate);
  useLayoutEffect(() => {
    jobCreateRef.current = jobCreate;
  }, [jobCreate]);
  function credentialChangeIsLocked(): boolean {
    return jobCreateLocksCredential(jobCreateRef.current) ||
      jobCancellationLocksCredential(readJobCancellation());
  }
  const [jobCreateObservation, setJobCreateObservation] =
    useState<JobCreateObservationState>({ status: "idle" });
  const analysisKindRefRef = useRef<AnalysisKindRef | null>(null);
  const [developerDetails, setDeveloperDetails] =
    useState<DeveloperDetails | null>(null);
  const developerSnapshot = developerDetails?.snapshot ?? null;
  function setDeveloperSnapshot(snapshot: DeveloperSnapshot | null) {
    setDeveloperDetails(snapshot === null ? null : { snapshot });
  }
  const [cancellationDeveloperEvidence, setCancellationDeveloperEvidence] =
    useState<JobCancellationDeveloperEvidence>({});
  const mutationDeveloperEvidence: MutationDeveloperEvidence = {
    ...cancellationDeveloperEvidence,
    ...(jobCreateRuntime.evidence === undefined
      ? {}
      : { "job-create": jobCreateRuntime.evidence })
  };
  const [verboseLogging, setVerboseLogging] = useState(readVerboseLogging);
  const verboseLoggingRef = useRef(verboseLogging);
  const [signedRequestLifetimes] = useState(createRequestLifetimeRegistry);
  const jobCancellationEvidenceRunId = useRef<number | null>(null);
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
  const developerDetailsRunId = useRef(0);
  function beginDeveloperDetailsRun(): number {
    developerDetailsRunId.current += 1;
    setDeveloperDetails(null);
    return developerDetailsRunId.current;
  }

  function publishCancellationEvidence(
    snapshot: JobCancellationDeveloperSnapshot,
    runId: number,
    publication: EvidencePublication
  ) {
    setCancellationDeveloperEvidence((current) =>
      publishMutationTrace(current, snapshot, runId, publication)
    );
    if (developerDetailsRunId.current === runId) {
      setDeveloperDetails({ snapshot, mutationRunId: runId });
    }
  }

  function reviseCancellationEvidence(
    runId: number,
    revise: (
      snapshot: JobCancellationDeveloperSnapshot
    ) => JobCancellationDeveloperSnapshot
  ) {
    setCancellationDeveloperEvidence((current) =>
      reviseMutationTrace(current, "job-cancellation", runId, revise)
    );
    setDeveloperDetails((current) => {
      if (
        current === null ||
        current.mutationRunId !== runId ||
        current.snapshot.owner !== "job-cancellation"
      ) return current;
      return {
        ...current,
        snapshot: revise({ ...current.snapshot, owner: "job-cancellation" })
      };
    });
  }

  function discardCancellationEvidence() {
    setCancellationDeveloperEvidence((current) =>
      discardMutationTrace(current, "job-cancellation")
    );
    setDeveloperDetails((current) =>
      current?.snapshot.owner === "job-cancellation" ? null : current
    );
  }

  function unpinCancellationEvidence() {
    setCancellationDeveloperEvidence((current) =>
      unpinMutationTrace(current, "job-cancellation")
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

  function startJobCreateSigning(signing: JobCreateSigningWorkflow) {
    setJobCreateRuntime((current) =>
      startJobCreateSigningRuntime(current, signing)
    );
  }

  function endJobCreateSigningBeforeHandoff(
    signing: JobCreateSigningWorkflow,
    outcome: JobCreateWorkflow
  ) {
    setJobCreateRuntime((current) =>
      endJobCreateBeforeHandoff(current, signing, outcome)
    );
  }

  function changeJobCreateTracking(outcome: JobCreateWorkflow) {
    setJobCreateRuntime((current) =>
      changeJobCreateTrackingRuntime(current, outcome)
    );
  }

  function replaceJobCreateAndDiscardEvidence(
    replacement: JobCreateReplacement
  ) {
    setJobCreateRuntime((current) =>
      replaceJobCreateRuntime(
        current,
        resolveJobCreateReplacement(current.workflow, replacement)
      )
    );
    setDeveloperDetails((current) =>
      current?.snapshot.owner === "job-create" ? null : current
    );
  }

  function publishJobCreateDeveloperDetails(
    snapshot: JobCreateDeveloperSnapshot,
    runId: number
  ) {
    if (developerDetailsRunId.current === runId) {
      setDeveloperDetails({ snapshot, mutationRunId: runId });
    }
  }

  function recordJobCreateHandoffRuntime(
    signing: JobCreateSigningWorkflow,
    awaiting: JobCreateAwaitingWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    runId: number
  ) {
    setJobCreateRuntime((current) =>
      recordJobCreateHandoff(current, signing, awaiting, snapshot, runId)
    );
    publishJobCreateDeveloperDetails(snapshot, runId);
  }

  function recordJobCreatePortFailureAndDetails(
    awaiting: JobCreateAwaitingWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    runId: number,
    message: string
  ) {
    setJobCreateRuntime((current) =>
      recordJobCreatePortFailureRuntime(
        current,
        awaiting,
        runId,
        snapshot,
        message
      )
    );
    publishJobCreateDeveloperDetails(snapshot, runId);
  }

  function recordJobCreateSettledAndDetails(
    awaiting: JobCreateAwaitingWorkflow,
    outcome: JobCreateSettledWorkflow,
    snapshot: JobCreateDeveloperSnapshot,
    runId: number
  ) {
    setJobCreateRuntime((current) =>
      recordJobCreateSettled(current, awaiting, outcome, runId, snapshot)
    );
    publishJobCreateDeveloperDetails(snapshot, runId);
  }

  function stopWaitingForJobCreateAndReviseDetails(
    awaiting: JobCreateAwaitingWorkflow,
    stopped: Extract<JobCreateWorkflow, { tag: "unconfirmed" }>,
    revise: (snapshot: JobCreateDeveloperSnapshot) => JobCreateDeveloperSnapshot
  ) {
    setJobCreateRuntime((current) =>
      stopWaitingForJobCreateRuntime(current, awaiting, stopped, revise)
    );
    const runId = jobCreateRuntime.activeHandoffRunId;
    if (runId === undefined) return;
    setDeveloperDetails((current) => {
      if (
        current === null ||
        current.mutationRunId !== runId ||
        current.snapshot.owner !== "job-create"
      ) return current;
      return {
        ...current,
        snapshot: revise({ ...current.snapshot, owner: "job-create" })
      };
    });
  }

  const ports = useMemo<WorkspacePorts>(
    () => ({
      importClientSigningJson:
        workspacePorts?.importClientSigningJson ?? importClientSigningJson,
      buildSigningMaterial:
        workspacePorts?.buildSigningMaterial ?? buildRfc9421SigningMaterial,
      signSigningMaterial:
        workspacePorts?.signSigningMaterial ?? signRfc9421SigningMaterial,
      buildAuthenticationVerificationUrl:
        workspacePorts?.buildAuthenticationVerificationUrl ??
        buildAuthenticationVerificationUrl,
      runAuthenticationVerification:
        workspacePorts?.runAuthenticationVerification ??
        runAuthenticationVerification,
      buildJobCreateUrl: workspacePorts?.buildJobCreateUrl ?? buildJobCreateUrl,
      buildUnsignedJobCreateBody:
        workspacePorts?.buildUnsignedJobCreateBody ?? buildUnsignedJobCreateBody,
      runJobCreate: workspacePorts?.runJobCreate ?? runJobCreate,
      buildJobCancellationUrl:
        workspacePorts?.buildJobCancellationUrl ?? buildJobCancellationUrl,
      runJobCancellation:
        workspacePorts?.runJobCancellation ?? runJobCancellation,
      buildJobListUrl: workspacePorts?.buildJobListUrl ?? buildJobListUrl,
      runJobList: workspacePorts?.runJobList ?? runJobList,
      buildJobReadUrl: workspacePorts?.buildJobReadUrl ?? buildJobReadUrl,
      runJobRead: workspacePorts?.runJobRead ?? runJobRead,
      buildProjectListUrl: workspacePorts?.buildProjectListUrl ?? buildProjectListUrl,
      runProjectList: workspacePorts?.runProjectList ?? runProjectList,
      buildAnalysisKindListUrl:
        workspacePorts?.buildAnalysisKindListUrl ?? buildAnalysisKindListUrl,
      runAnalysisKindList:
        workspacePorts?.runAnalysisKindList ?? runAnalysisKindList,
      buildJobAnalysisResultListUrl:
        workspacePorts?.buildJobAnalysisResultListUrl ?? buildJobAnalysisResultListUrl,
      runJobAnalysisResultList:
        workspacePorts?.runJobAnalysisResultList ?? runJobAnalysisResultList,
      buildJobAnalysisResultReadUrl:
        workspacePorts?.buildJobAnalysisResultReadUrl ?? buildJobAnalysisResultReadUrl,
      runJobAnalysisResultRead:
        workspacePorts?.runJobAnalysisResultRead ?? runJobAnalysisResultRead
    }),
    [workspacePorts]
  );

  function invalidateSignedResults(
    reason: "credential-change" | "origin-change"
  ) {
    const preserveCancellationEvidence =
      hasUnresolvedJobCancellationEvidence(readJobCancellation());
    const preserveJobCreateEvidence =
      jobCreateContextChangeRetainsEvidence(jobCreateRef.current, reason);
    signedRequestLifetimes.cancelAll();
    publishPreview({ status: "idle" });
    setAuthenticationVerification({ status: "idle" });
    publishProjectDiscovery({ status: "idle" });
    publishAnalysisKindDiscovery({ status: "idle" });
    publishProjectSelection(undefined);
    publishJobList({ status: "idle" });
    publishJobSelection(undefined);
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    reviseJobCancellation((current) =>
      resetJobCancellationForContextChange(current, reason)
    );
    setJobCreateObservation({ status: "idle" });
    analysisKindRefRef.current = null;
    setJobCreateRuntime((current) =>
      resetJobCreateRuntimeForContext(
        current,
        reason,
        createJobSubmissionIdentity
      )
    );
    if (!preserveCancellationEvidence) discardCancellationEvidence();
    setDeveloperDetails((current) =>
      (current?.snapshot.owner === "job-cancellation" &&
        preserveCancellationEvidence) ||
      (current?.snapshot.owner === "job-create" &&
        preserveJobCreateEvidence)
        ? current
        : null
    );
  }

  useEffect(() => {
    verboseLoggingRef.current = verboseLogging;
    writeVerboseLogging(verboseLogging);
  }, [verboseLogging]);

  useEffect(() => {
    const observation = currentJobCancellationObservation(
      jobList,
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
    unpinCancellationEvidence();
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
    if (!jobCreateCanChangeScope(jobCreateRef.current)) {
      return;
    }
    const nextProjectRef = target.selection;
    signedRequestLifetimes.cancelMany([
      "job-list",
      "analysis-kind-discovery",
      "job-create",
      "result-list",
      "result-read"
    ]);
    publishJobList({ status: "idle" });
    publishJobSelection(undefined);
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    reviseJobCancellation(dismissJobCancellationConfirmation);
    publishAnalysisKindDiscovery({ status: "idle" });
    setDeveloperDetails((current) =>
      current !== null && ["analysis-kind-list", "job-list", "result-list", "result-read"].includes(current.snapshot.owner)
        ? null
        : current
    );
    publishProjectSelection(target);
    analysisKindRefRef.current = null;
    replaceJobCreateAndDiscardEvidence((current) =>
      editJobCreateDraft(
        current,
        { analysisKindRef: null },
        createJobSubmissionIdentity
      )
    );
    if (nextProjectRef !== null) {
      const scope = readCurrentProjectScope();
      if (scope !== undefined) void runAnalysisKindDiscovery(refreshTarget(scope));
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
    if (!jobCreateCanChangeScope(jobCreateRef.current)) {
      return;
    }
    signedRequestLifetimes.cancel("job-create");
    analysisKindRefRef.current = nextAnalysisKindRef;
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

  function updateJobCreateSpecification(specificationJson: string) {
    if (!jobCreateCanEdit(jobCreateRef.current)) {
      return;
    }
    signedRequestLifetimes.cancel("job-create");
    replaceJobCreateAndDiscardEvidence((current) =>
      editJobCreateDraft(
        current,
        { specificationJson },
        createJobSubmissionIdentity
      )
    );
  }

  function startNewJobSubmission() {
    if (jobCreate.tag !== "committed" && jobCreate.tag !== "observed") return;
    signedRequestLifetimes.cancel("job-create");
    cancelJobCreateObservation();
    replaceJobCreateAndDiscardEvidence((current) =>
      startNewJobCreate(current, createJobSubmissionIdentity())
    );
  }

  useEffect(() => {
    const focusTarget = focusAfterImportRef.current;
    if (focusTarget === null || importing) {
      return;
    }
    const element =
      focusTarget === "file"
        ? fileInputRef.current
        : focusTarget === "paste"
          ? pasteInputRef.current
          : replaceButtonRef.current;
    if (element === null) {
      return;
    }
    focusAfterImportRef.current = null;
    element.focus();
  }, [credential, importing, importMode]);

  function resetFileInput() {
    if (fileInputRef.current !== null) {
      fileInputRef.current.value = "";
    }
  }

  function cancelCredentialImport() {
    if (credentialChangeIsLocked()) return;
    importGeneration.current += 1;
    abortActiveRequest(fileReadAbortController);
    setImporting(false);
    setImportError(null);
    setPastedJson("");
    publishImportMode(credential === null ? "file" : null);
    resetFileInput();
    focusAfterImportRef.current = credential === null ? "file" : "replace";
  }

  function beginCredentialImport(mode: "file" | "paste") {
    if (credentialChangeIsLocked()) return;
    setImportError(null);
    publishImportMode(mode);
    if (mode === "paste") {
      setPastedJson("");
      resetFileInput();
      focusAfterImportRef.current = "paste";
    }
    if (mode === "file") {
      focusAfterImportRef.current = "file";
    }
  }

  function finishCredentialImportFailure(message: string) {
    setImporting(false);
    setImportError(message);
    setPastedJson("");
    publishImportMode(credential === null ? "file" : null);
    resetFileInput();
    focusAfterImportRef.current = credential === null ? "file" : "replace";
  }

  async function importCredentialText(
    jsonText: string,
    expectedGeneration?: number
  ) {
    if (credentialChangeIsLocked()) return;
    const generation = expectedGeneration ?? importGeneration.current + 1;
    importGeneration.current = generation;
    setImporting(true);
    setImportError(null);
    setPastedJson("");
    try {
      if (utf8ByteLength(jsonText) > MAX_CREDENTIAL_DOCUMENT_BYTES) {
        finishCredentialImportFailure(CREDENTIAL_IMPORT_TOO_LARGE_MESSAGE);
        return;
      }
      const imported = await ports.importClientSigningJson(jsonText);
      if (importGeneration.current !== generation) {
        return;
      }
      invalidateSignedResults("credential-change");
      reviseCredentialContext((current) => ({
        credential: imported,
        revision: current.revision + 1
      }));
      setJobCreateRuntime((current) =>
        ensureJobCreateRuntimeIdentity(current, createJobSubmissionIdentity)
      );
      setImporting(false);
      setImportError(null);
      setPastedJson("");
      publishImportMode(null);
      resetFileInput();
      focusAfterImportRef.current = "replace";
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
    if (credentialChangeIsLocked()) return;
    const file = event.currentTarget.files?.[0];
    if (file === undefined) {
      return;
    }
    const generation = importGeneration.current + 1;
    importGeneration.current = generation;
    if (file.size > MAX_CREDENTIAL_DOCUMENT_BYTES) {
      finishCredentialImportFailure(CREDENTIAL_IMPORT_TOO_LARGE_MESSAGE);
      return;
    }
    setImporting(true);
    setImportError(null);
    const fileReadController = new AbortController();
    fileReadAbortController.current = fileReadController;
    try {
      const jsonText = await readBlobText(file, fileReadController.signal);
      if (importGeneration.current !== generation) {
        return;
      }
      await importCredentialText(jsonText, generation);
    } catch {
      if (importGeneration.current !== generation) {
        return;
      }
      finishCredentialImportFailure(
        safeCredentialImportError(new Error("Credential file could not be read."))
      );
    } finally {
      releaseActiveRequest(fileReadAbortController, fileReadController);
    }
  }

  function handlePastedJsonChange(event: ChangeEvent<HTMLTextAreaElement>) {
    if (credentialChangeIsLocked()) return;
    const nextValue = event.currentTarget.value;
    if (utf8ByteLength(nextValue) > MAX_CREDENTIAL_DOCUMENT_BYTES) {
      setPastedJson("");
      setImportError(CREDENTIAL_IMPORT_TOO_LARGE_MESSAGE);
      return;
    }
    setImportError(null);
    setPastedJson(nextValue);
  }

  function canSubmitPastedCredential() {
    return (
      !importing &&
      !credentialChangeIsLocked() &&
      importError === null &&
      pastedJson !== ""
    );
  }

  function submitPastedCredential() {
    if (!canSubmitPastedCredential()) return;
    void importCredentialText(pastedJson);
  }

  function forgetCredential() {
    if (credentialChangeIsLocked()) return;
    invalidateSignedResults("credential-change");
    reviseCredentialContext((current) => ({
      credential: null,
      revision: current.revision + 1
    }));
    publishImportMode("file");
    setImportError(null);
    setPastedJson("");
    resetFileInput();
    focusAfterImportRef.current = "file";
  }

  useEffect(() => {
    let cancelled = false;
    const currentCredentialRevision = credentialRevision;
    const currentApiOrigin = apiClient.origin;

    async function refreshPreview() {
      if (credential === null) {
        publishPreview({ status: "idle" });
        return;
      }
      if (apiClient.origin.startsWith("http://")) {
        publishPreview({ status: "https-required" });
        return;
      }
      publishPreview({
        status: "loading",
        credentialRevision: currentCredentialRevision,
        apiOrigin: currentApiOrigin
      });

      try {
        const signingMaterial = await buildSigningMaterialContext({
          credentialId: credential.credentialId,
          url: ports.buildAuthenticationVerificationUrl(apiClient),
          ports
        });
        if (cancelled) {
          return;
        }
        publishPreview({
          status: "ready",
          credentialRevision: currentCredentialRevision,
          apiOrigin: currentApiOrigin,
          credentialId: credential.credentialId,
          fingerprint: credential.publicKeyFingerprint,
          signatureBase: signingMaterial.material.signatureBase,
          verificationUrl: signingMaterial.material.url,
          headersToSign: redactHeaderPreview(
            signingMaterial.material.headers,
            signingMaterial.renderSecrets
          )
        });
      } catch {
        if (!cancelled) {
          publishPreview({
            status: "invalid",
            credentialRevision: currentCredentialRevision,
            apiOrigin: currentApiOrigin,
            message: "Credential signing preview could not be built."
          });
        }
      }
    }

    void refreshPreview();
    return () => {
      cancelled = true;
    };
  }, [apiClient, credential, credentialRevision, ports]);

  async function verifyAuthentication() {
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
    const workflow = signedRequestLifetimes.begin("authentication-verification");
    if (
      credential === null ||
      !previewMatchesCurrentCredential(preview, credentialRevision, apiClient.origin)
    ) {
      setAuthenticationVerification({
        status: "invalid",
        message: "Enter a valid HTTPS signing credential before verifying authentication."
      });
      signedRequestLifetimes.cancel("authentication-verification");
      setDeveloperSnapshot(null);
      return;
    }

    setAuthenticationVerification({ status: "running" });
    let requestSnapshot: ReadDeveloperSnapshot | null = null;
    let failurePhase!: ReadFailurePhase;
    try {
      const signedVerification = await buildSignedBodylessContext<"GET">({
        credential,
        url: ports.buildAuthenticationVerificationUrl(apiClient),
        expectedApiOrigin: apiClient.origin,
        ports
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) {
        return;
      }
      requestSnapshot = developerSnapshotFromSignedRead(
        "authentication-verification",
        signedVerification
      );
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(requestSnapshot);
      }

      failurePhase = "port";
      const result = await ports.runAuthenticationVerification({
        method: "GET",
        url: signedVerification.signedRequest.url,
        expectedApiOrigin: apiClient.origin,
        headers: signedVerification.signedRequest.headers,
        signal: workflow.signal
      });
      failurePhase = "response-processing";
      if (!signedRequestLifetimes.isCurrent(workflow)) {
        return;
      }
      setAuthenticationVerification(
        authenticationVerificationStateFromResult(
          result,
          signedVerification.renderSecrets
        )
      );
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          ...requestSnapshot,
          ...developerSnapshotFromResult(
            result,
            signedVerification.renderSecrets
          )
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "authentication-verification",
        headers: signedVerification.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch {
      if (!signedRequestLifetimes.isCurrent(workflow)) {
        return;
      }
      const message = requestSnapshot === null
        ? "Authentication verification could not be signed."
        : "Authentication verification failed.";
      setAuthenticationVerification({ status: "invalid", message });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(
          requestSnapshot === null
            ? null
            : developerSnapshotFromReadFailure(requestSnapshot, failurePhase)
        );
      }
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
  }

  async function runProjectDiscovery(target: ProjectReadTarget) {
    const currentCredential = readCredentialContext();
    const scope = readCurrentCredentialScope();
    if (
      currentCredential.credential === null ||
      scope === undefined ||
      !previewMatchesCurrentCredential(
        readPreview(),
        currentCredential.revision,
        apiClientRef.current.origin
      )
    ) {
      return;
    }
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
    const previousScope = projectDiscoveryScope(currentDiscovery);
    const previousProjects =
      previousScope !== undefined &&
      sameCredentialRequestScope(previousScope, scope)
        ? currentDiscovery.status === "idle" ? [] : currentDiscovery.projects
        : [];
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
    const workflow = signedRequestLifetimes.begin("project-discovery");
    publishProjectDiscovery(
      runningProjectDiscovery(scope, previousProjects, cursor)
    );
    let requestSnapshot: ReadDeveloperSnapshot | null = null;
    let failurePhase!: ReadFailurePhase;
    try {
      const url = ports.buildProjectListUrl(apiClientRef.current, {
        limit: PROJECT_LIST_MAX_ITEMS,
        ...(cursor === undefined ? {} : { cursor })
      });
      const signed = await buildSignedBodylessContext<"GET">({
        credential: currentCredential.credential,
        url,
        expectedApiOrigin: scope.apiOrigin,
        ports,
        scopeSecrets: paginationRenderSecrets([], cursor)
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      requestSnapshot = developerSnapshotFromSignedRead("project-list", signed);
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(requestSnapshot);
      }
      failurePhase = "port";
      const result = await ports.runProjectList({
        method: "GET",
        url: signed.signedRequest.url,
        expectedApiOrigin: scope.apiOrigin,
        headers: signed.signedRequest.headers,
        signal: workflow.signal
      });
      failurePhase = "response-processing";
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const nextDiscovery = projectDiscoveryStateFromResult(
        result,
        scope,
        previousProjects,
        signed.renderSecrets,
        cursor
      );
      publishProjectDiscovery(nextDiscovery);
      const currentProjectSelection = readProjectSelection();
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
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          ...requestSnapshot,
          ...developerSnapshotFromResult(result, signed.renderSecrets)
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "project-list",
        headers: signed.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const message = requestSnapshot === null
        ? safeDiscoveryActionError(error, "Project list could not be signed.")
        : "Project list could not be loaded.";
      publishProjectDiscovery({
        status: "invalid",
        ...scope,
        message,
        projects: previousProjects,
        ...(cursor === undefined ? {} : { retryCursor: cursor })
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(
          requestSnapshot === null
            ? null
            : developerSnapshotFromReadFailure(requestSnapshot, failurePhase)
        );
      }
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
  }

  async function runAnalysisKindDiscovery(target: AnalysisKindReadTarget) {
    const {
      credential: currentCredential,
      revision: currentCredentialRevision
    } = readCredentialContext();
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    if (
      currentCredential === null ||
      !previewMatchesCurrentCredential(
        readPreview(),
        currentCredentialRevision,
        apiClientRef.current.origin
      )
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
    const previousScope = analysisKindRequestScope(currentDiscovery);
    const previousKinds =
      previousScope !== undefined && sameProjectRequestScope(previousScope, scope)
        ? currentDiscovery.status === "idle"
          ? []
          : currentDiscovery.analysisKinds
        : [];
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
    const workflow = signedRequestLifetimes.begin("analysis-kind-discovery");
    publishAnalysisKindDiscovery(
      runningAnalysisKindDiscovery(scope, previousKinds, cursor)
    );
    let requestSnapshot: ReadDeveloperSnapshot | null = null;
    let failurePhase!: ReadFailurePhase;
    try {
      const url = ports.buildAnalysisKindListUrl(apiClientRef.current, {
        projectRef: scope.projectRef,
        limit: ANALYSIS_KIND_LIST_MAX_ITEMS,
        ...(cursor === undefined ? {} : { cursor })
      });
      const signed = await buildSignedBodylessContext<"GET">({
        credential: currentCredential,
        url,
        expectedApiOrigin: scope.apiOrigin,
        ports,
        scopeSecrets: paginationRenderSecrets(
          jobListRenderSecrets(scope.projectRef),
          cursor
        )
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      requestSnapshot = developerSnapshotFromSignedRead(
        "analysis-kind-list",
        signed,
        ["project_ref"]
      );
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(requestSnapshot);
      }
      failurePhase = "port";
      const result = await ports.runAnalysisKindList({
        method: "GET",
        url: signed.signedRequest.url,
        expectedApiOrigin: scope.apiOrigin,
        headers: signed.signedRequest.headers,
        signal: workflow.signal
      });
      failurePhase = "response-processing";
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const update = analysisKindDiscoveryUpdateFromResult(
        result,
        scope,
        previousKinds,
        signed.renderSecrets,
        cursor
      );
      const nextDiscovery = update.state;
      publishAnalysisKindDiscovery(nextDiscovery);
      if (
        nextDiscovery.status === "success" &&
        nextDiscovery.nextCursor === null &&
        analysisKindRefRef.current !== null &&
        !nextDiscovery.analysisKinds.some(
          (kind) => kind.analysisKindRef === analysisKindRefRef.current
        )
      ) {
        applyAnalysisKindRef(null);
      }
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          ...requestSnapshot,
          ...developerSnapshotFromReadUpdate(
            result,
            update.rejection,
            signed.renderSecrets
          )
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "analysis-kind-list",
        headers: signed.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const message = requestSnapshot === null
        ? safeDiscoveryActionError(error, "Analysis kinds could not be signed.")
        : "Analysis kinds could not be loaded.";
      publishAnalysisKindDiscovery({
        status: "invalid",
        ...scope,
        message,
        analysisKinds: previousKinds,
        ...(cursor === undefined ? {} : { retryCursor: cursor })
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(
          requestSnapshot === null
            ? null
            : developerSnapshotFromReadFailure(requestSnapshot, failurePhase)
        );
      }
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
  }

  async function runJobListFromCurrentCredential(target: JobListReadTarget) {
    const {
      credential: currentCredential,
      revision: currentCredentialRevision
    } = readCredentialContext();
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    if (
      currentCredential === null ||
      !previewMatchesCurrentCredential(
        readPreview(),
        currentCredentialRevision,
        apiClientRef.current.origin
      )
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
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
    const workflow = signedRequestLifetimes.begin("job-list");

    const currentScope = jobListRequestScope(currentJobList);
    const previousResponse =
      currentScope !== undefined && sameProjectRequestScope(currentScope, scope)
        ? currentJobList.status === "success"
          ? currentJobList.response
          : currentJobList.status === "running"
            ? currentJobList.response
            : "response" in currentJobList
              ? currentJobList.response ?? null
              : null
        : null;
    publishJobList(runningJobList(scope, previousResponse, cursor));
    let requestSnapshot: ReadDeveloperSnapshot | null = null;
    let failurePhase!: ReadFailurePhase;
    try {
      const url = ports.buildJobListUrl(apiClientRef.current, {
        projectRef: scope.projectRef,
        limit: JOB_LIST_MAX_ITEMS,
        ...(cursor === undefined ? {} : { cursor })
      });
      const signedJobList = await buildSignedBodylessContext<"GET">({
        credential: currentCredential,
        url,
        expectedApiOrigin: scope.apiOrigin,
        ports,
        scopeSecrets: paginationRenderSecrets(
          jobListRenderSecrets(scope.projectRef),
          cursor
        )
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) {
        return;
      }
      requestSnapshot = developerSnapshotFromSignedRead(
        "job-list",
        signedJobList,
        ["project_ref"]
      );
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(requestSnapshot);
      }

      failurePhase = "port";
      const result = await ports.runJobList({
        method: "GET",
        url: signedJobList.signedRequest.url,
        expectedApiOrigin: scope.apiOrigin,
        headers: signedJobList.signedRequest.headers,
        signal: workflow.signal
      });
      failurePhase = "response-processing";
      if (!signedRequestLifetimes.isCurrent(workflow)) {
        return;
      }
      const update = jobListUpdateFromResult(
        result,
        scope,
        signedJobList.renderSecrets,
        previousResponse,
        cursor !== undefined,
        cursor
      );
      const nextJobList = update.state;
      publishJobList(nextJobList);
      if (nextJobList.status === "success") {
        const freshJobs =
          result.status === "success" ? result.response.jobs : [];
        reviseJobCancellation((current) =>
          current.status === "confirming" &&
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
              : current
        );
        const currentSelectedJobRef = readCurrentJobScope()?.jobRef ?? null;
        const selectionStillPresent = nextJobList.response.jobs.some(
          (job) => job.jobRef === currentSelectedJobRef
        );
        if (
          currentSelectedJobRef !== null &&
          !selectionStillPresent &&
          nextJobList.response.nextCursor === null
        ) {
          applyJobSelection(undefined);
        }
      }
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          ...requestSnapshot,
          ...developerSnapshotFromReadUpdate(
            result,
            update.rejection,
            signedJobList.renderSecrets
          )
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "job-list",
        headers: signedJobList.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) {
        return;
      }
      const message = requestSnapshot === null
        ? safeSignedActionError(error, "Job list could not be signed.")
        : "Job list could not be loaded.";
      publishJobList({
        status: "invalid",
        ...scope,
        message,
        ...retainedJobPage(previousResponse, cursor)
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(
          requestSnapshot === null
            ? null
            : developerSnapshotFromReadFailure(requestSnapshot, failurePhase)
        );
      }
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
  }

  function applyJobSelection(next: JobSelectionTarget | undefined) {
    const current = readJobSelection();
    if (
      (current === undefined && next === undefined) ||
      (current !== undefined &&
        next !== undefined &&
        current.selection === next.selection &&
        sameProjectRequestScope(current.scope, next.scope))
    ) return;
    signedRequestLifetimes.cancelMany(["result-list", "result-read"]);
    publishJobSelection(next);
    reviseJobCancellation(dismissJobCancellationConfirmation);
    publishAnalysisResults({ status: "idle" });
    publishAnalysisResultRead({ status: "idle" });
    setDeveloperDetails((current) =>
      current?.snapshot.owner === "result-list" ||
      current?.snapshot.owner === "result-read"
        ? null
        : current
    );
  }

  function selectRetainedJob(target: JobSelectionTarget) {
    const scope = readCurrentProjectScope();
    if (scope === undefined) return;
    const admitted = admitJobSelection(readJobList(), scope, target);
    if (admitted !== undefined) applyJobSelection(admitted);
  }

  function beginJobCancellation(target: JobCancellationTarget) {
    const authority = readJobCancellationAuthority();
    const next = beginAdmittedJobCancellation(authority, target);
    if (next === undefined) return;
    if (authority.cancellation.status !== "not-tracked") {
      discardCancellationEvidence();
    }
    publishJobCancellation(next);
  }

  function keepSelectedJob() {
    reviseJobCancellation(dismissJobCancellationConfirmation);
  }

  function confirmJobCancellation() {
    const preparing = prepareCurrentJobCancellation(
      readJobCancellationAuthority()
    );
    if (preparing === undefined) return;
    publishJobCancellation(preparing);
    void cancelJob(preparing);
  }

  function retryJobCancellation() {
    const state = readJobCancellation();
    const currentCredential = readCredentialContext();
    if (
      state.status !== "unconfirmed" ||
      jobCancellationRetryBlock(state, {
        apiOrigin: apiClientRef.current.origin,
        actorRef: currentCredential.credential?.principalRef ?? null,
        credentialImportOpen: readImportMode() !== null,
        credentialReady:
          currentCredential.credential !== null &&
          previewMatchesCurrentCredential(
            readPreview(),
            currentCredential.revision,
            apiClientRef.current.origin
          )
      }) !== null
    ) return;
    const preparing = prepareJobCancellation(state);
    publishJobCancellation(preparing);
    void cancelJob(preparing);
  }

  async function cancelJob(
    preparing: JobCancellationPreparing
  ) {
    const currentCredential = readCredentialContext();
    const credentialForRequest = currentCredential.credential;
    const currentApiClient = apiClientRef.current;
    const credentialReady =
      credentialForRequest !== null &&
      previewMatchesCurrentCredential(
        readPreview(),
        currentCredential.revision,
        currentApiClient.origin
      );
    const retrying = jobCancellationIsRetry(preparing);
    if (
      retrying &&
      jobCancellationRetryBlock(preparing, {
        apiOrigin: currentApiClient.origin,
        actorRef: credentialForRequest?.principalRef ?? null,
        credentialImportOpen: readImportMode() !== null,
        credentialReady
      }) !== null
    ) {
      return;
    }
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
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
        "The earlier cancellation remains unconfirmed. Wait for a signing credential to become ready before retrying."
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

    const workflow = signedRequestLifetimes.begin("job-cancellation");
    let running: JobCancellationRunning | null = null;
    let requestSnapshot: JobCancellationDeveloperSnapshot | null = null;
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
      if (
        readImportMode() !== null ||
        apiClientRef.current.origin !== currentApiClient.origin ||
        handoffCredential.revision !== currentCredential.revision ||
        handoffCredential.credential !== credentialForRequest ||
        !previewMatchesCurrentCredential(
          readPreview(),
          handoffCredential.revision,
          currentApiClient.origin
        )
      ) {
        failPreparation(
          "Cancellation authority changed before request handoff. Refresh Jobs and start again.",
          "The earlier cancellation remains unconfirmed. Its retry was not handed off because signing authority changed."
        );
        return;
      }
      requestSnapshot = {
        owner: "job-cancellation",
        method: signed.signedRequest.method,
        url: developerSnapshotUrl(signed.signedRequest.url, signed.renderSecrets),
        headers: signed.redactedHeaders
      };
      jobCancellationEvidenceRunId.current = currentDeveloperDetailsRunId;
      publishCancellationEvidence(
        requestSnapshot,
        currentDeveloperDetailsRunId,
        retrying ? "retry" : "initial"
      );
      running = markJobCancellationRunning(preparing);
      publishJobCancellation(running);
      armUnloadRecovery();
      const result = await ports.runJobCancellation({
        method: "PUT",
        url: signed.signedRequest.url,
        expectedApiOrigin: running.apiOrigin,
        headers: signed.signedRequest.headers,
        expectedActorRef: preparing.actorRef,
        signal: workflow.signal
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const next = recordJobCancellationResult(running, result);
      if (next.status === "committed") {
        signedRequestLifetimes.cancel("job-list");
        reviseJobList((current) =>
          markRetainedJobCancelled(current, preparing.jobRef)
        );
      }
      publishJobCancellation(next);
      publishCancellationEvidence(
        {
          ...requestSnapshot,
          ...developerSnapshotFromJobCancellationResult(
            result,
            signed.renderSecrets
          )
        },
        currentDeveloperDetailsRunId,
        next.status === "unconfirmed"
          ? retrying
            ? "retry"
            : "initial"
          : "resolved"
      );
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "job-cancellation",
        headers: signed.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      if (running !== null) {
        publishJobCancellation(recordJobCancellationPortFailure(running));
      } else {
        failPreparation(
          safeSignedActionError(
            error,
            "Cancellation could not be prepared. No request was sent."
          ),
          "The earlier cancellation remains unconfirmed; its retry could not be prepared."
        );
      }
      if (!retrying && running === null) {
        discardCancellationEvidence();
      } else if (running !== null && requestSnapshot !== null) {
        const outcome = {
          kind: "client" as const,
          cause: "port-failure" as const,
          message:
            "The cancellation transport failed after request handoff; its outcome is unconfirmed."
        };
        publishCancellationEvidence(
          { ...requestSnapshot, outcome },
          currentDeveloperDetailsRunId,
          retrying ? "retry" : "initial"
        );
      }
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
  }

  function cancelJobCancellationPreparation() {
    const state = readJobCancellation();
    if (state.status !== "preparing") return;
    const retrying = jobCancellationIsRetry(state);
    signedRequestLifetimes.cancel("job-cancellation");
    publishJobCancellation(cancelJobCancellationPreparationState(state));
    if (!retrying) {
      discardCancellationEvidence();
    }
  }

  function stopWaitingForJobCancellation() {
    const state = readJobCancellation();
    if (state.status !== "running") return;
    signedRequestLifetimes.cancel("job-cancellation");
    publishJobCancellation(stopWaitingForJobCancellationState(state));
    const revise = (snapshot: JobCancellationDeveloperSnapshot) => ({
      ...snapshot,
      outcome: {
        kind: "client" as const,
        cause: "stopped-waiting" as const,
        message: "Stopped waiting for the Job-cancellation response."
      }
    });
    if (jobCancellationEvidenceRunId.current !== null) {
      reviseCancellationEvidence(
        jobCancellationEvidenceRunId.current,
        revise
      );
    }
  }

  function stopTrackingJobCancellation() {
    const state = readJobCancellation();
    if (state.status !== "unconfirmed") return;
    publishJobCancellation(stopTrackingJobCancellationState(state));
  }

  function acceptCancelledJobWithoutReceipt() {
    const state = readJobCancellation();
    const observation = currentJobCancellationObservation(
      readJobList(),
      readCurrentProjectScope(),
      state
    );
    if (observation === undefined) return;
    publishJobCancellation(acceptCancelledJobWithoutReceiptState(
      state,
      observation
    ));
    unpinCancellationEvidence();
  }

  function resumeTrackingJobCancellation() {
    if (readImportMode() !== null) return;
    const state = readJobCancellation();
    const currentCredential = readCredentialContext();
    publishJobCancellation(resumeTrackingJobCancellationState(
      state,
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
      currentCredential.credential === null ||
      scope === undefined ||
      !previewMatchesCurrentCredential(
        readPreview(),
        currentCredential.revision,
        currentApiClient.origin
      )
    ) return;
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
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
    if (cursor === undefined) {
      signedRequestLifetimes.cancel("result-read");
      publishAnalysisResultRead({ status: "idle" });
    }
    const workflow = signedRequestLifetimes.begin("result-list");
    const previousResults = analysisResultItemsForScope(
      currentResults,
      scope
    );
    publishAnalysisResults({
      status: "running",
      ...scope,
      results: previousResults,
      ...(cursor === undefined ? {} : { loadingCursor: cursor })
    });
    let requestSnapshot: ReadDeveloperSnapshot | null = null;
    let failurePhase!: ReadFailurePhase;
    try {
      const url = ports.buildJobAnalysisResultListUrl(currentApiClient, {
        jobRef: scope.jobRef,
        limit: JOB_ANALYSIS_RESULT_LIST_MAX_ITEMS,
        ...(cursor === undefined ? {} : { cursor })
      });
      const signed = await buildSignedBodylessContext<"GET">({
        credential: currentCredential.credential,
        url,
        expectedApiOrigin: scope.apiOrigin,
        ports,
        scopeSecrets: paginationRenderSecrets([scope.jobRef], cursor)
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      requestSnapshot = developerSnapshotFromSignedRead("result-list", signed);
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(requestSnapshot);
      }
      failurePhase = "port";
      const result = await ports.runJobAnalysisResultList({
        method: "GET",
        url: signed.signedRequest.url,
        expectedApiOrigin: scope.apiOrigin,
        headers: signed.signedRequest.headers,
        signal: workflow.signal
      });
      failurePhase = "response-processing";
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const update = analysisResultListUpdateFromResult(
        result,
        scope,
        previousResults,
        cursor,
        signed.renderSecrets
      );
      publishAnalysisResults(update.state);
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          ...requestSnapshot,
          ...developerSnapshotFromReadUpdate(
            result,
            update.rejection,
            signed.renderSecrets
          )
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "result-list",
        headers: signed.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const message = requestSnapshot === null
        ? safeSignedActionError(error, "Accepted results could not be requested.")
        : "Accepted results could not be requested.";
      publishAnalysisResults({
        status: "error",
        ...scope,
        results: previousResults,
        ...(cursor === undefined ? {} : { retryCursor: cursor }),
        message
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(
          requestSnapshot === null
            ? null
            : developerSnapshotFromReadFailure(requestSnapshot, failurePhase)
        );
      }
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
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
      currentCredential.credential === null ||
      !previewMatchesCurrentCredential(
        readPreview(),
        currentCredential.revision,
        currentApiClient.origin
      )
    ) return;
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
    const { item } = admitted;
    const jobRef = admitted.scope.jobRef;
    const workflow = signedRequestLifetimes.begin("result-read");
    publishAnalysisResultRead({
      status: "running",
      ...admitted.scope,
      analysisResultRef: item.analysisResultRef
    });
    const expected = {
      jobRef,
      analysisResultRef: item.analysisResultRef,
      resultSchemaId: item.resultSchemaId,
      resultFingerprint: item.resultFingerprint,
      resultByteLength: item.resultByteLength,
      createdAt: item.createdAt
    };
    let requestSnapshot: ReadDeveloperSnapshot | null = null;
    let failurePhase!: ReadFailurePhase;
    try {
      const url = ports.buildJobAnalysisResultReadUrl(currentApiClient, {
        jobRef,
        analysisResultRef: item.analysisResultRef
      });
      const signed = await buildSignedBodylessContext<"GET">({
        credential: currentCredential.credential,
        url,
        expectedApiOrigin: admitted.scope.apiOrigin,
        ports,
        scopeSecrets: [jobRef, item.analysisResultRef, item.resultFingerprint]
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      requestSnapshot = developerSnapshotFromSignedRead("result-read", signed);
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(requestSnapshot);
      }
      failurePhase = "port";
      const result = await ports.runJobAnalysisResultRead(
        {
          method: "GET",
          url: signed.signedRequest.url,
          expectedApiOrigin: admitted.scope.apiOrigin,
          headers: signed.signedRequest.headers,
          signal: workflow.signal
        },
        expected
      );
      failurePhase = "response-processing";
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      publishAnalysisResultRead(
        analysisResultReadStateFromResult(
          result,
          admitted.scope,
          item,
          signed.renderSecrets
        )
      );
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          ...requestSnapshot,
          ...developerSnapshotFromResult(result, signed.renderSecrets)
        });
      }
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "result-read",
        headers: signed.signedRequest.headers,
        status: "httpStatus" in result ? result.httpStatus : result.status
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const message = requestSnapshot === null
        ? safeSignedActionError(error, "Selected result could not be read.")
        : "Selected result could not be read.";
      publishAnalysisResultRead({
        status: "error",
        ...admitted.scope,
        item,
        message
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(
          requestSnapshot === null
            ? null
            : developerSnapshotFromReadFailure(requestSnapshot, failurePhase)
        );
      }
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
  }

  function submitJobCreate() {
    if (
      importMode !== null ||
      projectRef === null ||
      credential === null ||
      !previewMatchesCurrentCredential(
        preview,
        credentialRevision,
        apiClient.origin
      )
    ) return;
    let prepared: PreparedJobCreateAttempt;
    try {
      prepared = prepareJobCreateContext({
        actorRef: credential.principalRef,
        apiClient,
        draft: jobCreateDraft(jobCreate),
        projectRef,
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
    const signing = beginJobCreateSigning(jobCreate, prepared);
    startJobCreateSigning(signing);
    void executeJobCreateSigning(signing);
  }

  function retrySameJobSubmission() {
    if (jobCreateRetry.status !== "ready") return;
    cancelJobCreateObservation();
    const signing = retryJobCreateUnchanged(jobCreateRetry.workflow);
    startJobCreateSigning(signing);
    void executeJobCreateSigning(signing);
  }

  async function executeJobCreateSigning(
    signing: JobCreateSigningWorkflow
  ) {
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
    const workflow = signedRequestLifetimes.begin("job-create");
    if (
      credential === null ||
      !previewMatchesCurrentCredential(preview, credentialRevision, apiClient.origin)
    ) {
      const failed = recordJobCreatePreHandoffFailure(
        signing,
        "Enter a valid HTTPS signing credential before creating a job."
      );
      endJobCreateSigningBeforeHandoff(signing, failed);
      signedRequestLifetimes.releaseController(workflow);
      return;
    }
    if (credential.principalRef !== signing.attempt.actorRef) {
      endJobCreateSigningBeforeHandoff(
        signing,
        recordJobCreatePreHandoffFailure(
          signing,
          `Import a credential for ${signing.attempt.actorRef} before retrying this submission.`
        )
      );
      signedRequestLifetimes.releaseController(workflow);
      return;
    }

    let signedJobCreate: SignedJobCreateContext;
    try {
      signedJobCreate = await buildSignedJobCreateContext({
        credential,
        prepared: signing.attempt,
        expectedApiOrigin: apiClient.origin,
        ports
      });
    } catch (error) {
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      const failed = recordJobCreatePreHandoffFailure(
        signing,
        safeJobCreateActionError(error)
      );
      endJobCreateSigningBeforeHandoff(signing, failed);
      signedRequestLifetimes.releaseController(workflow);
      return;
    }
    if (!signedRequestLifetimes.isCurrent(workflow)) return;

    const requestSnapshot: JobCreateDeveloperSnapshot = {
      owner: "job-create",
      method: signedJobCreate.signedRequest.method,
      url: signedJobCreate.signedRequest.url,
      headers: signedJobCreate.redactedHeaders
    };
    const awaiting = markJobCreateAwaitingConfirmation(signing);
    recordJobCreateHandoffRuntime(
      signing,
      awaiting,
      requestSnapshot,
      currentDeveloperDetailsRunId
    );
    let result: JobCreateResult;
    try {
      armUnloadRecovery();
      result = await ports.runJobCreate({
        method: signedJobCreate.signedRequest.method,
        url: signedJobCreate.signedRequest.url,
        expectedApiOrigin: apiClient.origin,
        headers: signedJobCreate.signedRequest.headers,
        body: signedJobCreate.signedRequest.body,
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
      recordJobCreatePortFailureAndDetails(
        awaiting,
        failureSnapshot,
        currentDeveloperDetailsRunId,
        failureMessage
      );
      verboseLog({
        enabled: verboseLoggingRef.current,
        label: "job-create",
        headers: signedJobCreate.signedRequest.headers,
        status: "unconfirmed"
      });
      return;
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
    if (!signedRequestLifetimes.isCurrent(workflow)) return;

    const nextJobCreate = recordJobCreateResult(
      awaiting,
      result,
      (value) => redactText(value, signedJobCreate.renderSecrets)
    );
    if (nextJobCreate.tag === "committed") {
      signedRequestLifetimes.cancel("job-list");
      publishJobList({ status: "idle" });
      const scope = readCurrentProjectScope();
      applyJobSelection(
        scope !== undefined && scope.projectRef === nextJobCreate.response.projectRef
          ? jobSelectionTarget(scope, nextJobCreate.response.jobRef)
          : undefined
      );
    }
    recordJobCreateSettledAndDetails(
      awaiting,
      nextJobCreate,
      {
        owner: "job-create",
        method: signedJobCreate.signedRequest.method,
        url: signedJobCreate.signedRequest.url,
        headers: signedJobCreate.redactedHeaders,
        ...developerSnapshotFromResult(result, signedJobCreate.renderSecrets)
      },
      currentDeveloperDetailsRunId
    );
    verboseLog({
      enabled: verboseLoggingRef.current,
      label: "job-create",
      headers: signedJobCreate.signedRequest.headers,
      status: "httpStatus" in result ? result.httpStatus : result.status
    });
  }

  function currentJobCreateObservationDecision(): JobCreateObservationDecision {
    return jobCreateObservationDecision(jobCreate, {
      apiOrigin: apiClient.origin,
      actorRef: credential?.principalRef ?? null,
      credentialImportOpen: importMode !== null,
      credentialReady:
        credential !== null &&
        previewMatchesCurrentCredential(
          preview,
          credentialRevision,
          apiClient.origin
        )
    });
  }

  function cancelJobCreateObservation() {
    signedRequestLifetimes.cancel("job-create-observation");
    setJobCreateObservation({ status: "idle" });
    setDeveloperDetails((current) =>
      current?.snapshot.owner === "job-create-observation" ? null : current
    );
  }

  async function checkJobCreateReference() {
    const decision = currentJobCreateObservationDecision();
    const currentCredential = credential;
    if (
      decision.status !== "ready" ||
      currentCredential === null ||
      admitJobCreateObservation(jobCreate, jobCreateObservation).status ===
        "running"
    ) return;
    const { attempt } = decision;
    const currentDeveloperDetailsRunId = beginDeveloperDetailsRun();
    const workflow = signedRequestLifetimes.begin("job-create-observation");
    setJobCreateObservation({ status: "running", attempt });
    let requestSnapshot: ReadDeveloperSnapshot | null = null;
    let failurePhase!: ReadFailurePhase;
    try {
      const url = ports.buildJobReadUrl(apiClient, {
        jobRef: attempt.draft.identity.jobRef
      });
      const signed = await buildSignedBodylessContext<"GET">({
        credential: currentCredential,
        url,
        expectedApiOrigin: apiClient.origin,
        ports,
        scopeSecrets: [
          attempt.actorRef,
          attempt.projectRef,
          attempt.draft.identity.jobRef,
          attempt.draft.identity.operationRef
        ]
      });
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      requestSnapshot = developerSnapshotFromSignedRead(
        "job-create-observation",
        signed
      );
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(requestSnapshot);
      }
      failurePhase = "port";
      const result = await ports.runJobRead({
        method: "GET",
        url: signed.signedRequest.url,
        expectedApiOrigin: apiClient.origin,
        headers: signed.signedRequest.headers,
        signal: workflow.signal
      });
      failurePhase = "response-processing";
      if (!signedRequestLifetimes.isCurrent(workflow)) return;
      if (!jobCreateOwnsRecoveryAttempt(jobCreateRef.current, attempt)) return;
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot({
          ...requestSnapshot,
          ...developerSnapshotFromResult(result, signed.renderSecrets)
        });
      }
      if (result.status === "success") {
        const observed = await observeJobCreateFromSnapshot(
          jobCreateRef.current,
          result.response.job
        );
        if (
          !signedRequestLifetimes.isCurrent(workflow) ||
          !jobCreateOwnsRecoveryAttempt(jobCreateRef.current, attempt)
        ) return;
        setJobCreateRuntime((current) =>
          reconcileJobCreateObservation(current, attempt, observed)
        );
        setJobCreateObservation({ status: "idle" });
        return;
      }
      if (!jobCreateOwnsRecoveryAttempt(jobCreateRef.current, attempt)) return;
      setJobCreateObservation(
        jobCreateObservationFailure(attempt, result, signed.renderSecrets)
      );
    } catch (error) {
      if (
        !signedRequestLifetimes.isCurrent(workflow) ||
        !jobCreateOwnsRecoveryAttempt(jobCreateRef.current, attempt)
      ) return;
      setJobCreateObservation({
        status: "failure",
        attempt,
        message:
          requestSnapshot === null
            ? safeSignedActionError(error, "Job reference could not be checked.")
            : "Job reference could not be checked."
      });
      if (developerDetailsRunId.current === currentDeveloperDetailsRunId) {
        setDeveloperSnapshot(
          requestSnapshot === null
            ? null
            : developerSnapshotFromReadFailure(requestSnapshot, failurePhase)
        );
      }
    } finally {
      signedRequestLifetimes.releaseController(workflow);
    }
  }

  function cancelJobCreatePreparation() {
    if (jobCreate.tag !== "signing") return;
    signedRequestLifetimes.cancel("job-create");
    const failed = recordJobCreatePreHandoffFailure(
      jobCreate,
      jobCreate.resume.tag === "editing"
        ? "Preparation cancelled. Nothing was sent."
        : "Retry preparation cancelled."
    );
    endJobCreateSigningBeforeHandoff(jobCreate, failed);
  }

  function stopWaitingForJobSubmission() {
    if (jobCreate.tag !== "awaiting-confirmation") return;
    signedRequestLifetimes.cancel("job-create");
    const stopped = stopWaitingForJobCreate(jobCreate);
    const revise = (snapshot: JobCreateDeveloperSnapshot) => ({
      ...snapshot,
      outcome: {
        kind: "client" as const,
        cause: "stopped-waiting" as const,
        message: jobCreateMessage(stopped)
      }
    });
    stopWaitingForJobCreateAndReviseDetails(jobCreate, stopped, revise);
    verboseLog({
      enabled: verboseLoggingRef.current,
      label: "job-create",
      status: "stopped-waiting"
    });
  }

  function stopTrackingJobSubmission() {
    if (jobCreate.tag !== "unconfirmed") return;
    changeJobCreateTracking(stopTrackingJobCreate(jobCreate));
  }

  function resumeTrackingJobSubmission() {
    if (
      jobCreate.tag !== "not-tracked" ||
      importMode !== null ||
      new URL(jobCreate.attempt.url).origin !== apiClient.origin ||
      jobCreate.attempt.actorRef !== credential?.principalRef
    ) return;
    changeJobCreateTracking(resumeTrackingJobCreate(jobCreate));
  }

  function startDifferentJobSubmission() {
    if (jobCreate.tag !== "not-tracked" && jobCreate.tag !== "collision") return;
    const nextIdentity = createJobSubmissionIdentity();
    signedRequestLifetimes.cancel("job-create");
    cancelJobCreateObservation();
    replaceJobCreateAndDiscardEvidence(
      startDifferentJobCreate(jobCreate, nextIdentity)
    );
  }

  const currentPreview = deriveCurrentPreview(
    preview,
    credential,
    credentialRevision,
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
  const currentCancellationAuthority: JobCancellationAuthority = {
    scope: currentProjectScope,
    jobList,
    selectedJobRef,
    cancellation: jobCancellation,
    credentialReady: currentPreview.status === "ready",
    credentialImportOpen: importMode !== null
  };
  const cancellationTarget = jobCancellationTarget(
    currentCancellationAuthority
  );
  const cancellationConfirmable =
    prepareCurrentJobCancellation(currentCancellationAuthority) !== undefined;
  const jobCreateObservationAdmission =
    currentJobCreateObservationDecision();
  const admittedJobCreateObservation = admitJobCreateObservation(
    jobCreate,
    jobCreateObservation
  );
  const jobCreateRetry = jobCreateRetryDecision(jobCreate, {
    apiOrigin: apiClient.origin,
    actorRef: credential?.principalRef ?? null,
    credentialImportOpen: importMode !== null,
    scopeRefreshRunning:
      projectDiscovery.status === "running" ||
      analysisKindDiscovery.status === "running"
  });
  const cancellationRetryBlock =
    jobCancellation.status === "unconfirmed"
      ? jobCancellationRetryBlock(jobCancellation, {
          apiOrigin: apiClient.origin,
          actorRef: credential?.principalRef ?? null,
          credentialImportOpen: importMode !== null,
          credentialReady: currentPreview.status === "ready"
        })
      : null;
  const credentialChangeLocked =
    jobCreateLocksCredential(jobCreate) ||
    jobCancellationLocksCredential(jobCancellation);
  const tabLocalMutationRecovery =
    jobCreateHasTabLocalRecovery(jobCreate) ||
    hasUnresolvedJobCancellationEvidence(jobCancellation);
  useLayoutEffect(() => {
    syncUnloadRecoveryListener(tabLocalMutationRecovery);
  }, [tabLocalMutationRecovery, syncUnloadRecoveryListener]);
  useLayoutEffect(
    () => () => syncUnloadRecoveryListener(false),
    [syncUnloadRecoveryListener]
  );
  const currentJobCreateDraft = jobCreateDraft(jobCreate);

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
              Your private signing key stays only in this page's memory until
              refresh or close. It is never stored or sent to the API.
            </p>
            <p
              id="credential-import-status"
              className="credential-status"
              role="status"
            >
              {credentialImportStatus(credential, importMode, importError, importing)}
            </p>
            {credential === null || importMode !== null ? (
              <>
                {importMode === "file" ? (
                  <label className="field" htmlFor="credential-file">
                    <span>API client-signing JSON</span>
                    <input
                      id="credential-file"
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={(event) => void handleCredentialFileChange(event)}
                      disabled={importing || credentialChangeLocked}
                    />
                  </label>
                ) : null}
                <div className="credential-actions">
                  {importMode !== "paste" ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => beginCredentialImport("paste")}
                      disabled={importing || credentialChangeLocked}
                    >
                      Paste JSON
                    </button>
                  ) : null}
                  {importMode === "file" && (credential !== null || importing) ? (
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
                {importMode === "paste" ? (
                  <div className="paste-import">
                    <label className="preview-block" htmlFor="credential-json">
                      <span>Credential JSON</span>
                      <textarea
                        id="credential-json"
                        ref={pasteInputRef}
                        autoComplete="off"
                        value={pastedJson}
                        onChange={handlePastedJsonChange}
                        disabled={importing || credentialChangeLocked}
                      />
                    </label>
                    <div className="credential-actions">
                      <button
                        type="button"
                        className="primary-button"
                        onClick={submitPastedCredential}
                        disabled={!canSubmitPastedCredential()}
                      >
                        {importing ? "Importing credential" : "Import pasted JSON"}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={cancelCredentialImport}
                        disabled={credentialChangeLocked}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <fieldset className="credential-summary">
                <legend>Loaded credential</legend>
                <dl className="preview-facts">
                  <div>
                    <dt>Credential ID</dt>
                    <dd>{credential.credentialId}</dd>
                  </div>
                  <div>
                    <dt>Signing</dt>
                    <dd>Ed25519 ready / session-only</dd>
                  </div>
                </dl>
                <div className="credential-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    ref={replaceButtonRef}
                    onClick={() => beginCredentialImport("file")}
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
                    onClick={forgetCredential}
                    disabled={credentialChangeLocked}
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
              </fieldset>
            )}
            {importError !== null ? (
              <p id="credential-import-error" className="credential-error" role="alert">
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
          <span>Signing preview</span>
          <strong role="status">
            {currentPreview.status === "ready"
              ? "Ready"
              : currentPreview.status === "loading"
                ? "Preparing"
                : "Unavailable"}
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
        <p className="ambiguous-submission-warning" role="alert">
          Exact retry details exist only in this tab. Reloading or closing it
          discards mutation recovery, even if you re-import the credential.
        </p>
      ) : null}
      <WorkspacePanel
        preview={currentPreview}
        currentPrincipalRef={credential?.principalRef ?? null}
        currentProjectScope={currentProjectScope}
        currentJobScope={currentJobScope}
        authenticationVerification={authenticationVerification}
        projectDiscovery={projectDiscovery}
        analysisKindDiscovery={analysisKindDiscovery}
        projectRef={projectRef}
        apiOrigin={apiClient.origin}
        jobList={jobList}
        selectedJobRef={selectedJobRef}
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
        credentialImportOpen={importMode !== null}
        verboseLogging={verboseLogging}
        developerSnapshot={developerSnapshot}
        developerMutationRunId={developerDetails?.mutationRunId}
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
        onBeginJobCancellation={beginJobCancellation}
        onKeepSelectedJob={keepSelectedJob}
        onConfirmJobCancellation={confirmJobCancellation}
        onRetryJobCancellation={retryJobCancellation}
        onStopWaitingForJobCancellation={stopWaitingForJobCancellation}
        onCancelJobCancellationPreparation={cancelJobCancellationPreparation}
        onStopTrackingJobCancellation={stopTrackingJobCancellation}
        onAcceptCancelledJobWithoutReceipt={acceptCancelledJobWithoutReceipt}
        onResumeTrackingJobCancellation={resumeTrackingJobCancellation}
        onRefreshResults={() => {
          if (currentJobScope !== undefined) {
            void runAnalysisResultListForSelectedJob(refreshTarget(currentJobScope));
          }
        }}
        onLoadMoreResults={(page) => void runAnalysisResultListForSelectedJob(page)}
        onOpenResult={(read) => void openAnalysisResult(read)}
        onJobCreateSpecificationChange={updateJobCreateSpecification}
        onRetrySameJobSubmission={retrySameJobSubmission}
        onCheckJobReference={() => void checkJobCreateReference()}
        onCancelJobCreatePreparation={cancelJobCreatePreparation}
        onStopWaitingForJobSubmission={stopWaitingForJobSubmission}
        onStopTrackingJobSubmission={stopTrackingJobSubmission}
        onResumeTrackingJobSubmission={resumeTrackingJobSubmission}
        onStartDifferentJobSubmission={startDifferentJobSubmission}
        onStartNewJobSubmission={startNewJobSubmission}
        onRunJobCreate={submitJobCreate}
        onVerboseLoggingChange={setVerboseLogging}
      />
    </section>
  );
}

function WorkspacePanel({
  preview,
  currentPrincipalRef,
  currentProjectScope,
  currentJobScope,
  authenticationVerification,
  projectDiscovery,
  analysisKindDiscovery,
  projectRef,
  apiOrigin,
  jobList,
  selectedJobRef,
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
  developerSnapshot,
  developerMutationRunId,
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
  onBeginJobCancellation,
  onKeepSelectedJob,
  onConfirmJobCancellation,
  onRetryJobCancellation,
  onCancelJobCancellationPreparation,
  onStopWaitingForJobCancellation,
  onStopTrackingJobCancellation,
  onAcceptCancelledJobWithoutReceipt,
  onResumeTrackingJobCancellation,
  onRefreshResults,
  onLoadMoreResults,
  onOpenResult,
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
  preview: PreviewState;
  currentPrincipalRef: string | null;
  currentProjectScope: ProjectRequestScope | undefined;
  currentJobScope: JobRequestScope | undefined;
  authenticationVerification: AuthenticationVerificationState;
  projectDiscovery: ProjectDiscoveryState;
  analysisKindDiscovery: AnalysisKindDiscoveryState;
  projectRef: ResourceRef | null;
  apiOrigin: string;
  jobList: JobListState;
  selectedJobRef: JobRef | null;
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
  developerSnapshot: DeveloperSnapshot | null;
  developerMutationRunId: number | undefined;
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
  onBeginJobCancellation: (target: JobCancellationTarget) => void;
  onKeepSelectedJob: () => void;
  onConfirmJobCancellation: () => void;
  onRetryJobCancellation: () => void;
  onCancelJobCancellationPreparation: () => void;
  onStopWaitingForJobCancellation: () => void;
  onStopTrackingJobCancellation: () => void;
  onAcceptCancelledJobWithoutReceipt: () => void;
  onResumeTrackingJobCancellation: () => void;
  onRefreshResults: () => void;
  onLoadMoreResults: (page: AnalysisResultPageTarget) => void;
  onOpenResult: (read: AnalysisResultReadTarget) => void;
  onJobCreateSpecificationChange: (specificationJson: string) => void;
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
  const visibleMutationEvidence = (
    ["job-create", "job-cancellation"] as const
  ).flatMap((owner) => {
    const record = mutationDeveloperEvidence[owner];
    if (record === undefined) return [];
    const visible: Array<{
      owner: MutationOwner;
      kind: "unresolved" | "latest";
      trace: MutationTrace<MutationDeveloperSnapshot>;
    }> = [];
    if (
      record.unresolved !== undefined &&
      record.unresolved.mutationRunId !== developerMutationRunId
    ) {
      visible.push({ owner, kind: "unresolved", trace: record.unresolved });
    }
    if (
      record.latest.mutationRunId !== developerMutationRunId &&
      record.latest.mutationRunId !== record.unresolved?.mutationRunId
    ) {
      visible.push({ owner, kind: "latest", trace: record.latest });
    }
    return visible;
  });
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
          : "Looks up the preserved Job reference without resubmitting.";
  const jobCreateStatusMessage =
    jobCreateRetry.status === "blocked"
      ? jobCreateRetryBlockedMessage(jobCreateRetry)
      : jobCreateMessage(jobCreate);
  const jobCreateNextActionRef = useRef<HTMLButtonElement>(null);
  const jobCreateEditingRef = useRef<HTMLTextAreaElement>(null);
  const jobCreateRecoveryStatusRef = useRef<HTMLSpanElement>(null);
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
      (jobCreateNextActionRef.current ?? jobCreateRecoveryStatusRef.current)?.focus();
    } else if (jobCreate.tag === "awaiting-confirmation") {
      jobCreateNextActionRef.current?.focus();
    }
  }, [jobCreate.tag, preview.status]);

  if (preview.status === "idle") {
    return null;
  }

  if (preview.status === "https-required") {
    return (
      <section className="preview-panel" aria-label="Signing preview">
        <h2>Signing preview</h2>
        <p>Signed requests require an HTTPS API origin.</p>
      </section>
    );
  }

  if (preview.status === "loading") {
    return (
      <section className="preview-panel" aria-label="Signing preview">
        <h2>Signing preview</h2>
        <p role="status">
          Preparing signing preview.
        </p>
      </section>
    );
  }

  if (preview.status === "invalid") {
    return (
      <section className="preview-panel" aria-label="Signing preview">
        <h2>Signing preview</h2>
        <p>{preview.message}</p>
      </section>
    );
  }

  const jobCreateDraftLocked = !jobCreateCanEdit(jobCreate);
  const scopeLocked = !jobCreateCanChangeScope(jobCreate);
  const jobCreateProjectRef =
    jobCreate.tag === "editing" ? projectRef : jobCreate.attempt.projectRef;
  const frozenRecoveryProjectRef =
    (jobCreate.tag === "unconfirmed" || jobCreate.tag === "not-tracked") &&
    projectRef === null
      ? jobCreate.attempt.projectRef
      : null;
  const retainedJobList =
    jobList.status === "success" || jobList.status === "running"
      ? jobList.response
      : "response" in jobList
        ? jobList.response ?? null
        : null;
  const selectedJob =
    retainedJobList?.jobs.find((job) => job.jobRef === selectedJobRef) ?? null;
  const listCurrent = isCurrentJobList(jobList, currentProjectScope);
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

  return (
    <section className="preview-panel" aria-label="NMR workspace">
      <h2>Workspace</h2>
      <dl className="preview-facts">
        <div>
          <dt>Signing principal</dt>
          <dd>{currentPrincipalRef}</dd>
        </div>
        <div>
          <dt>Credential ID</dt>
          <dd>{preview.credentialId}</dd>
        </div>
        <div>
          <dt>Public key fingerprint</dt>
          <dd>{preview.fingerprint}</dd>
        </div>
      </dl>
      <details className="signing-diagnostics">
        <summary>Signing diagnostics</summary>
        <dl className="preview-facts">
          <div>
            <dt>Verification URL</dt>
            <dd>{preview.verificationUrl}</dd>
          </div>
        </dl>
        <label className="preview-block">
          <span>Signature base</span>
          <textarea readOnly value={preview.signatureBase} />
        </label>
        <label className="preview-block">
          <span>Headers to sign</span>
          <textarea
            readOnly
            value={JSON.stringify(preview.headersToSign, null, 2)}
          />
        </label>
      </details>
      <div className="workflow-actions">
        <button
          type="button"
          className="primary-button"
          onClick={onVerifyAuthentication}
          disabled={authenticationVerification.status === "running"}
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
              disabled={projectDiscovery.status === "running" || scopeLocked}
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
              disabled={scopeLocked}
              onSelect={onProjectRefChange}
              onLoadMore={onLoadMoreProjects}
            />
            {projectRef !== null ? (
              <AnalysisKindDiscoveryView
                state={analysisKindDiscovery}
                selectedAnalysisKindRef={jobCreateDraft.analysisKindRef}
                disabled={scopeLocked}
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
          <span>specification JSON</span>
          <textarea
            ref={jobCreateEditingRef}
            value={jobCreateDraft.specificationJson}
            readOnly={jobCreateDraftLocked}
            onChange={(event) =>
              onJobCreateSpecificationChange(event.currentTarget.value)
            }
          />
        </label>
        <div className="workflow-actions" ref={jobCreateActionGroupRef}>
          {jobCreate.tag === "unconfirmed" ||
          jobCreate.tag === "not-tracked" ? (
            <>
              <button
                type="button"
                className="secondary-button"
                onClick={onCheckJobReference}
                aria-describedby="job-create-observation-status"
                disabled={
                  jobCreateObservation.status === "running" ||
                  jobCreateObservationDecision.status !== "ready"
                }
              >
                {jobCreateObservation.status === "running"
                  ? "Checking Job reference"
                  : "Check Job reference"}
              </button>
              <span id="job-create-observation-status" role="status">
                {jobCreateObservationStatus}
              </span>
            </>
          ) : null}
          {jobCreate.tag === "unconfirmed" ? (
            <>
              <button
                type="button"
                className="primary-button"
                ref={jobCreateRetryAllowed ? jobCreateNextActionRef : undefined}
                onClick={onRetrySameJobSubmission}
                disabled={!jobCreateRetryAllowed}
              >
                Retry same submission
              </button>
              <span className="ambiguous-submission-warning">
                Uses the preserved Job and operation identifiers. Starting a
                different submission could duplicate a Job whose response was lost.
              </span>
              <button
                type="button"
                className="secondary-button"
                onClick={onStopTrackingJobSubmission}
              >
                Stop tracking submission
              </button>
            </>
          ) : jobCreate.tag === "not-tracked" ? (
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
              >
                Start different submission
              </button>
              <span className="ambiguous-submission-warning">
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
              <button type="button" className="primary-button" disabled>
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
              <button type="button" className="primary-button" disabled>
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
            <button
              type="button"
              className="primary-button"
              ref={jobCreateNextActionRef}
              onClick={onRunJobCreate}
              disabled={
                projectRef === null ||
                jobCreateDraft.analysisKindRef === null ||
                projectDiscovery.status === "running" ||
                analysisKindDiscovery.status === "running" ||
                credentialImportOpen
              }
            >
              Create job
            </button>
          )}
          <span
            role="status"
            ref={
              jobCreate.tag === "unconfirmed" && !jobCreateRetryAllowed
                ? jobCreateRecoveryStatusRef
                : undefined
            }
            tabIndex={
              jobCreate.tag === "unconfirmed" && !jobCreateRetryAllowed
                ? -1
                : undefined
            }
          >
            {jobCreateStatusMessage}
          </span>
        </div>
        <JobCreateResultView jobCreate={jobCreate} />
      </section>
      <section className="job-list-panel" aria-label="Job list">
        <div className="job-list-controls">
          <p>Selected project: <strong>{projectRef ?? "None"}</strong></p>
          <button
            type="button"
            className="secondary-button"
            onClick={onRunJobList}
            disabled={jobList.status === "running" || projectRef === null}
          >
            {jobList.status === "running" ? "Listing jobs" : "List jobs"}
          </button>
        </div>
        <JobListResultView
          jobList={jobList}
          selectedJobRef={selectedJobRef}
          onSelectJob={onSelectJob}
          onLoadMore={onLoadMoreJobs}
          onRetry={onRunJobList}
        />
        <JobCancellationPanel
          selectedJob={selectedJob}
          selectedJobRef={selectedJobRef}
          state={jobCancellation}
          beginTarget={jobCancellationTarget}
          confirmationAllowed={jobCancellationConfirmable}
          retryBlock={cancellationRetryBlock}
          currentApiOrigin={apiOrigin}
          currentPrincipalRef={currentPrincipalRef}
          listCurrent={listCurrent}
          cancellationLifecycleCancelled={cancellationLifecycleCancelled}
          credentialImportOpen={credentialImportOpen}
          onBegin={onBeginJobCancellation}
          onKeep={onKeepSelectedJob}
          onConfirm={onConfirmJobCancellation}
          onRetry={onRetryJobCancellation}
          onCancelPreparation={onCancelJobCancellationPreparation}
          onStopWaiting={onStopWaitingForJobCancellation}
          onStopTracking={onStopTrackingJobCancellation}
          onAcceptCancelledWithoutReceipt={onAcceptCancelledJobWithoutReceipt}
          onResumeTracking={onResumeTrackingJobCancellation}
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
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={verboseLogging}
              onChange={(event) => onVerboseLoggingChange(event.currentTarget.checked)}
            />
            <span>Verbose console logging</span>
          </label>
          <label className="preview-block">
            <span>Request and response details</span>
            <textarea
              readOnly
              aria-label="Request and response details"
              value={developerSnapshotText(developerSnapshot)}
            />
          </label>
          {visibleMutationEvidence.map(({ owner, kind, trace }) => (
            <label className="preview-block" key={`${owner}:${kind}`}>
              <span>
                {kind === "unresolved"
                  ? owner === "job-create"
                    ? "Unresolved Job submission evidence"
                    : "Unresolved Job cancellation evidence"
                  : owner === "job-create"
                    ? "Latest Job submission attempt details"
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
        <p>
          Submission verified in Jobs: {jobCreate.snapshot.jobRef}. The original
          create receipt was not recovered.
        </p>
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
  selectedProjectRef: ResourceRef | null;
  disabled: boolean;
  onSelect: (target: ProjectSelectionTarget) => void;
  onLoadMore: (page: ProjectPageTarget) => void;
}) {
  const projects =
    state.status === "idle" ? [] : state.projects;
  const page = projectPageTarget(state);
  const pageActionVisible = page !== undefined ||
    (state.status === "running" && state.loadingCursor !== undefined);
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
      <p role="status">
        {state.status === "running" && state.loadingCursor !== undefined
          ? `Loading more projects; ${projects.length} visible.`
          : `${projects.length} project${projects.length === 1 ? "" : "s"} visible.`}
      </p>
      <label className="field" htmlFor="project-scope">
        <span>Project</span>
        <select
          id="project-scope"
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
          disabled={disabled}
          aria-disabled={disabled || state.status === "running"}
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
      <p role="status">
        {state.status === "running" && state.loadingCursor !== undefined
          ? `Loading more analysis kinds; ${kinds.length} visible.`
          : `${kinds.length} enabled analysis kind${kinds.length === 1 ? "" : "s"} visible. Submission permission is checked when the Job is created.`}
      </p>
      <label className="field" htmlFor="analysis-kind-scope">
        <span>Analysis kind</span>
        <select
          id="analysis-kind-scope"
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
          disabled={disabled}
          aria-disabled={disabled || state.status === "running"}
        >
          {state.status === "running" ? "Loading more analysis kinds" : "Load more analysis kinds"}
        </button>
      ) : null}
    </div>
  );
}

function previewMatchesCurrentCredential(
  preview: PreviewState,
  credentialRevision: number,
  apiOrigin: string
): preview is Extract<PreviewState, { status: "ready" }> {
  return (
    preview.status === "ready" &&
    preview.credentialRevision === credentialRevision &&
    preview.apiOrigin === apiOrigin
  );
}

function deriveCurrentPreview(
  preview: PreviewState,
  credential: ImportedSigningCredential | null,
  credentialRevision: number,
  apiOrigin: string
): PreviewState {
  if (credential === null) {
    return { status: "idle" };
  }
  if (apiOrigin.startsWith("http://")) {
    return { status: "https-required" };
  }
  if (
    (preview.status === "ready" ||
      preview.status === "loading" ||
      preview.status === "invalid") &&
    preview.credentialRevision === credentialRevision &&
    preview.apiOrigin === apiOrigin
  ) {
    return preview;
  }
  return {
    status: "loading",
    credentialRevision,
    apiOrigin
  };
}

function JobCancellationPanel({
  selectedJob,
  selectedJobRef,
  state,
  beginTarget,
  confirmationAllowed,
  retryBlock,
  currentApiOrigin,
  currentPrincipalRef,
  listCurrent,
  cancellationLifecycleCancelled,
  credentialImportOpen,
  onBegin,
  onKeep,
  onConfirm,
  onRetry,
  onCancelPreparation,
  onStopWaiting,
  onStopTracking,
  onAcceptCancelledWithoutReceipt,
  onResumeTracking
}: {
  selectedJob: JobListItem | null;
  selectedJobRef: JobRef | null;
  state: JobCancellationState;
  beginTarget: JobCancellationTarget | undefined;
  confirmationAllowed: boolean;
  retryBlock: JobCancellationRetryBlock | null;
  currentApiOrigin: string;
  currentPrincipalRef: string | null;
  listCurrent: boolean;
  cancellationLifecycleCancelled: boolean;
  credentialImportOpen: boolean;
  onBegin: (target: JobCancellationTarget) => void;
  onKeep: () => void;
  onConfirm: () => void;
  onRetry: () => void;
  onCancelPreparation: () => void;
  onStopWaiting: () => void;
  onStopTracking: () => void;
  onAcceptCancelledWithoutReceipt: () => void;
  onResumeTracking: () => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const focusOwned = useFocusOwnership(panelRef);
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
  return (
    <section
      ref={panelRef}
      className="job-cancellation-panel"
      aria-label="Job lifecycle"
      tabIndex={-1}
    >
      <h3>Job lifecycle</h3>
      {selectedJob === null ? (
        <p role="status">
          {selectedJobRef === null
            ? "Choose a Job to inspect its lifecycle actions."
            : `Job ${selectedJobRef} is not in the current page. Load or refresh Jobs to verify its lifecycle state.`}
        </p>
      ) : (
        <dl className="preview-facts selected-scope-facts">
          <div><dt>Job</dt><dd>{selectedJob.jobRef}</dd></div>
          <div><dt>Status</dt><dd>{jobStateLabel(selectedJob.state)}</dd></div>
        </dl>
      )}

      {state.status !== "idle" ? (
        <h4
          id={
            state.status === "confirming"
              ? "job-cancellation-confirmation-title"
              : undefined
          }
        >
          Cancellation for {stateAttempt?.jobRef}
        </h4>
      ) : null}

      {state.status === "confirming" ? (
        <div
          className="workflow-actions"
          role="group"
          aria-labelledby="job-cancellation-confirmation-title"
          aria-describedby="job-cancellation-confirmation-description"
        >
          <p id="job-cancellation-confirmation-description">
            Cancel <strong>{state.intent.jobRef}</strong>? Cancellation is permanent.
            It prevents new productive provider work but does not stop a provider
            process already running or remove accepted results.
          </p>
          {state.previous === undefined ? null : (
            <p role="alert">
              Confirming will abandon recovery and evidence for the unresolved
              cancellation of <strong>{state.previous.jobRef}</strong>, even if
              this new cancellation cannot be prepared.
            </p>
          )}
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
              restoreCancelFocus.current = state.previous === undefined;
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
          <p role="status">Cancelling {state.jobRef}.</p>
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
            Cancellation for <strong>{state.jobRef}</strong>: {cancellationLifecycleCancelled
              ? "Jobs confirms this Job is cancelled, but its exact cancellation receipt remains unverified. Retry the same cancellation to attempt receipt recovery, or continue without a receipt."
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
          {retryBlock === "credential-import" ? (
            <p role="status">
              Finish or cancel credential replacement before retrying.
            </p>
          ) : null}
          {retryBlock === "credential-not-ready" ? (
            <p role="status">
              Wait for the signing credential to become ready before retrying.
            </p>
          ) : null}
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              if (cancellationLifecycleCancelled) {
                panelRef.current?.focus();
                onAcceptCancelledWithoutReceipt();
              } else {
                onStopTracking();
              }
            }}
            ref={retryBlock === null ? undefined : nextActionRef}
          >
            {cancellationLifecycleCancelled
              ? "Accept cancelled state without receipt"
              : "Stop tracking cancellation"}
          </button>
          {cancellationLifecycleCancelled ? (
            <p role="status">
              Accepting the cancelled state stops receipt recovery and clears
              the retained unresolved request evidence.
            </p>
          ) : null}
        </div>
      ) : state.status === "committed" ? (
        <div ref={outcomeRef} tabIndex={-1}>
          <p role="status">
            {state.response.replayed
              ? "Cancellation already recorded for"
              : "Job cancelled:"}{" "}
            <strong>{state.jobRef}</strong>. The API will not admit new productive
            provider work for this Job.
          </p>
          <p>Cancelled at {state.response.cancelledAt}</p>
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
          <p role="alert">
            Cancellation for <strong>{state.jobRef}</strong>: {state.message}
          </p>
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
        </div>
      ) : state.status === "rejected" || state.status === "invalid" ? (
        <div ref={outcomeRef} tabIndex={-1}>
          <p role="alert">
            Cancellation for <strong>{state.jobRef}</strong>: {state.message}
          </p>
        </div>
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
      ) : selectedJob?.state === "cancelled" && state.status === "idle" ? (
        <p role="status">This Job is cancelled.</p>
      ) : selectedJob?.state === "submitted" && !listCurrent ? (
        <p role="status">
          Refresh Jobs successfully before starting a cancellation from retained data.
        </p>
      ) : null}
    </section>
  );
}

function JobListResultView({
  jobList,
  selectedJobRef,
  onSelectJob,
  onLoadMore,
  onRetry
}: {
  jobList: JobListState;
  selectedJobRef: JobRef | null;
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
            Retry jobs
          </button>
        </div>
      ) : null}
      <p role="status">
        {jobList.status === "running" && jobList.loadingCursor !== undefined
          ? `Loading more Jobs; ${response?.jobs.length ?? 0} shown.`
          : jobList.status === "running"
            ? `Refreshing Jobs; ${response?.jobs.length ?? 0} previously verified shown.`
            : failureMessage !== null && response !== null
              ? `Refresh failed; ${response.jobs.length} previously verified Job${response.jobs.length === 1 ? "" : "s"} shown.`
              : `${response?.jobs.length ?? 0} Job${response?.jobs.length === 1 ? "" : "s"} shown.`}
      </p>
      {response !== null && response.jobs.length > 0 ? (
        <ul role="radiogroup" aria-label="Select a Job">
          {response.jobs.map((job) => (
            <li key={job.jobRef}>
              <label>
                <input
                  type="radio"
                  name="selected-job"
                  checked={selectedJobRef === job.jobRef}
                  onChange={() => {
                    const target = retainedJobSelectionTarget(jobList, job.jobRef);
                    if (target !== undefined) onSelectJob(target);
                  }}
                />
                <strong>{job.jobRef}</strong>
                <span>
                  Created {job.createdAt}; {job.analysisKindRef}; Status: {jobStateLabel(job.state)}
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
            if (jobList.status !== "running" && pageTarget !== undefined) {
              onLoadMore(pageTarget);
            }
          }}
          aria-disabled={jobList.status === "running"}
        >
          {jobList.status === "running" ? "Loading more jobs" : "Load more jobs"}
        </button>
      ) : null}
    </div>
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
  const signedRequest = await ports.signSigningMaterial(
    credential,
    signingMaterial.material
  );
  if (
    signedRequest.method !== method ||
    signedRequest.url !== url ||
    signedRequest.body !== undefined
  ) {
    throw new Error("Signed bodyless request changed its method, URL, or body.");
  }
  assertSignedRequestApiOrigin(signedRequest.url, expectedApiOrigin);
  return {
    signedRequest: signedRequest as SignedBodylessContext<Method>["signedRequest"],
    redactedHeaders: redactHeaderPreview(signedRequest.headers),
    renderSecrets: [
      ...signingMaterial.renderSecrets,
      ...scopeSecrets,
      ...Object.values(signedRequest.headers)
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
  projectRef: string;
  ports: WorkspacePorts;
}): PreparedJobCreateAttempt {
  const specification = parseJobSpecificationJson(draft.specificationJson);
  if (draft.identity === null) {
    throw new Error("Job-create identity is not ready.");
  }
  if (draft.analysisKindRef === null) {
    throw new Error("Job-create analysis kind is not selected.");
  }
  const { jobRef, operationRef } = draft.identity;
  const body = ports.buildUnsignedJobCreateBody({
    jobRef,
    operationRef,
    projectRef,
    analysisKindRef: draft.analysisKindRef,
    specification
  });
  const url = ports.buildJobCreateUrl(apiClient);
  return {
    actorRef,
    draft: {
      ...draft,
      identity: draft.identity,
      analysisKindRef: draft.analysisKindRef
    },
    projectRef,
    body,
    specification,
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
  const { body, draft, specification, url } = prepared;
  const signingMaterial = await buildSigningMaterialContext({
    method: "POST",
    credentialId: credential.credentialId,
    url,
    body,
    contentType: "application/json",
    ports
  });
  const signedRequest = await ports.signSigningMaterial(
    credential,
    signingMaterial.material
  );

  if (signedRequest.method !== "POST") {
    throw new Error("Job-create signing produced a non-POST request.");
  }
  if (signedRequest.url !== url) {
    throw new Error("Job-create signing changed the request URL.");
  }
  assertSignedRequestApiOrigin(signedRequest.url, expectedApiOrigin);
  const signedBody = signedRequest.body;
  if (typeof signedBody !== "string") {
    throw new Error("Job-create signing produced a POST request without a string body.");
  }
  if (signedBody !== body) {
    throw new Error("Job-create signing changed the request body.");
  }
  const signedPostRequest = {
    method: "POST" as const,
    url: signedRequest.url,
    headers: signedRequest.headers,
    body: signedBody,
    coveredComponents: signedRequest.coveredComponents,
    nonce: signedRequest.nonce,
    created: signedRequest.created,
    expires: signedRequest.expires
  };
  return {
    signedRequest: signedPostRequest,
    redactedHeaders: redactHeaderPreview(signedRequest.headers),
    renderSecrets: jobCreateRenderSecrets({
      signingSecrets: signingMaterial.renderSecrets,
      signedHeaders: signedRequest.headers,
      body: signedBody,
      rawSpecificationJson: draft.specificationJson,
      specification,
      attempt: prepared
    })
  };
}

async function buildSigningMaterialContext({
  method = "GET",
  credentialId,
  url,
  body,
  contentType,
  ports
}: {
  method?: "GET" | "POST" | "PUT";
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

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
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

async function readBlobText(blob: Blob, signal?: AbortSignal): Promise<string> {
  if (typeof FileReader !== "undefined") {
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
      reader.readAsText(blob);
    });
  }

  if (signal?.aborted) {
    throw new Error("Credential file read was aborted.");
  }
  const blobWithText = blob as Blob & { text?: () => Promise<string> };
  if (typeof blobWithText.text === "function") {
    const text = await blobWithText.text();
    if (signal?.aborted) {
      throw new Error("Credential file read was aborted.");
    }
    return text;
  }
  if (typeof blob.arrayBuffer === "function") {
    const text = new TextDecoder().decode(await blob.arrayBuffer());
    if (signal?.aborted) {
      throw new Error("Credential file read was aborted.");
    }
    return text;
  }
  throw new Error("Credential file could not be read.");
}

function safeCredentialImportError(error: unknown): string {
  if (error instanceof ClientSigningImportError) {
    return error.message;
  }
  return "Client-signing credential import failed. The document could not be imported.";
}

function credentialImportStatus(
  credential: ImportedSigningCredential | null,
  importMode: "file" | "paste" | null,
  importError: string | null,
  importing: boolean
): string {
  if (importing) {
    return "Importing credential.";
  }
  if (importError !== null) {
    return "Credential import failed.";
  }
  if (credential !== null && importMode === null) {
    return "Credential loaded.";
  }
  return "Choose a JSON file or paste a credential.";
}

function safeSignedActionError(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) {
    return fallback;
  }
  const safeMessages = new Set([
    "Project reference is required for the job-list query."
  ]);
  return safeMessages.has(error.message) ? error.message : fallback;
}

function safeDiscoveryActionError(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) return fallback;
  const safeMessages = new Set([
    "Project reference is required for the AnalysisKind-list query."
  ]);
  return safeMessages.has(error.message) ? error.message : fallback;
}

function safeJobCreateActionError(error: unknown): string {
  const fallback = "Job create could not be signed.";
  if (!(error instanceof Error)) {
    return fallback;
  }
  const safeMessages = new Set([
    "Job-create identity is not ready.",
    "Job-create analysis kind is not selected.",
    "Job-create job_ref must match the API JobRef contract.",
    "Job-create operation_ref must be public non-empty text.",
    "Job-create project_ref must be public non-empty text.",
    "Job-create analysis_kind_ref must match the API AnalysisKindRef contract.",
    "Job-create body exceeds the API contract body budget.",
    "Job-create specification exceeds the API contract canonical envelope budget.",
    "Job-create specification must be valid JSON.",
    "Job-create specification must not contain duplicate object names.",
    "Job-create specification must be a JSON integer tree.",
    "Job-create specification strings must be valid Unicode.",
    "Job-create specification object names must be valid Unicode.",
    `Job-create specification exceeds the API contract nesting-depth limit of ${getJobSpecificationMaxDepth()}.`
  ]);
  return safeMessages.has(error.message) ? error.message : fallback;
}

function collectJsonIntegerTreeStringLeaves(
  value: JsonIntegerTree
): string[] {
  if (typeof value === "string") {
    return value === "" ? [] : [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap(collectJsonIntegerTreeStringLeaves);
  }
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap(collectJsonIntegerTreeStringLeaves);
  }
  return [];
}

function jobCreateRenderSecrets({
  signingSecrets,
  signedHeaders,
  body,
  rawSpecificationJson,
  specification,
  attempt
}: {
  signingSecrets: readonly string[];
  signedHeaders: Record<string, string>;
  body: string;
  rawSpecificationJson: string;
  specification: JsonIntegerTree;
  attempt: PreparedJobCreateAttempt;
}): string[] {
  const serializedSpecification =
    serializeJsonIntegerTreeInPropertyOrder(specification);
  // redactText is substring based. Keep full body-bearing values protected, but
  // only redact high-entropy fragments so short values like "id" or "nmr" do
  // not erase useful API problem titles.
  return [
    ...signingSecrets,
    ...Object.values(signedHeaders),
    ...nonEmptySecrets([body, rawSpecificationJson, serializedSpecification]),
    ...collectJsonIntegerTreeStringLeaves(specification).filter(
      isHighSignalTextSecret
    ),
    ...[
      attempt.draft.identity.jobRef,
      attempt.draft.identity.operationRef,
      attempt.projectRef,
      attempt.draft.analysisKindRef
    ].filter(isHighSignalIdentifierSecret)
  ];
}

function nonEmptySecrets(values: readonly string[]): string[] {
  return values.filter((value) => value !== "");
}

function isHighSignalTextSecret(value: string): boolean {
  return value.length >= 8;
}

function isHighSignalIdentifierSecret(value: string): boolean {
  return value.length >= 8 || /^[A-Za-z][A-Za-z0-9_-]*:.+$/.test(value);
}

function jobListRenderSecrets(projectRef: string): string[] {
  if (!isHighSignalIdentifierSecret(projectRef)) {
    return [];
  }
  return [projectRef, encodeQueryComponent(projectRef)];
}

function paginationRenderSecrets(
  scopeSecrets: readonly string[],
  cursor: string | undefined
): string[] {
  return cursor === undefined ? [...scopeSecrets] : [...scopeSecrets, cursor];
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
      title: redactText(result.problem.title, secrets)
    };
  }
  return {
    status: "problem",
    httpStatus: result.httpStatus,
    title: redactText(result.problem.title, secrets)
  };
}

function developerSnapshotFromSignedRead(
  owner: ReadDeveloperOwner,
  signed: SignedBodylessContext<"GET">,
  sensitiveQueryNames: readonly string[] = []
): ReadDeveloperSnapshot {
  return {
    owner,
    method: signed.signedRequest.method,
    url: developerSnapshotUrl(
      signed.signedRequest.url,
      signed.renderSecrets,
      sensitiveQueryNames
    ),
    headers: signed.redactedHeaders
  };
}

function developerSnapshotFromReadFailure(
  requestSnapshot: ReadDeveloperSnapshot,
  phase: ReadFailurePhase
): ReadDeveloperSnapshot {
  const portFailed = phase === "port";
  return {
    ...requestSnapshot,
    outcome: {
      kind: "client",
      cause: portFailed ? "port-failure" : "response-processing-failure",
      message: portFailed
        ? `The ${requestSnapshot.owner} port failed after signed request handoff.`
        : `The ${requestSnapshot.owner} response could not be processed.`
    }
  };
}

function developerSnapshotFromResult(
  result:
    | AuthenticationVerificationResult
    | ProjectListResult
    | AnalysisKindListResult
    | JobListResult
    | JobReadResult
    | JobCreateResult
    | JobAnalysisResultListResult
    | JobAnalysisResultReadResult,
  secrets: readonly string[] = []
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "network-error" || result.status === "timeout") {
    return {
      outcome: {
        kind: "transport",
        cause: result.status,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.status === "unconfirmed") {
    return developerSnapshotFromUnconfirmedJobCreateResult(result, secrets);
  }
  if (result.status === "response-processing-failure") {
    return {
      outcome: {
        kind: "client",
        cause: "response-processing-failure",
        responseStatus: result.httpStatus,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.status === "malformed-response") {
    return {
      outcome: {
        kind: "client",
        cause: "malformed-response",
        responseStatus: result.httpStatus,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.status === "response-too-large") {
    return {
      outcome: {
        kind: "client",
        cause: "response-too-large",
        responseStatus: result.httpStatus,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.status === "malformed-success") {
    return {
      outcome: {
        kind: "client",
        cause: "malformed-response",
        responseStatus: result.httpStatus,
        message: redactText(result.problem.title, secrets)
      }
    };
  }
  if (result.status === "success" || result.status === "committed") {
    return {
      outcome: { kind: "response", status: result.httpStatus }
    };
  }
  return developerResponseOutcome(result.httpStatus, result, secrets);
}

function developerSnapshotFromReadUpdate(
  result: AnalysisKindListResult | JobListResult | JobAnalysisResultListResult,
  rejection: ReadRejection | null,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (rejection === null) {
    return developerSnapshotFromResult(result, secrets);
  }
  return {
    outcome: {
      kind: "client",
      cause: rejection.cause,
      responseStatus: rejection.responseStatus,
      message: redactText(rejection.message, secrets)
    }
  };
}

function developerSnapshotFromUnconfirmedJobCreateResult(
  result: Extract<JobCreateResult, { status: "unconfirmed" }>,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  switch (result.cause) {
    case "timeout":
    case "network-error":
      return {
        outcome: {
          kind: "transport",
          cause: result.cause,
          message: redactText(result.message, secrets)
        }
      };
    case "unconfirmed-response":
      return developerResponseOutcome(
        result.httpStatus,
        result,
        secrets
      );
    case "response-too-large":
    case "malformed-success":
    case "response-processing-failure":
      return {
        outcome: {
          kind: "client",
          cause:
            result.cause === "response-too-large"
              ? "response-too-large"
              : result.cause === "malformed-success"
                ? "malformed-response"
                : "response-processing-failure",
          responseStatus: result.httpStatus,
          message: redactText(result.message, secrets)
        }
      };
  }
}

function developerResponseOutcome(
  status: number,
  response: ProblemResponseEvidence,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  const { problem } = response;
  return {
    outcome: {
      kind: "response",
      status,
      summary: redactText(problem.title, secrets),
      ...(problem.requestId === undefined
        ? {}
        : { requestId: redactText(problem.requestId, secrets) }),
      ...(response.contractIssues === undefined
        ? {}
        : { contractIssues: response.contractIssues })
    }
  };
}

function projectDiscoveryStateFromResult(
  result: ProjectListResult,
  scope: CredentialRequestScope,
  previousProjects: ProjectListItem[],
  secrets: readonly string[],
  retryCursor?: ProjectListCursorToken
): ProjectDiscoveryState {
  if (result.status === "success") {
    return {
      status: "success",
      ...scope,
      httpStatus: result.httpStatus,
      projects:
        retryCursor === undefined
          ? result.response.projects
          : appendUniqueBy(
              previousProjects,
              result.response.projects,
              (item) => item.projectRef
            ),
      nextCursor: result.response.nextCursor
    };
  }
  return {
    ...discoveryFailureFromResult(result, secrets),
    ...scope,
    projects: previousProjects,
    ...(retryCursor === undefined ? {} : { retryCursor })
  };
}

function analysisKindDiscoveryUpdateFromResult(
  result: AnalysisKindListResult,
  scope: ProjectRequestScope,
  previousKinds: AnalysisKindListItem[],
  secrets: readonly string[],
  retryCursor?: AnalysisKindListCursorToken
): ReadUpdate<AnalysisKindDiscoveryState> {
  if (result.status === "success") {
    if (result.response.projectRef !== scope.projectRef) {
      const rejection = {
        cause: "malformed-response" as const,
        responseStatus: result.httpStatus,
        message: "Analysis-kind response Project did not match the request."
      };
      return {
        state: {
          status: "malformed-success",
          ...scope,
          httpStatus: result.httpStatus,
          title: rejection.message,
          analysisKinds: previousKinds,
          ...(retryCursor === undefined ? {} : { retryCursor })
        },
        rejection
      };
    }
    const analysisKinds = appendExactUniqueBy(
      retryCursor === undefined ? [] : previousKinds,
      result.response.analysisKinds,
      (item) => item.analysisKindRef,
      sameAnalysisKindItem
    );
    if (analysisKinds === undefined) {
      const rejection = {
        cause: "aggregation-conflict" as const,
        responseStatus: result.httpStatus,
        message: "Conflicting AnalysisKind metadata was returned."
      };
      return {
        state: {
          status: "aggregation-conflict",
          httpStatus: result.httpStatus,
          title: rejection.message,
          ...scope,
          analysisKinds: previousKinds,
          ...(retryCursor === undefined ? {} : { retryCursor })
        },
        rejection
      };
    }
    return {
      state: {
        status: "success",
        httpStatus: result.httpStatus,
        ...scope,
        analysisKinds,
        nextCursor: result.response.nextCursor
      },
      rejection: null
    };
  }
  return {
    state: {
      ...discoveryFailureFromResult(result, secrets),
      ...scope,
      analysisKinds: previousKinds,
      ...(retryCursor === undefined ? {} : { retryCursor })
    },
    rejection: null
  };
}

function sameAnalysisKindItem(
  left: AnalysisKindListItem,
  right: AnalysisKindListItem
): boolean {
  return (
    left.analysisKindRef === right.analysisKindRef && left.name === right.name
  );
}

function discoveryFailureFromResult(
  result: Exclude<ProjectListResult | AnalysisKindListResult, { status: "success" }>,
  secrets: readonly string[]
): DiscoveryFailure {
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
      title: redactText(result.problem.title, secrets)
    };
  }
  return {
    status: result.status,
    httpStatus: result.httpStatus,
    title: redactText(result.problem.title, secrets)
  };
}

function appendUniqueBy<T>(
  existing: readonly T[],
  incoming: readonly T[],
  identity: (item: T) => string
): T[] {
  const seen = new Set(existing.map(identity));
  const appended = incoming.filter((item) => {
    const key = identity(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...existing, ...appended];
}

function discoveryMessage(state: DiscoveryFailure, fallback: string): string {
  if ("title" in state) return `${fallback} (${state.httpStatus}): ${state.title}`;
  if (state.status === "response-too-large") return `${state.message} (${state.httpStatus})`;
  return state.message;
}

function jobListUpdateFromResult(
  result: JobListResult,
  scope: ProjectRequestScope,
  secrets: readonly string[] = [],
  previousResponse: JobListSuccess | null = null,
  appendPage = false,
  retryCursor?: JobListCursorToken
): ReadUpdate<JobListState> {
  const retained = retainedJobPage(previousResponse, retryCursor);
  if (result.status === "network-error" || result.status === "timeout") {
    return {
      state: {
        status: result.status,
        ...scope,
        message: redactText(result.message, secrets),
        ...retained
      },
      rejection: null
    };
  }
  if (result.status === "response-too-large") {
    return {
      state: {
        status: result.status,
        ...scope,
        httpStatus: result.httpStatus,
        message: redactText(result.message, secrets),
        ...retained
      },
      rejection: null
    };
  }
  if (result.status === "success") {
    if (!jobListResponseMatchesProject(result.response, scope.projectRef)) {
      const rejection = {
        cause: "malformed-response" as const,
        responseStatus: result.httpStatus,
        message: "Job-list response Project did not match the request."
      };
      return {
        state: {
          status: "malformed-success",
          ...scope,
          httpStatus: result.httpStatus,
          title: rejection.message,
          ...retained
        },
        rejection
      };
    }
    const jobs = reconcileJobListItems(
      previousResponse?.jobs ?? [],
      result.response.jobs,
      appendPage
    );
    if (jobs === undefined) {
      const rejection = {
        cause: "aggregation-conflict" as const,
        responseStatus: result.httpStatus,
        message: "Conflicting Job metadata was returned."
      };
      return {
        state: {
          status: "aggregation-conflict",
          ...scope,
          httpStatus: result.httpStatus,
          title: rejection.message,
          ...retained
        },
        rejection
      };
    }
    return {
      state: {
        ...result,
        ...scope,
        response: {
          ...result.response,
          jobs
        }
      },
      rejection: null
    };
  }
  if (result.status === "authentication-failure") {
    return {
      state: {
        status: result.status,
        ...scope,
        httpStatus: result.httpStatus,
        title: redactText(result.problem.title, secrets),
        ...retained
      },
      rejection: null
    };
  }
  return {
    state: {
      status: result.status,
      ...scope,
      httpStatus: result.httpStatus,
      title: redactText(result.problem.title, secrets),
      ...retained
    },
    rejection: null
  };
}

function developerSnapshotFromJobCancellationResult(
  result: JobCancellationResult,
  secrets: readonly string[]
): Pick<DeveloperSnapshot, "outcome"> {
  if (result.status === "committed") {
    return { outcome: { kind: "response", status: result.httpStatus } };
  }
  if (result.status === "rejected") {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  if (!("httpStatus" in result)) {
    return {
      outcome: {
        kind: "transport",
        cause: result.cause,
        message: redactText(result.message, secrets)
      }
    };
  }
  if (result.cause === "unconfirmed-response") {
    return developerResponseOutcome(result.httpStatus, result, secrets);
  }
  return {
    outcome: {
      kind: "client",
      cause:
        result.cause === "response-too-large"
          ? "response-too-large"
          : result.cause === "malformed-success"
            ? "malformed-response"
            : "response-processing-failure",
      responseStatus: result.httpStatus,
      message: redactText(result.message, secrets)
    }
  };
}

function markRetainedJobCancelled(
  state: JobListState,
  jobRef: JobRef
): JobListState {
  if (state.status === "idle") return state;
  const response = state.response;
  if (response === null || response === undefined) {
    return state.status === "running" ? { status: "idle" } : state;
  }
  const jobs = response.jobs.map((job) =>
    job.jobRef === jobRef ? { ...job, state: "cancelled" as const } : job
  );
  const patchedResponse = { ...response, jobs };
  if (state.status === "running") {
    return state.loadingCursor !== undefined
      ? {
          status: "success",
          apiOrigin: state.apiOrigin,
          credentialRevision: state.credentialRevision,
          principalRef: state.principalRef,
          projectRef: state.projectRef,
          httpStatus: 200,
          response: patchedResponse
        }
      : {
          status: "invalid",
          apiOrigin: state.apiOrigin,
          credentialRevision: state.credentialRevision,
          principalRef: state.principalRef,
          projectRef: state.projectRef,
          message:
            "Job refresh was interrupted after cancellation committed. Refresh Jobs before another lifecycle action.",
          response: patchedResponse
        };
  }
  return { ...state, response: patchedResponse };
}

function analysisResultItemsForScope(
  state: AnalysisResultListState,
  scope: JobRequestScope
): AnalysisResultListItem[] {
  return state.status !== "idle" &&
    sameJobRequestScope(state, scope)
    ? state.results
    : [];
}

function analysisResultListUpdateFromResult(
  result: JobAnalysisResultListResult,
  scope: JobRequestScope,
  previousResults: AnalysisResultListItem[],
  cursor: AnalysisResultListCursorToken | undefined,
  secrets: readonly string[]
): ReadUpdate<AnalysisResultListState> {
  if (result.status === "success") {
    const results = reconcileAnalysisResultItems(
      previousResults,
      result.response.results,
      cursor !== undefined
    );
    if (results === undefined) {
      const rejection = {
        cause: "aggregation-conflict" as const,
        responseStatus: result.httpStatus,
        message:
          "Conflicting metadata was returned for a previously verified AnalysisResult."
      };
      return {
        state: {
          status: "error",
          ...scope,
          results: previousResults,
          ...(cursor === undefined ? {} : { retryCursor: cursor }),
          message: rejection.message
        },
        rejection
      };
    }
    return {
      state: {
        status: "success",
        ...scope,
        results,
        nextCursor: result.response.nextCursor
      },
      rejection: null
    };
  }
  const message = "message" in result
    ? result.message
    : `${result.problem.title} (${result.httpStatus})`;
  return {
    state: {
      status: "error",
      ...scope,
      results: previousResults,
      ...(cursor === undefined ? {} : { retryCursor: cursor }),
      message: redactText(message, secrets)
    },
    rejection: null
  };
}

function reconcileAnalysisResultItems(
  previous: readonly AnalysisResultListItem[],
  incoming: readonly AnalysisResultListItem[],
  appendPage: boolean
): AnalysisResultListItem[] | undefined {
  const knownByRef = new Map(
    previous.map((item) => [item.analysisResultRef, item])
  );
  const reconciled = appendPage ? [...previous] : [];
  const seen = new Set(reconciled.map((item) => item.analysisResultRef));
  for (const item of incoming) {
    const prior = knownByRef.get(item.analysisResultRef);
    if (prior !== undefined && !sameAnalysisResultItem(prior, item)) {
      return undefined;
    }
    knownByRef.set(item.analysisResultRef, item);
    if (!seen.has(item.analysisResultRef)) {
      reconciled.push(item);
      seen.add(item.analysisResultRef);
    }
  }
  return reconciled;
}

function appendExactUniqueBy<T>(
  existing: readonly T[],
  incoming: readonly T[],
  identity: (item: T) => string,
  equal: (left: T, right: T) => boolean
): T[] | undefined {
  const byIdentity = new Map(existing.map((item) => [identity(item), item]));
  const appended = [...existing];
  for (const item of incoming) {
    const key = identity(item);
    const previous = byIdentity.get(key);
    if (previous !== undefined) {
      if (!equal(previous, item)) return undefined;
      continue;
    }
    byIdentity.set(key, item);
    appended.push(item);
  }
  return appended;
}

function reconcileJobListItems(
  previous: readonly JobListItem[],
  incoming: readonly JobListItem[],
  appendPage: boolean
): JobListItem[] | undefined {
  const previousByRef = new Map(previous.map((job) => [job.jobRef, job]));
  const previousByOperationRef = new Map(
    previous.map((job) => [job.operationRef, job])
  );
  const reconciled = appendPage ? [...previous] : [];
  const indices = new Map(reconciled.map((job, index) => [job.jobRef, index]));
  const operationOwners = new Map(
    reconciled.map((job) => [job.operationRef, job.jobRef])
  );
  for (const job of incoming) {
    const prior = previousByRef.get(job.jobRef);
    const priorOperationOwner = previousByOperationRef.get(job.operationRef);
    if (
      (priorOperationOwner !== undefined &&
        priorOperationOwner.jobRef !== job.jobRef) ||
      (operationOwners.has(job.operationRef) &&
        operationOwners.get(job.operationRef) !== job.jobRef)
    ) {
      return undefined;
    }
    const index = indices.get(job.jobRef);
    const known = index === undefined ? prior : reconciled[index];
    if (known !== undefined && !sameJobListItemFacts(known, job)) {
      return undefined;
    }
    const next =
      known?.state === "cancelled" || job.state === "cancelled"
        ? { ...job, state: "cancelled" as const }
        : job;
    if (index === undefined) {
      indices.set(job.jobRef, reconciled.length);
      operationOwners.set(job.operationRef, job.jobRef);
      reconciled.push(next);
    } else {
      reconciled[index] = next;
    }
  }
  return reconciled;
}

function sameJobListItemFacts(left: JobListItem, right: JobListItem): boolean {
  return (
    left.actorRef === right.actorRef &&
    left.analysisKindRef === right.analysisKindRef &&
    left.createdAt === right.createdAt &&
    left.jobRef === right.jobRef &&
    left.operationRef === right.operationRef &&
    left.projectRef === right.projectRef &&
    left.requestFingerprint === right.requestFingerprint &&
    left.specificationFingerprint === right.specificationFingerprint
  );
}

function analysisResultReadStateFromResult(
  result: JobAnalysisResultReadResult,
  scope: JobRequestScope,
  item: AnalysisResultListItem,
  secrets: readonly string[]
): AnalysisResultReadState {
  if (result.status === "success") {
    return { status: "success", ...scope, response: result.response };
  }
  const message = "message" in result
    ? result.message
    : `${result.problem.title} (${result.httpStatus})`;
  return {
    status: "error",
    ...scope,
    item,
    message: redactText(message, secrets)
  };
}

function jobCreateObservationFailure(
  attempt: PreparedJobCreateAttempt,
  result: Exclude<JobReadResult, { status: "success" }>,
  secrets: readonly string[]
): JobCreateObservationState {
  if (
    result.status === "problem" &&
    (result.httpStatus === 403 || result.httpStatus === 404)
  ) {
    return {
      status: "not-visible",
      attempt,
      httpStatus: result.httpStatus,
      message:
        `No Job is visible for this reference (${result.httpStatus}). ` +
        "That does not confirm whether the submission was accepted."
    };
  }
  const message = "message" in result
    ? result.message
    : `${result.problem.title} (${result.httpStatus})`;
  return {
    status: "failure",
    attempt,
    message: redactText(message, secrets)
  };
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

function developerSnapshotText(snapshot: DeveloperSnapshot | null): string {
  if (snapshot === null) {
    return "The current action has not produced signed request details.";
  }
  return JSON.stringify(
    {
      ...snapshot,
      url: developerSnapshotUrl(snapshot.url, [])
    },
    null,
    2
  );
}
