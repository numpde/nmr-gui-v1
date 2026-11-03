/** Settles Job creation and reports accepted facts; the shared policy chooses cross-view reads and watches. */
import type { WorkspaceUpdateEvent } from "../workspace-update-policy";
import type { ApiClient } from "../../../api/client";
import type {
  JobCreateResult,
  SignedJobCreateRequest
} from "../../../api/job-create";
import {
  buildJobReadUrl,
  type JobReadResult,
  type JobReadSuccess,
  type SignedJobReadRequest
} from "../../../api/job-read";
import type { AnalysisKindRef } from "../../../api/analysis-kind-ref";
import { RequestInputError } from "../../../api/request-input-error";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import {
  developerRequestSnapshot,
  developerSnapshotFromReadUpdate,
  developerSnapshotFromResult,
  developerSnapshotFromJobCreateResult,
  type JobCreateDeveloperSnapshot
} from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  jobCreateRenderSecrets
} from "../developer-request-secrets";
import type {
  JobCreateController,
  JobCreateRetryCandidate,
  JobCreateStartNewCandidate,
  JobCreateUserEditCandidate
} from "../job-create-controller";
import {
  committedJobCreateMatchesRead,
  jobCreateAttemptOrigin,
  jobCreateHasUserDraft,
  jobCreateMessage,
  type JobCreateDraftSource,
  type JobCreateDiscardCandidate,
  type JobCreateDerivationCandidate,
  type JobCreateCommittedWorkflow,
  type JobCreateAwaitingWorkflow,
  type JobCreateEditingIssue,
  type JobCreateEditingWorkflow,
  type JobCreateIdentity,
  type JobCreateSigningWorkflow,
  type PreparedJobCreateAttempt
} from "../job-create-workflow";
import { jobCreateStartAdmission } from "../job-create-start-admission";
import { prepareJobCreateAttempt } from "../job-create-request-preparation";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "../project-request-scope";
import type {
  SignedBodylessInput,
  SignedJsonInput
} from "../signed-request-preparation";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";
import { redactedReadFailureMessage } from "../signed-read-failure-message";
import { safeSignedActionError } from "../signed-action-error";
import type { CommittedJobSelectionOutcome } from "../job-directory-consequence-executor";
import type { JobSelectionTarget } from "../job-request-scope";
import { jobSubmissionOutcomeMessage } from "../operation-outcome-presentation";

type JobCreateRunner = (
  request: SignedJobCreateRequest
) => Promise<JobCreateResult>;
type JobReadRunner = (
  request: SignedJobReadRequest
) => Promise<JobReadResult>;
type JobCreateRequestRun = SignedRequestRun<"job-create">;
type JobCreateSigningInput = Omit<SignedJsonInput<"POST">, "method">;
type JobCreateSigning = (
  input: JobCreateSigningInput
) => Promise<Rfc9421SignedRequest<"POST", string>>;
type JobCreateSignedRequests = Readonly<{
  cancelCurrent: () => void;
  begin: () => JobCreateRequestRun;
  isCurrent: (request: JobCreateRequestRun) => boolean;
  release: (request: JobCreateRequestRun) => void;
  publishHandoff: (
    snapshot: JobCreateDeveloperSnapshot,
    request: JobCreateRequestRun
  ) => boolean;
  publishSettlement: (
    snapshot: JobCreateDeveloperSnapshot,
    request: JobCreateRequestRun
  ) => boolean;
}>;
type JobCreateReadRequests = Readonly<{
  cancelCurrent: () => void;
  begin: () => SignedRequestRun<"job-create-read">;
  executeRead: (
    options: SignedReadOptions<"job-create-read", JobReadResult>
  ) => Promise<void>;
}>;

type CredentialAuthority = Readonly<{
  credential: AdmittedSigningCredential | null;
  credentialRevision: number;
  apiClient: ApiClient;
}>;

type AdmittedInitialJobCreate = Readonly<{
  workflow: JobCreateEditingWorkflow;
  credential: AdmittedSigningCredential;
  credentialRevision: number;
  apiClient: ApiClient;
  scope: ProjectRequestScope;
}>;

