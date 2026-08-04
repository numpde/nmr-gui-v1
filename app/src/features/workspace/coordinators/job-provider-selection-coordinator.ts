import type { ApiClient } from "../../../api/client";
import {
  buildJobProviderSelectionReadUrl,
  type JobProviderSelectionReadResult,
  type SignedJobProviderSelectionReadRequest
} from "../../../api/job-provider-selection-read";
import {
  buildJobProviderSelectionUpdateUrl,
  buildUnsignedJobProviderSelectionUpdateBody,
  type JobProviderSelectionUpdateResult,
  type SignedJobProviderSelectionUpdateRequest
} from "../../../api/job-provider-selection-update";
import type { ImportedSigningCredential } from "../../../auth/client-signing-credential";
import { problemSummary } from "../../../api/problem-response";
import { RequestInputError } from "../../../api/request-input-error";
import { redactText } from "../../../diagnostics/redaction";
import {
  developerRequestSnapshot,
  developerSnapshotFromResult,
  developerSnapshotFromJobProviderSelectionUpdateResult,
  type DeveloperSnapshot
} from "../developer-request-evidence";
import {
  bodylessRequestRenderSecrets,
  jsonRequestRenderSecrets
} from "../developer-request-secrets";
import type { JobProviderSelectionController } from "../job-provider-selection-controller";
import type { JobProviderSelectionWorkflow } from "../job-provider-selection-workflow";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "../job-request-scope";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type {
  SignedRequestRuntime,
  SignedRequestRun
} from "../signed-request-runtime";

/**
 * Couples the provider-selection GET and PUT transport lifecycles because a
 * GET can resolve the uncertainty left by a handed-off PUT. The controller
 * remains the semantic authority; this module only captures request facts,
 * signs transport, and publishes the matching evidence entry.
 */

type Reading = Extract<JobProviderSelectionWorkflow, { status: "reading" }>;
type Preview = Extract<
  JobProviderSelectionWorkflow,
  { status: "preview-replace" | "preview-clear" }
>;
type Preparing = Extract<JobProviderSelectionWorkflow, { status: "preparing" }>;
type Running = Extract<JobProviderSelectionWorkflow, { status: "running" }>;

type ProviderSelectionReadRunner = (
  request: SignedJobProviderSelectionReadRequest
) => Promise<JobProviderSelectionReadResult>;

type ProviderSelectionUpdateRunner = (
  request: SignedJobProviderSelectionUpdateRequest
) => Promise<JobProviderSelectionUpdateResult>;

export type JobProviderSelectionCoordinator = Readonly<{
  readCurrent: () => Promise<void> | undefined;
  confirmExact: (candidate: Preview) => Promise<void> | undefined;
}>;

export type JobProviderSelectionCoordinatorPorts = Readonly<{
  controller: Pick<
    JobProviderSelectionController,
    | "read"
    | "beginRead"
    | "recordRead"
    | "confirmPreview"
    | "recordPreparationFailure"
    | "recordHandoff"
    | "recordUpdateResult"
    | "recordPortFailure"
  >;
  signedRequests: Pick<
    SignedRequestRuntime,
    | "begin"
    | "isCurrent"
    | "release"
    | "executeRead"
    | "publishHandoff"
    | "publishSettlement"
  >;
  signedRequestPreparer: Pick<SignedRequestPreparer, "get" | "json">;
  runJobProviderSelectionRead: ProviderSelectionReadRunner;
  runJobProviderSelectionUpdate: ProviderSelectionUpdateRunner;
  armTabLocalRecovery: () => void;
  readCredentialAuthority: () => Readonly<{
    credential: ImportedSigningCredential | null;
    credentialRevision: number;
    credentialImportOpen: boolean;
  }>;
  readApiClient: () => ApiClient;
  readCurrentJobScope: () => JobRequestScope | undefined;
  credentialIsUsable: (
    credential: ImportedSigningCredential | null,
    apiOrigin: string
  ) => boolean;
}>;

const READ_PREPARATION_FAILURE = "Provider selection could not be signed.";
const READ_PORT_FAILURE = "Provider selection could not be loaded.";
const UPDATE_PREPARATION_FAILURE =
  "Provider selection could not be prepared. No request was sent.";
