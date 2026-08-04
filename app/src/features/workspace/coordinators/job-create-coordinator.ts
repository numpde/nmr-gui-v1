import type { ApiClient } from "../../../api/client";
import type {
  JobCreateResult,
  SignedJobCreateRequest
} from "../../../api/job-create";
import type { AnalysisKindRef } from "../../../api/analysis-kind-ref";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import { RequestInputError } from "../../../api/request-input-error";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import {
  developerRequestSnapshot,
  developerSnapshotFromJobCreateResult,
  type JobCreateDeveloperSnapshot
} from "../developer-request-evidence";
import { jobCreateRenderSecrets } from "../developer-request-secrets";
import type {
  JobCreateController,
  JobCreateRetryCandidate
} from "../job-create-controller";
import {
  jobCreateAttemptOrigin,
  type JobCreateEditingWorkflow,
  type JobCreateSigningWorkflow,
  type PreparedJobCreateAttempt
} from "../job-create-workflow";
import { prepareJobCreateAttempt } from "../job-create-request-preparation";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "../project-request-scope";
import type { SignedJsonInput } from "../signed-request-preparation";
import type { SignedRequestRun } from "../signed-request-runtime";

type JobCreateRunner = (
  request: SignedJobCreateRequest
) => Promise<JobCreateResult>;
type JobCreateRequestRun = SignedRequestRun<"job-create">;
type JobCreateSigningInput = Omit<SignedJsonInput<"POST">, "method">;
type JobCreateSigning = (
  input: JobCreateSigningInput
) => Promise<Rfc9421SignedRequest<"POST", string>>;
type JobCreateSignedRequests = Readonly<{
  begin: () => JobCreateRequestRun;
  isCurrent: (request: JobCreateRequestRun) => boolean;
  release: (request: JobCreateRequestRun) => void;
  cancelObservation: () => void;
  publishHandoff: (
    snapshot: JobCreateDeveloperSnapshot,
    request: JobCreateRequestRun
  ) => boolean;
  publishSettlement: (
    snapshot: JobCreateDeveloperSnapshot,
    request: JobCreateRequestRun
  ) => boolean;
}>;

type CredentialAuthority = Readonly<{
  credential: AdmittedSigningCredential | null;
  credentialRevision: number;
  apiClient: ApiClient;
}>;

export type AdmittedInitialJobCreate = Readonly<{
  workflow: JobCreateEditingWorkflow;
  credential: AdmittedSigningCredential;
  credentialRevision: number;
  apiClient: ApiClient;
  scope: ProjectRequestScope;
}>;

export type JobCreateCoordinator = Readonly<{
  submitInitial: (admission: AdmittedInitialJobCreate) => Promise<void>;
  retryExact: (candidate: JobCreateRetryCandidate) => Promise<void>;
}>;