export type JobCreateCoordinator = Readonly<{
  editSpecification: (
    candidate: JobCreateUserEditCandidate,
    specification: string
  ) => void;
  editDescription: (
    candidate: JobCreateUserEditCandidate,
    description: string
  ) => void;
  startNew: (candidate: JobCreateStartNewCandidate) => void;
  deriveDraft: (
    candidate: JobCreateDerivationCandidate,
    source: JobCreateDraftSource,
    sourceIsCurrent: () => boolean
  ) => JobCreateEditingWorkflow | undefined;
  discardDraft: (candidate: JobCreateDiscardCandidate) => boolean;
  cancelPreparation: (candidate: JobCreateSigningWorkflow) => void;
  stopWaiting: (candidate: JobCreateAwaitingWorkflow) => void;
  submit: (candidate: JobCreateEditingWorkflow) => void;
  retry: (candidate: JobCreateRetryCandidate) => void;
  readCommitted: (
    candidate: JobCreateCommittedWorkflow
  ) => boolean;
}>;

export type JobCreateCoordinatorPorts = Readonly<{
  controller: Pick<
    JobCreateController,
    | "read"
    | "editUserDraft"
    | "startNew"
    | "deriveDraft"
    | "discardDraft"
    | "recordPreparationFailure"
    | "beginSigning"
    | "retryDecision"
    | "beginRetry"
    | "recordSigningFailure"
    | "recordHandoff"
    | "recordPortFailure"
    | "recordSettled"
    | "beginCommittedRead"
    | "recordCommittedReadFailure"
    | "recordCommittedReadSuccess"
    | "stopWaiting"
  >;
  signedRequests: JobCreateSignedRequests;
  readRequests: JobCreateReadRequests;
  signedRequestPreparer: Readonly<{ sign: JobCreateSigning }>;
  readRequestPreparer: Readonly<{
    sign: (
      input: SignedBodylessInput
    ) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
  }>;
  runJobCreate: JobCreateRunner;
  runJobRead: JobReadRunner;
  armTabLocalRecovery: () => void;
  readCredentialAuthority: () => Readonly<{
    credential: AdmittedSigningCredential | null;
    credentialRevision: number;
    credentialImportRunning: boolean;
  }>;
  readApiClient: () => ApiClient;
  readCurrentProjectScope: () => ProjectRequestScope | undefined;
  readSelectedJobTarget: () => JobSelectionTarget | undefined;
  projectRefreshIsRunning: () => boolean;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  analysisKindIsAdmitted: (
    scope: ProjectRequestScope,
    analysisKindRef: AnalysisKindRef
  ) => boolean;
  createIdentity: () => JobCreateIdentity;
  applyCommittedJobSelection: (
    committed: JobCreateCommittedWorkflow,
    response: JobReadSuccess,
    expectedScope: ProjectRequestScope,
    expectedSelection: JobSelectionTarget | undefined
  ) => CommittedJobSelectionOutcome;
  onUpdateEvent: (event: WorkspaceUpdateEvent) => void;
  reportCommitted: (replayed: boolean, jobRef: string) => void;
  reportIssue: (message: string) => void;
}>;

type SigningMode =
  | Readonly<{ kind: "initial"; scope: ProjectRequestScope }>
  | Readonly<{ kind: "retry" }>;

const PORT_FAILURE_MESSAGE =
  "The API may have received the submission, but no outcome was received. The Job may have been created. Retry the same submission.";
const PORT_FAILURE_EVIDENCE =
  "The API may have received the submission, but no outcome was received. The Job may have been created.";

/** Create explicit submission/read commands. Confirmed outcomes retain their recovery identity
 * while the shared policy chooses reads, selection reconciliation and watches. */