const UPDATE_AUTHORITY_FAILURE =
  "The selected Job or signing credential changed before the provider selection update was sent. No request was sent.";
const UPDATE_PORT_FAILURE =
  "The API may have received the provider selection update, but no outcome was received. The provider selection may already have changed. Load the current provider selection before making another change.";
const UPDATE_PORT_FAILURE_EVIDENCE =
  "The API may have received the provider selection update, but no outcome was received. The provider selection may already have changed.";

export function createJobProviderSelectionCoordinator(
  ports: JobProviderSelectionCoordinatorPorts
): JobProviderSelectionCoordinator {
  const {
    controller,
    signedRequests,
    signedRequestPreparer,
    runJobProviderSelectionRead,
    runJobProviderSelectionUpdate,
    armTabLocalRecovery,
    readCredentialAuthority,
    readApiClient,
    readCurrentJobScope,
    credentialIsUsable
  } = ports;

  function readCurrent(): Promise<void> | undefined {
    const authority = readCredentialAuthority();
    const apiClient = readApiClient();
    const scope = readCurrentJobScope();
    if (
      authority.credentialImportOpen ||
      authority.credential === null ||
      scope === undefined ||
      !credentialIsUsable(authority.credential, apiClient.origin)
    ) return undefined;
    const reading = controller.beginRead(scope);
    return reading === undefined
      ? undefined
      : executeRead(reading, authority.credential, authority.credentialRevision, apiClient);
  }

  function confirmExact(candidate: Preview): Promise<void> | undefined {
    if (controller.read().workflow !== candidate) return undefined;
    const preparing = controller.confirmPreview(candidate);
    return preparing === undefined ? undefined : executeUpdate(preparing);
  }

  async function executeRead(
    reading: Reading,
    credential: ImportedSigningCredential,
    credentialRevision: number,
    apiClient: ApiClient
  ): Promise<void> {
    const scope = reading.scope;
    const request = signedRequests.begin("job-provider-selection-read");
    const renderSecrets = bodylessRequestRenderSecrets(
      credential.credentialId,
      [scope.jobRef]
    );
    await signedRequests.executeRead({
      request,
      renderSecrets,
      ownsRequest: () =>
        controller.read().workflow === reading &&
        readCurrentAuthorityMatches(
          credential,
          credentialRevision,
          scope
        ),
      prepare: () => signedRequestPreparer.get({
        credential,
        url: buildJobProviderSelectionReadUrl(apiClient, {
          jobRef: scope.jobRef
        }),
        expectedApiOrigin: scope.apiOrigin
      }),
      invoke: (signedRequest, signal) => runJobProviderSelectionRead({
        signedRequest,
        expectedApiOrigin: scope.apiOrigin,
        signal
      }),
      accept: (result, evidenceSecrets) => {
        controller.recordRead(
          reading,
          result.status === "success"
            ? result
            : { message: redactedReadFailureMessage(result, evidenceSecrets) }
        );
        return developerSnapshotFromResult(result, evidenceSecrets);
      },
      fail: (phase, error) => {
        controller.recordRead(reading, {
          message: phase === "preparation"
            ? safePreparationFailure(error, READ_PREPARATION_FAILURE)
            : READ_PORT_FAILURE
        });
      }
    });
  }

  async function executeUpdate(preparing: Preparing): Promise<void> {
    const authority = readCredentialAuthority();
    const credential = authority.credential;
    const apiClient = readApiClient();
    const scope = readCurrentJobScope();
    if (
      authority.credentialImportOpen ||
      credential === null ||
      scope === undefined ||
      !credentialIsUsable(credential, apiClient.origin) ||
      authority.credentialRevision !== preparing.scope.credentialRevision ||
      !sameJobRequestScope(scope, preparing.scope) ||
      apiClient.origin !== preparing.scope.apiOrigin ||
      credential.principalRef !== preparing.scope.principalRef
    ) {
      controller.recordPreparationFailure(preparing, UPDATE_AUTHORITY_FAILURE);
      return;
    }

    const request = signedRequests.begin("job-provider-selection-update");
    try {
      const body = buildUnsignedJobProviderSelectionUpdateBody({
        providerRefs: preparing.intendedProviderRefs
      });
      const renderSecrets = jsonRequestRenderSecrets(
        credential.credentialId,
        [preparing.scope.jobRef, ...preparing.intendedProviderRefs],
        body
      );
      let signedRequest;
      try {
        signedRequest = await signedRequestPreparer.json({
          method: "PUT",
          credential,
          url: buildJobProviderSelectionUpdateUrl(apiClient, {
            jobRef: preparing.scope.jobRef
          }),
          body,
          expectedApiOrigin: preparing.scope.apiOrigin
        });
      } catch (error) {
        if (!signedRequests.isCurrent(request)) return;
        controller.recordPreparationFailure(
          preparing,
          safePreparationFailure(error, UPDATE_PREPARATION_FAILURE)
        );
        return;
      }

      if (!signedRequests.isCurrent(request)) return;
      if (
        controller.read().workflow !== preparing ||
        !readCurrentAuthorityMatches(
          credential,
          authority.credentialRevision,
          preparing.scope
        )
      ) {
        controller.recordPreparationFailure(preparing, UPDATE_AUTHORITY_FAILURE);
        return;
      }

      const requestSnapshot = developerRequestSnapshot({
        owner: request.lease.owner,
        method: signedRequest.method,
        url: signedRequest.url,
        headers: signedRequest.headers,
        secrets: renderSecrets
      });
      const running = controller.recordHandoff(preparing);
      if (running === undefined) return;
      if (!signedRequests.publishHandoff(requestSnapshot, request)) return;
      armTabLocalRecovery();

      let result: JobProviderSelectionUpdateResult;
      try {
        result = await runJobProviderSelectionUpdate({
          signedRequest,
          expectedApiOrigin: preparing.scope.apiOrigin,
          signal: request.lease.signal
        });
      } catch {
        settlePortFailure(running, requestSnapshot, request);
        return;
      }

      if (!signedRequests.isCurrent(request)) return;
      const settled = controller.recordUpdateResult(running, result);
      if (settled === undefined) return;
      const settlement = {
        ...requestSnapshot,
        ...developerSnapshotFromJobProviderSelectionUpdateResult(
          result,
          renderSecrets
        )
      };
      if (!signedRequests.publishSettlement(settlement, request)) return;
    } finally {
      signedRequests.release(request);
    }
  }

  function readCurrentAuthorityMatches(
    credential: ImportedSigningCredential,
    credentialRevision: number,
    scope: JobRequestScope
  ): boolean {
    const authority = readCredentialAuthority();
    const currentScope = readCurrentJobScope();
    const apiClient = readApiClient();
    return !authority.credentialImportOpen &&
      authority.credential === credential &&
      authority.credentialRevision === credentialRevision &&
      currentScope !== undefined &&
      sameJobRequestScope(currentScope, scope) &&
      apiClient.origin === scope.apiOrigin &&
      credentialIsUsable(credential, scope.apiOrigin);
  }

  function settlePortFailure(
    running: Running,
    requestSnapshot: DeveloperSnapshot<"job-provider-selection-update">,
    request: SignedRequestRun<"job-provider-selection-update">
  ): void {
    if (!signedRequests.isCurrent(request)) return;
    const settled = controller.recordPortFailure(running, UPDATE_PORT_FAILURE);
    if (settled === undefined) return;
    const settlement = {
      ...requestSnapshot,
      outcome: {
        kind: "client",
        cause: "port-failure",
        message: UPDATE_PORT_FAILURE_EVIDENCE
      }
    } as const;
    if (!signedRequests.publishSettlement(settlement, request)) return;
  }

  return Object.freeze({ readCurrent, confirmExact });
}

function redactedReadFailureMessage(
  result: Exclude<JobProviderSelectionReadResult, { status: "success" }>,
  secrets: readonly string[]
): string {
  const message = "message" in result
    ? result.message
    : `${problemSummary(result.problem)} (${result.httpStatus})`;
  return redactText(message, secrets);
}

function safePreparationFailure(error: unknown, fallback: string): string {
  return error instanceof RequestInputError ? error.message : fallback;
}
