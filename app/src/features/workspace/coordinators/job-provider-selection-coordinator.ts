import type { JobUpdateEvent } from "../workspace-update-policy";
import type { JobSelectionTarget } from "../job-request-scope";
import { sameResourceValue } from "../resource-observation";
import type { ApiClient } from "../../../api/client";
import { problemSummary } from "../../../api/problem-response";
import type { ProviderRef } from "../../../api/provider-ref";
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
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import { redactText } from "../../../diagnostics/redaction";
import { RequestInputError } from "../../../api/request-input-error";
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
import {
  jobProviderSelectionEditIsCancelable,
  type JobProviderSelectionCancelableEdit,
  type JobProviderSelectionDraft,
  type JobProviderSelectionPreparing,
  type JobProviderSelectionPreview,
  type JobProviderSelectionReadyToEdit,
  type JobProviderSelectionReading,
  type JobProviderSelectionRunning,
  type JobProviderSelectionUpdateSettlement,
  type JobProviderSelectionWorkflow,
} from "../job-provider-selection-workflow";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "../job-request-scope";
import type {
  SignedBodylessInput,
  SignedJsonInput
} from "../signed-request-preparation";
import type {
  SignedReadOptions,
  SignedRequestRun
} from "../signed-request-runtime";
import { redactedReadFailureMessage } from "../signed-read-failure-message";

/**
 * Couples the provider-selection GET and PUT transport lifecycles because a
 * GET can resolve the uncertainty left by a handed-off PUT. The controller
 * remains the semantic authority; this module only captures request facts,
 * signs transport, and publishes the matching evidence entry.
 */

type Reading = JobProviderSelectionReading;
type Preview = JobProviderSelectionPreview;
type Preparing = JobProviderSelectionPreparing;
type Running = JobProviderSelectionRunning;
type ReadyToEdit = JobProviderSelectionReadyToEdit;
type Draft = JobProviderSelectionDraft;
type CancelableEdit = JobProviderSelectionCancelableEdit;

type ProviderSelectionReadRunner = (
  request: SignedJobProviderSelectionReadRequest
) => Promise<JobProviderSelectionReadResult>;

type ProviderSelectionUpdateRunner = (
  request: SignedJobProviderSelectionUpdateRequest
) => Promise<JobProviderSelectionUpdateResult>;
type ProviderSelectionReadRequestRun =
  SignedRequestRun<"job-provider-selection-read">;
type ProviderSelectionUpdateRequestRun =
  SignedRequestRun<"job-provider-selection-update">;
type ProviderSelectionReadSigning = (
  input: SignedBodylessInput
) => Promise<Rfc9421SignedRequest<"GET", undefined>>;
type ProviderSelectionUpdateSigningInput = Omit<
  SignedJsonInput<"PUT">,
  "method"
>;
type ProviderSelectionUpdateSigning = (
  input: ProviderSelectionUpdateSigningInput
) => Promise<Rfc9421SignedRequest<"PUT", string>>;
type ProviderSelectionSignedRequests = Readonly<{
  beginRead: () => ProviderSelectionReadRequestRun;
  executeRead: <Result>(
    options: SignedReadOptions<"job-provider-selection-read", Result>
  ) => Promise<void>;
  beginUpdate: () => ProviderSelectionUpdateRequestRun;
  isCurrentUpdate: (request: ProviderSelectionUpdateRequestRun) => boolean;
  releaseUpdate: (request: ProviderSelectionUpdateRequestRun) => void;
  publishUpdateHandoff: (
    snapshot: DeveloperSnapshot<"job-provider-selection-update">,
    request: ProviderSelectionUpdateRequestRun
  ) => boolean;
  publishUpdateSettlement: (
    snapshot: DeveloperSnapshot<"job-provider-selection-update">,
    request: ProviderSelectionUpdateRequestRun
  ) => boolean;
}>;

export type JobProviderSelectionCoordinator = Readonly<{
  readCurrent: () => Promise<void>;
  beginEdit: (candidate: ReadyToEdit) => boolean;
  replaceDraft: (
    candidate: Draft,
    providerRefs: readonly ProviderRef[]
  ) => boolean;
  toggle: (
    candidate: Draft,
    providerRef: ProviderRef,
    selected: boolean
  ) => boolean;
  clear: (candidate: Draft) => boolean;
  preview: (candidate: Draft) => boolean;
  cancel: (candidate: CancelableEdit) => boolean;
  confirm: (candidate: Preview) => boolean;
  applyEdit: (candidate: CancelableEdit) => boolean;
  discardEdit: (candidate: CancelableEdit) => boolean;
}>;