export function createJobCreateCoordinator(
  ports: JobCreateCoordinatorPorts
): JobCreateCoordinator {
  const {
    controller,
    signedRequests,
    readRequests,
    signedRequestPreparer,
    readRequestPreparer,
    runJobCreate,
    runJobRead,
    armTabLocalRecovery,
    readCredentialAuthority,
    readApiClient,
    readCurrentProjectScope,
    readSelectedJobTarget,
    projectRefreshIsRunning,
    credentialIsUsable,
    analysisKindIsAdmitted,
    createIdentity,
    applyCommittedJobSelection
  } = ports;

  function editDraft(
    candidate: JobCreateUserEditCandidate,
    patch: Readonly<{ description?: string; specification?: string }>
  ): void {
    if (controller.read().workflow !== candidate) return;
    signedRequests.cancelCurrent();
    controller.editUserDraft(candidate, patch, createIdentity);
  }

  function editSpecification(
    candidate: JobCreateUserEditCandidate,
    specification: string
  ): void {
    editDraft(candidate, { specification });
  }

  function editDescription(
    candidate: JobCreateUserEditCandidate,
    description: string
  ): void {
    editDraft(candidate, { description });
  }

  function startNew(candidate: JobCreateStartNewCandidate): void {
    if (controller.read().workflow !== candidate) return;
    signedRequests.cancelCurrent();
    readRequests.cancelCurrent();
    controller.startNew(candidate, createIdentity());
  }

  function deriveDraft(
    candidate: JobCreateDerivationCandidate,
    source: JobCreateDraftSource,
    sourceIsCurrent: () => boolean
  ): JobCreateEditingWorkflow | undefined {
    const isCurrent = () => sourceIsCurrent() && controller.read().workflow === candidate;
    if (!isCurrent() || jobCreateHasUserDraft(candidate)) return undefined;
    signedRequests.cancelCurrent();
    if (!isCurrent()) return undefined;
    readRequests.cancelCurrent();
    if (!isCurrent()) return undefined;
    const identity = createIdentity();
    if (!isCurrent()) return undefined;
    return controller.deriveDraft(candidate, source, identity);
  }

  function discardDraft(candidate: JobCreateDiscardCandidate): boolean {
    if (controller.read().workflow !== candidate) return false;
    signedRequests.cancelCurrent();
    return controller.discardDraft(candidate, createIdentity()) !== undefined;
  }

  function cancelPreparation(candidate: JobCreateSigningWorkflow): void {
    if (controller.read().workflow !== candidate) return;
    signedRequests.cancelCurrent();
    controller.recordSigningFailure(
      candidate,
      candidate.resume.tag === "editing"
        ? "Preparation cancelled. Nothing was sent."
        : "Retry preparation cancelled."
    );
  }

  function stopWaiting(candidate: JobCreateAwaitingWorkflow): void {
    if (controller.read().workflow !== candidate) return;
    signedRequests.cancelCurrent();
    const stopped = controller.stopWaiting(candidate);
    if (stopped !== undefined) ports.reportIssue(jobSubmissionOutcomeMessage(stopped.attempt.projectRef, jobCreateMessage(stopped)));
  }

  function submit(candidate: JobCreateEditingWorkflow): void {
    const credentialAuthority = readCredentialAuthority();
    const apiClient = readApiClient();
    const scope = readCurrentProjectScope();
    const analysisKindSelectionAdmitted =
      scope !== undefined &&
      candidate.draft.analysisKindSelection.ref !== null &&
      analysisKindIsAdmitted(scope, candidate.draft.analysisKindSelection.ref);
    const admission = jobCreateStartAdmission({
      workflow: candidate,
      currentWorkflow: controller.read().workflow,
      credential: credentialAuthority.credential,
      credentialImportRunning: credentialAuthority.credentialImportRunning,
      apiOrigin: apiClient.origin,
      projectLoading: projectRefreshIsRunning(),
      scope,
      analysisKindSelectionAdmitted,
      credentialIsUsable
    });
    if (admission.status === "blocked") return;
    void executeAdmittedSubmission({
      workflow: admission.workflow,
      credential: admission.credential,
      credentialRevision: credentialAuthority.credentialRevision,
      apiClient,
      scope: admission.scope
    });
  }

  async function executeAdmittedSubmission(
    admission: AdmittedInitialJobCreate
  ): Promise<void> {
    let prepared: PreparedJobCreateAttempt;
    try {
      prepared = prepareJobCreateAttempt({
        actorRef: admission.credential.principalRef,
        apiClient: admission.apiClient,
        draft: admission.workflow.draft,
        projectRef: admission.scope.projectRef
      });
    } catch (error) {
      const issue = safeJobCreatePreparationIssue(error);
      const failed = controller.recordPreparationFailure(
        admission.workflow,
        issue
      );
      if (failed !== undefined) {
        ports.reportIssue(jobSubmissionOutcomeMessage(admission.scope.projectRef, issue.message));
      }
      return;
    }
    const signing = controller.beginSigning(admission.workflow, prepared);
    if (signing === undefined) return;
    await executeSigning(
      signing,
      {
        credential: admission.credential,
        credentialRevision: admission.credentialRevision,
        apiClient: admission.apiClient
      },
      { kind: "initial", scope: admission.scope }
    );
  }

  function retry(candidate: JobCreateRetryCandidate): void {
    void executeRetry(candidate);
  }

  async function executeRetry(candidate: JobCreateRetryCandidate): Promise<void> {
    const credentialAuthority = readCredentialAuthority();
    const apiClient = readApiClient();
    const retryContext = {
      apiOrigin: apiClient.origin,
      actorRef: credentialAuthority.credential?.principalRef ?? null,
      credentialImportRunning: credentialAuthority.credentialImportRunning
    };
    const decision = controller.retryDecision(retryContext);
    if (decision.status !== "ready" || decision.workflow !== candidate) return;
    const signing = controller.beginRetry(candidate, retryContext);
    if (signing === undefined) return;
    await executeSigning(
      signing,
      {
        credential: credentialAuthority.credential,
        credentialRevision: credentialAuthority.credentialRevision,
        apiClient
      },
      { kind: "retry" }
    );
  }

  async function executeSigning(
    signing: JobCreateSigningWorkflow,
    authority: CredentialAuthority,
    mode: SigningMode
  ): Promise<void> {
    const request = signedRequests.begin();
    try {
      const credential = authority.credential;
      if (!credentialIsUsable(credential, authority.apiClient.origin)) {
        recordDefinitiveSigningFailure(
          signing,
          "Enter a valid HTTPS signing credential before creating a job. No request was sent."
        );
        return;
      }
      if (credential === null) return;
      if (credential.principalRef !== signing.attempt.actorRef) {
        recordDefinitiveSigningFailure(
          signing,
          `Import a credential for ${signing.attempt.actorRef} before continuing. No request was sent.`
        );
        return;
      }

      const renderSecrets = jobCreateRenderSecrets(
        credential.credentialId,
        signing.attempt
      );
      let signedRequest;
      try {
        signedRequest = await signedRequestPreparer.sign({
          credential,
          url: signing.attempt.url,
          body: signing.attempt.body,
          expectedApiOrigin: authority.apiClient.origin
        });
      } catch (error) {
        if (!signedRequests.isCurrent(request)) return;
        recordDefinitiveSigningFailure(
          signing,
          safeJobCreateActionError(error)
        );
        return;
      }
      if (!signedRequests.isCurrent(request)) return;
      if (!currentAuthorityMatches(signing, authority, mode)) {
        recordDefinitiveSigningFailure(
          signing,
          "Job creation authority changed before handoff. No request was sent."
        );
        return;
      }

      const requestSnapshot = developerRequestSnapshot({
        owner: request.lease.owner,
        method: signedRequest.method,
        url: signedRequest.url,
        headers: signedRequest.headers,
        secrets: renderSecrets
      });
      const awaiting = controller.recordHandoff(signing);
      if (awaiting === undefined) return;
      if (!signedRequests.publishHandoff(requestSnapshot, request)) return;
      armTabLocalRecovery();

      let result: JobCreateResult;
      try {
        result = await runJobCreate({
          signedRequest,
          expectedApiOrigin: authority.apiClient.origin,
          expectedActorRef: signing.attempt.actorRef,
          signal: request.lease.signal
        });
      } catch {
        if (!signedRequests.isCurrent(request)) return;
        const failed = controller.recordPortFailure(awaiting, PORT_FAILURE_MESSAGE);
        if (failed === undefined) return;
        ports.reportIssue(jobSubmissionOutcomeMessage(failed.attempt.projectRef, jobCreateMessage(failed)));
        signedRequests.publishSettlement(
          {
            ...requestSnapshot,
            outcome: {
              kind: "client",
              cause: "port-failure",
              message: PORT_FAILURE_EVIDENCE
            }
          },
          request
        );
        return;
      }
      if (!signedRequests.isCurrent(request)) return;
      const settled = controller.recordSettled(awaiting, result);
      if (settled === undefined) return;
      if (!signedRequests.publishSettlement(
        {
          ...requestSnapshot,
          ...developerSnapshotFromJobCreateResult(result, renderSecrets)
        },
        request
      )) return;
      if (settled.tag === "committed") {
        ports.reportCommitted(settled.response.replayed, settled.response.jobRef);
      } else if (settled.tag === "rejected" || settled.tag === "unconfirmed") {
        ports.reportIssue(jobSubmissionOutcomeMessage(settled.attempt.projectRef, jobCreateMessage(settled)));
      }
      if (settled.tag === "committed") ports.onUpdateEvent({ kind: "job-created", committed: settled });
    } finally {
      signedRequests.release(request);
    }
  }

  function recordDefinitiveSigningFailure(
    signing: JobCreateSigningWorkflow,
    message: string
  ): void {
    const failed = controller.recordSigningFailure(signing, message);
    if (failed !== undefined) {
      ports.reportIssue(jobSubmissionOutcomeMessage(signing.attempt.projectRef, failed.tag === "editing" ? message : jobCreateMessage(failed)));
    }
  }

  function currentAuthorityMatches(
    signing: JobCreateSigningWorkflow,
    authority: CredentialAuthority,
    mode: SigningMode
  ): boolean {
    if (controller.read().workflow !== signing) return false;
    const currentCredential = readCredentialAuthority();
    const currentApiClient = readApiClient();
    if (
      currentCredential.credentialImportRunning ||
      currentCredential.credential !== authority.credential ||
      currentCredential.credentialRevision !== authority.credentialRevision ||
      !credentialIsUsable(currentCredential.credential, currentApiClient.origin) ||
      currentCredential.credential?.principalRef !== signing.attempt.actorRef ||
      currentApiClient.origin !== authority.apiClient.origin ||
      jobCreateAttemptOrigin(signing.attempt.url) !== currentApiClient.origin
    ) return false;
    if (mode.kind === "retry") return true;
    const currentScope = readCurrentProjectScope();
    return currentScope !== undefined &&
      sameProjectRequestScope(currentScope, mode.scope) &&
      analysisKindIsAdmitted(
        currentScope,
        signing.attempt.draft.analysisKindRef
      );
  }

  function readCommitted(
    candidate: JobCreateCommittedWorkflow
  ): boolean {
    const running = controller.beginCommittedRead(candidate);
    if (running === undefined) return false;
    const expectedSelection = readSelectedJobTarget();
    const authority = readCredentialAuthority();
    const credential = authority.credential;
    const apiClient = readApiClient();
    const scope = readCurrentProjectScope();
    if (
      credential === null ||
      scope === undefined ||
      authority.credentialImportRunning ||
      !credentialIsUsable(credential, apiClient.origin) ||
      apiClient.origin !== scope.apiOrigin ||
      scope.projectRef !== candidate.response.projectRef
    ) {
      controller.recordCommittedReadFailure(
        running,
        "Job details cannot be loaded with the current credential and Project."
      );
      return true;
    }

    const request = readRequests.begin();
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      [candidate.response.jobRef]
    );
    void readRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () => controller.read().workflow === running,
      prepare: () => readRequestPreparer.sign({
        credential,
        url: buildJobReadUrl(apiClient, { jobRef: candidate.response.jobRef }),
        expectedApiOrigin: scope.apiOrigin
      }),
      invoke: (signedRequest, signal) => runJobRead({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        if (result.status !== "success") {
          controller.recordCommittedReadFailure(
            running,
            redactedReadFailureMessage(result, evidenceSecrets)
          );
          return developerSnapshotFromResult(result, evidenceSecrets);
        }
        if (!committedJobCreateMatchesRead(running, result.response)) {
          controller.recordCommittedReadFailure(
            running,
            "The created Job details do not match the creation receipt."
          );
          return developerSnapshotFromReadUpdate(
            result,
            {
              cause: "aggregation-conflict",
              responseStatus: result.httpStatus,
              message: "The current Job does not match the committed Job-create receipt."
            },
            evidenceSecrets
          );
        }
        const selectionOutcome = applyCommittedJobSelection(
          running,
          result.response,
          scope,
          expectedSelection
        );
        if (selectionOutcome === "selection-changed") {
          controller.recordCommittedReadSuccess(running);
          return developerSnapshotFromResult(result, evidenceSecrets);
        }
        if (selectionOutcome === "unavailable-or-conflicted") {
          controller.recordCommittedReadFailure(
            running,
            "The created Job is no longer available in the current Project."
          );
          return developerSnapshotFromResult(result, evidenceSecrets);
        }
        controller.recordCommittedReadSuccess(running);
        ports.onUpdateEvent({ kind: "job-submitted", target: selectionOutcome.target });
        return developerSnapshotFromResult(result, evidenceSecrets);
      },
      fail: (phase, error) => {
        controller.recordCommittedReadFailure(
          running,
          phase === "preparation"
            ? safeSignedActionError(error, "Job details could not be signed.")
            : "Job details could not be loaded."
        );
      }
    });
    return true;
  }

  return Object.freeze({
    editSpecification,
    editDescription,
    startNew,
    deriveDraft,
    discardDraft,
    cancelPreparation,
    stopWaiting,
    submit,
    retry,
    readCommitted
  });
}

function safeJobCreateActionError(error: unknown): string {
  if (error instanceof RequestInputError) return error.message;
  return "Job creation could not be prepared. No request was sent.";
}

function safeJobCreatePreparationIssue(
  error: unknown
): JobCreateEditingIssue {
  const message = safeJobCreateActionError(error);
  if (!(error instanceof RequestInputError)) {
    return { kind: "operation", message };
  }
  if (error.issue.code === "job-create-description-invalid") {
    return { kind: "input", message, target: "description" };
  }
  if (error.issue.code === "job-create-specification-invalid") {
    return {
      kind: "input",
      message,
      target: "analysis-input",
      reason: error.issue.reason
    };
  }
  return { kind: "operation", message };
}