export type JobCreateCoordinatorPorts = Readonly<{
  controller: Pick<
    JobCreateController,
    | "read"
    | "recordPreparationFailure"
    | "beginSigning"
    | "retryDecision"
    | "beginRetry"
    | "recordSigningFailure"
    | "recordHandoff"
    | "recordPortFailure"
    | "recordSettled"
  >;
  signedRequests: JobCreateSignedRequests;
  signedRequestPreparer: Readonly<{ sign: JobCreateSigning }>;
  runJobCreate: JobCreateRunner;
  armTabLocalRecovery: () => void;
  readCredentialAuthority: () => Readonly<{
    credential: AdmittedSigningCredential | null;
    credentialRevision: number;
    credentialImportOpen: boolean;
  }>;
  readApiClient: () => ApiClient;
  readCurrentProjectScope: () => ProjectRequestScope | undefined;
  credentialIsUsable: (
    credential: AdmittedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
  analysisKindIsAdmitted: (
    scope: ProjectRequestScope,
    analysisKindRef: AnalysisKindRef
  ) => boolean;
}>;

type SigningMode =
  | Readonly<{ kind: "initial"; scope: ProjectRequestScope }>
  | Readonly<{ kind: "retry" }>;

const PORT_FAILURE_MESSAGE =
  "The API may have received the submission, but no outcome was received. The Job may have been created. Retry the same submission.";
const PORT_FAILURE_EVIDENCE =
  "The API may have received the submission, but no outcome was received. The Job may have been created.";

export function createJobCreateCoordinator(
  ports: JobCreateCoordinatorPorts
): JobCreateCoordinator {
  const {
    controller,
    signedRequests,
    signedRequestPreparer,
    runJobCreate,
    armTabLocalRecovery,
    readCredentialAuthority,
    readApiClient,
    readCurrentProjectScope,
    credentialIsUsable,
    analysisKindIsAdmitted
  } = ports;

  async function submitInitial(
    admission: AdmittedInitialJobCreate
  ): Promise<void> {
    if (controller.read().workflow !== admission.workflow) return;
    let prepared: PreparedJobCreateAttempt;
    try {
      prepared = prepareJobCreateAttempt({
        actorRef: admission.credential.principalRef,
        apiClient: admission.apiClient,
        draft: admission.workflow.draft,
        projectRef: admission.scope.projectRef
      });
    } catch (error) {
      controller.recordPreparationFailure(
        admission.workflow,
        safeJobCreateActionError(error)
      );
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

  async function retryExact(candidate: JobCreateRetryCandidate): Promise<void> {
    const credentialAuthority = readCredentialAuthority();
    const apiClient = readApiClient();
    const retryContext = {
      apiOrigin: apiClient.origin,
      actorRef: credentialAuthority.credential?.principalRef ?? null,
      credentialImportOpen: credentialAuthority.credentialImportOpen
    };
    const decision = controller.retryDecision(retryContext);
    if (decision.status !== "ready" || decision.workflow !== candidate) return;
    signedRequests.cancelObservation();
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
        controller.recordSigningFailure(
          signing,
          "Enter a valid HTTPS signing credential before creating a job. No request was sent."
        );
        return;
      }
      if (credential === null) return;
      if (credential.principalRef !== signing.attempt.actorRef) {
        controller.recordSigningFailure(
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
        controller.recordSigningFailure(
          signing,
          safeJobCreateActionError(error)
        );
        return;
      }
      if (!signedRequests.isCurrent(request)) return;
      if (!currentAuthorityMatches(signing, authority, mode)) {
        controller.recordSigningFailure(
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
        const failed = controller.recordPortFailure(
          awaiting,
          PORT_FAILURE_MESSAGE
        );
        if (failed === undefined) return;
        const failureSnapshot: JobCreateDeveloperSnapshot = {
          ...requestSnapshot,
          outcome: {
            kind: "client",
            cause: "port-failure",
            message: PORT_FAILURE_EVIDENCE
          }
        };
        signedRequests.publishSettlement(failureSnapshot, request);
        return;
      }
      if (!signedRequests.isCurrent(request)) return;
      const settled = controller.recordSettled(awaiting, result);
      if (settled === undefined) return;
      signedRequests.publishSettlement(
        {
          ...requestSnapshot,
          ...developerSnapshotFromJobCreateResult(
            result,
            renderSecrets
          )
        },
        request
      );
    } finally {
      signedRequests.release(request);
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
      currentCredential.credentialImportOpen ||
      currentCredential.credential !== authority.credential ||
      currentCredential.credentialRevision !== authority.credentialRevision ||
      !credentialIsUsable(
        currentCredential.credential,
        currentApiClient.origin
      ) ||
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

  return Object.freeze({ submitInitial, retryExact });
}

function safeJobCreateActionError(error: unknown): string {
  const message = error instanceof RequestInputError
    ? error.message
    : "Job creation could not be prepared.";
  return `${message} No request was sent.`;
}