export type JobProviderSelectionCoordinatorPorts = Readonly<{
  controller: Pick<
    JobProviderSelectionController,
    | "read"
    | "beginRead"
    | "recordRead"
    | "beginEdit"
    | "replaceDraft"
    | "previewDraft"
    | "cancelEdit"
    | "confirmPreview"
    | "recordPreparationFailure"
    | "recordHandoff"
    | "recordUpdateResult"
    | "recordPortFailure"
  >;
  signedRequests: ProviderSelectionSignedRequests;
  signedRequestPreparer: Readonly<{
    signRead: ProviderSelectionReadSigning;
    signUpdate: ProviderSelectionUpdateSigning;
  }>;
  runJobProviderSelectionRead: ProviderSelectionReadRunner;
  runJobProviderSelectionUpdate: ProviderSelectionUpdateRunner;
  armTabLocalRecovery: () => void;
  reportCommitted: () => void;
  readSelectedJobTarget: () => JobSelectionTarget | undefined;
  onUpdateEvent: (event: JobUpdateEvent) => void;
  reportDefinitiveFailure: (message: string) => void;
  readCredentialAuthority: () => Readonly<{
    credential: ImportedSigningCredential | null;
    credentialRevision: number;
    credentialImportRunning: boolean;
  }>;
  readApiClient: () => ApiClient;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readSelectionEditDisabledReason: () => string | undefined;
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
  "The selected Job or signing credential changed, or a credential import started, before the provider selection update was sent. No request was sent.";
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

  function readCurrent(): Promise<void> {
    const authority = readCredentialAuthority();
    const apiClient = readApiClient();
    const scope = readCurrentJobScope();
    if (
      authority.credentialImportRunning ||
      authority.credential === null ||
      scope === undefined ||
      apiClient.origin !== scope.apiOrigin ||
      !credentialIsUsable(authority.credential, apiClient.origin)
    ) return Promise.resolve();
    const reading = controller.beginRead(scope);
    return reading === undefined
      ? Promise.resolve()
      : executeRead(
          reading,
          authority.credential,
          authority.credentialRevision,
          apiClient
        );
  }

  function beginEdit(candidate: ReadyToEdit): boolean {
    if (ports.readSelectionEditDisabledReason() !== undefined) return false;
    return controller.beginEdit(candidate) !== undefined;
  }

  function replaceDraft(
    candidate: Draft,
    providerRefs: readonly ProviderRef[]
  ): boolean {
    if (ports.readSelectionEditDisabledReason() !== undefined) return false;
    return controller.replaceDraft(candidate, providerRefs) !== undefined;
  }

  function preview(candidate: Draft): boolean {
    if (ports.readSelectionEditDisabledReason() !== undefined) return false;
    return controller.previewDraft(candidate) !== undefined;
  }

  function toggle(
    candidate: Draft,
    providerRef: ProviderRef,
    selected: boolean
  ): boolean {
    const providerRefs = selected
      ? [...candidate.draftProviderRefs, providerRef]
      : candidate.draftProviderRefs.filter((ref) => ref !== providerRef);
    return replaceDraft(candidate, providerRefs);
  }

  function clear(candidate: Draft): boolean {
    return replaceDraft(candidate, []);
  }

  function cancel(candidate: CancelableEdit): boolean {
    return controller.cancelEdit(candidate) !== undefined;
  }

  function confirm(candidate: Preview): boolean {
    if (ports.readSelectionEditDisabledReason() !== undefined) return false;
    const target = ports.readSelectedJobTarget();
    const preparing = controller.confirmPreview(candidate);
    if (preparing === undefined) return false;
    void executeUpdate(preparing, target);
    return true;
  }

  function applyEdit(candidate: CancelableEdit): boolean {
    if (ports.readSelectionEditDisabledReason() !== undefined) return false;
    const previewCandidate = candidate.status === "draft"
      ? controller.previewDraft(candidate)
      : candidate.status === "preparation-failed"
        ? controller.cancelEdit(candidate)
        : candidate;
    if (
      previewCandidate?.status !== "preview-replace" &&
      previewCandidate?.status !== "preview-clear"
    ) return false;
    return confirm(previewCandidate);
  }

  function discardEdit(candidate: CancelableEdit): boolean {
    let current: JobProviderSelectionWorkflow = candidate;
    while (jobProviderSelectionEditIsCancelable(current)) {
      const next = controller.cancelEdit(current);
      if (next === undefined) return false;
      current = next;
    }
    return true;
  }

  async function executeRead(
    reading: Reading,
    credential: ImportedSigningCredential,
    credentialRevision: number,
    apiClient: ApiClient
  ): Promise<void> {
    const scope = reading.scope;
    const request = signedRequests.beginRead();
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
      prepare: () => signedRequestPreparer.signRead({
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

  async function executeUpdate(preparing: Preparing, target: JobSelectionTarget | undefined): Promise<void> {
    const authority = readCredentialAuthority();
    const credential = authority.credential;
    const apiClient = readApiClient();
    const scope = readCurrentJobScope();
    if (
      authority.credentialImportRunning ||
      credential === null ||
      scope === undefined ||
      !credentialIsUsable(credential, apiClient.origin) ||
      authority.credentialRevision !== preparing.scope.credentialRevision ||
      !sameJobRequestScope(scope, preparing.scope) ||
      apiClient.origin !== preparing.scope.apiOrigin ||
      credential.principalRef !== preparing.scope.principalRef
    ) {
      const failed = controller.recordPreparationFailure(
        preparing,
        UPDATE_AUTHORITY_FAILURE
      );
      if (failed?.status === "preparation-failed") {
        ports.reportDefinitiveFailure(failed.message);
      }
      return;
    }

    const request = signedRequests.beginUpdate();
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
        signedRequest = await signedRequestPreparer.signUpdate({
          credential,
          url: buildJobProviderSelectionUpdateUrl(apiClient, {
            jobRef: preparing.scope.jobRef
          }),
          body,
          expectedApiOrigin: preparing.scope.apiOrigin
        });
      } catch (error) {
        if (!signedRequests.isCurrentUpdate(request)) return;
        const failed = controller.recordPreparationFailure(
          preparing,
          safePreparationFailure(error, UPDATE_PREPARATION_FAILURE)
        );
        if (failed?.status === "preparation-failed") {
          ports.reportDefinitiveFailure(failed.message);
        }
        return;
      }

      if (!signedRequests.isCurrentUpdate(request)) return;
      const blocked = ports.readSelectionEditDisabledReason();
      if (blocked !== undefined) {
        const failed = controller.recordPreparationFailure(preparing, `${blocked} No provider-selection update was sent.`);
        if (failed?.status === "preparation-failed") ports.reportDefinitiveFailure(failed.message);
        return;
      }
      if (
        controller.read().workflow !== preparing ||
        !readCurrentAuthorityMatches(
          credential,
          authority.credentialRevision,
          preparing.scope
        )
      ) {
        const failed = controller.recordPreparationFailure(
          preparing,
          UPDATE_AUTHORITY_FAILURE
        );
        if (failed?.status === "preparation-failed") {
          ports.reportDefinitiveFailure(failed.message);
        }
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
      if (!signedRequests.publishUpdateHandoff(requestSnapshot, request)) return;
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

      if (!signedRequests.isCurrentUpdate(request)) return;
      const settled = controller.recordUpdateResult(
        running,
        updateSettlement(result, renderSecrets)
      );
      if (settled === undefined) return;
      const settlement = {
        ...requestSnapshot,
        ...developerSnapshotFromJobProviderSelectionUpdateResult(
          result,
          renderSecrets
        )
      };
      if (!signedRequests.publishUpdateSettlement(settlement, request)) return;
      if (settled.status === "committed") {
        if (target !== undefined && !sameResourceValue(running.currentProviderRefs, settled.currentProviderRefs)) {
          ports.onUpdateEvent({ kind: "job-providers-changed", target });
        }
        ports.reportCommitted();
      } else if (settled.status === "rejected") {
        ports.reportDefinitiveFailure(settled.outcome.summary);
      }
    } finally {
      signedRequests.releaseUpdate(request);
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
    return !authority.credentialImportRunning &&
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
    if (!signedRequests.isCurrentUpdate(request)) return;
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
    if (!signedRequests.publishUpdateSettlement(settlement, request)) return;
  }

  return Object.freeze({
    readCurrent,
    beginEdit,
    replaceDraft,
    toggle,
    clear,
    preview,
    cancel,
    confirm,
    applyEdit,
    discardEdit
  });
}

function safePreparationFailure(error: unknown, fallback: string): string {
  return error instanceof RequestInputError ? error.message : fallback;
}

function updateSettlement(
  result: JobProviderSelectionUpdateResult,
  renderSecrets: readonly string[]
): JobProviderSelectionUpdateSettlement {
  if (result.status === "committed") {
    return {
      kind: "committed",
      httpStatus: result.httpStatus,
      currentProviderRefs: result.response.providerRefs
    };
  }
  if (result.status === "rejected") {
    return {
      kind: "rejected",
      httpStatus: result.httpStatus,
      summary: redactText(problemSummary(result.problem), renderSecrets)
    };
  }
  return {
    kind: "unconfirmed",
    message: redactText(result.message, renderSecrets)
  };
}
