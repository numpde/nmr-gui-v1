/** Owns transfer stages and recovery; accepted reservation/finalization stages report facts to the update policy. */
import type { WorkspaceUpdateEvent } from "../workspace-update-policy";
import { uploadPresentationIssue } from "../../../api/upload-presentation";
/** Orders signed reservation, transient byte publication and finalization under one cancellable Project transfer. */
import { redactText } from "../../../diagnostics/redaction";
import type { ApiClient } from "../../../api/client";
import type { OperationRef } from "../../../api/operation-ref";
import { uploadDescriptionIssue } from "../upload-description-input";
import { buildUploadOperationUrl, type UploadMutationResult,
  type runUploadCreate, type runUploadPublishCapability, type runUploadFinalize } from "../../../api/upload-transfer-api";
import type { runUploadBytePublication } from "../../../api/upload-byte-publication";
import type { Rfc9421SignedRequest } from "../../../auth/rfc9421-signing";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import type { UploadTransferController } from "../upload-transfer-controller";
import type { UploadTransferRunning, UploadTransferRecovery, UploadTransferFailure } from "../upload-transfer-state";
import { sameProjectRequestScope, type ProjectRequestScope } from "../project-request-scope";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { developerRequestSnapshot, freezeDeveloperSnapshot, developerSnapshotFromSignedJsonMutation } from "../developer-request-evidence";
import { jsonRequestRenderSecrets, projectQueryRenderSecrets } from "../developer-request-secrets";

type UploadTransferCoordinatorPorts = Readonly<{
  reportOutcome: (message: string, tone: "success" | "error") => void;
  controller: UploadTransferController;
  signedRequests: SignedRequestRuntime;
  preparer: SignedRequestPreparer;
  runUploadCreate: typeof runUploadCreate;
  runUploadPublishCapability: typeof runUploadPublishCapability;
  runUploadFinalize: typeof runUploadFinalize;
  runUploadBytePublication: typeof runUploadBytePublication;
  createOperationRef: () => OperationRef;
  readScope: () => ProjectRequestScope | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient;
  armTabLocalRecovery: () => void;
  onUpdateEvent: (event: WorkspaceUpdateEvent) => void;
}>;

/** Runs controller-owned phases with fresh signatures; retries preserve the reservation identity and selected bytes. */
/** Create transfer commands that retain staged recovery and report each accepted
 * reservation/finalization independently, without choosing directory reads. */
export function createUploadTransferCoordinator(ports: UploadTransferCoordinatorPorts) {
  const { controller, signedRequests } = ports;
  function owns(attempt: UploadTransferRunning): boolean {
    const scope = ports.readScope();
    return controller.owns(attempt) && scope !== undefined && sameProjectRequestScope(attempt.transfer.scope, scope);
  }

  function reportFailure(attempt: UploadTransferRunning, message: string): void {
    const target = attempt.step.kind === "reserve"
      ? `Upload ${attempt.transfer.file.name} in Project ${attempt.transfer.scope.projectRef}`
      : `Upload ${attempt.step.upload.uploadRef}`;
    ports.reportOutcome(`${target}: ${message}`, "error");
  }
  function fail(attempt: UploadTransferRunning, failure: UploadTransferFailure): void {
    if (!owns(attempt)) return;
    controller.recordFailure(attempt, failure);
    reportFailure(attempt, failure.message);
  }
  function failPublication(attempt: UploadTransferRunning, failure: UploadTransferFailure): void {
    if (!owns(attempt)) return;
    controller.recordPublicationFailure(attempt, failure);
    reportFailure(attempt, failure.message);
  }

  async function signedStep<Body extends string | undefined, Value>(attempt: UploadTransferRunning,
    credential: AdmittedSigningCredential,
    prepare: () => Promise<Rfc9421SignedRequest<"POST", Body>>,
    invoke: (signedRequest: Rfc9421SignedRequest<"POST", Body>, signal: AbortSignal) => Promise<UploadMutationResult<Value>>
  ): Promise<UploadMutationResult<Value> | UploadTransferFailure | undefined> {
    const request = signedRequests.begin("upload-transfer");
    const secrets = jsonRequestRenderSecrets(credential.credentialId,
      [...projectQueryRenderSecrets(attempt.transfer.scope.projectRef), attempt.transfer.reservation.operationRef,
        ...(attempt.step.kind === "reserve" ? [] : [attempt.step.upload.uploadRef, encodeURIComponent(attempt.step.upload.uploadRef)])],
      attempt.transfer.body);
    let snapshot: ReturnType<typeof developerRequestSnapshot<"upload-transfer">> | undefined;
    try {
      const signedRequest = await prepare();
      if (!owns(attempt) || !signedRequests.isCurrent(request)) return undefined;
      snapshot = developerRequestSnapshot({ owner: "upload-transfer", method: "POST",
        url: signedRequest.url, headers: signedRequest.headers, secrets });
      ports.armTabLocalRecovery();
      if (!signedRequests.publishHandoff(snapshot, request)) return undefined;
      const result = await invoke(signedRequest, request.lease.signal);
      if (!owns(attempt) || !signedRequests.isCurrent(request)) return undefined;
      signedRequests.publishSettlement(freezeDeveloperSnapshot({
        ...snapshot, ...developerSnapshotFromSignedJsonMutation(result, secrets)
      }), request);
      return result.status === "success" ? result : { ...result, message: redactText(result.message, secrets) };
    } catch {
      if (!owns(attempt) || !signedRequests.isCurrent(request)) return undefined;
      const message = snapshot === undefined
        ? "The Upload request could not be prepared. No request was sent; retry this step."
        : "The Upload request outcome could not be confirmed. Retry the same step.";
      if (snapshot !== undefined) signedRequests.publishSettlement(freezeDeveloperSnapshot({ ...snapshot,
        outcome: { kind: "client", cause: "port-failure", message } }), request);
      return { status: snapshot === undefined ? "not-sent" : "unconfirmed", message };
    } finally {
      signedRequests.release(request);
    }
  }

  async function execute(attempt: UploadTransferRunning, credential: AdmittedSigningCredential, api: ApiClient): Promise<void> {
    const common = { credential, expectedApiOrigin: attempt.transfer.scope.apiOrigin };
    if (attempt.step.kind === "reserve") {
      const result = await signedStep(attempt, credential,
        () => ports.preparer.json({ ...common, method: "POST", url: api.url("/v1/uploads"), body: attempt.transfer.body }),
        (signedRequest, signal) => ports.runUploadCreate({ signedRequest, signal, expectedApiOrigin: common.expectedApiOrigin,
          reservation: attempt.transfer.reservation, principalRef: attempt.transfer.scope.principalRef }));
      if (result === undefined) return;
      if (result.status !== "success") { fail(attempt, result); return; }
      const next = controller.advance(attempt, { kind: "publish", upload: result.response });
      try { ports.onUpdateEvent({ kind: "upload-reserved", scope: attempt.transfer.scope }); }
      catch {
        ports.reportOutcome(`Upload ${result.response.uploadRef}: Reserved, but the Uploads list could not refresh. File upload will continue.`, "error");
      }
      if (next !== undefined) await execute(next, credential, api);
      return;
    }
    const upload = attempt.step.upload;
    if (attempt.step.kind === "publish") {
      const grant = await signedStep(attempt, credential,
        () => ports.preparer.post({ ...common, url: buildUploadOperationUrl(api, upload.uploadRef, "publish-capability") }),
        (signedRequest, signal) => ports.runUploadPublishCapability({ signedRequest, signal, expectedApiOrigin: common.expectedApiOrigin, upload }));
      if (grant === undefined) return;
      if (grant.status !== "success") { fail(attempt, grant); return; }
      if (!owns(attempt)) return;
      const request = signedRequests.begin("upload-transfer");
      try {
        const result = await ports.runUploadBytePublication({ file: attempt.transfer.file, grant: grant.response, signal: request.lease.signal });
        if (!owns(attempt) || !signedRequests.isCurrent(request)) return;
        if (result.status !== "success") { failPublication(attempt, result); return; }
      } catch {
        if (!owns(attempt) || !signedRequests.isCurrent(request)) return;
        failPublication(attempt, {
          status: "unconfirmed", message: "Publication could not be confirmed. Finalize the Upload before publishing again."
        });
        return;
      } finally { signedRequests.release(request); }
      const next = controller.recordPublicationSuccess(attempt);
      if (next !== undefined) await execute(next, credential, api);
      return;
    }
    const result = await signedStep(attempt, credential,
      () => ports.preparer.post({ ...common, url: buildUploadOperationUrl(api, upload.uploadRef, "finalize") }),
      (signedRequest, signal) => ports.runUploadFinalize({ signedRequest, signal, expectedApiOrigin: common.expectedApiOrigin, upload }));
    if (result === undefined) return;
    if (result.status !== "success") { fail(attempt, result); return; }
    if (!owns(attempt)) return;
    controller.complete(attempt, result.response);
    try { ports.onUpdateEvent({ kind: "upload-finalized", scope: attempt.transfer.scope }); }
    catch {
      ports.reportOutcome(`Upload ${upload.uploadRef}: File uploaded, but the Uploads list could not refresh.`, "error");
      return;
    }
    ports.reportOutcome(`Upload ${upload.uploadRef}: File uploaded.`, "success");
  }

  function credentialFor(scope: ProjectRequestScope): AdmittedSigningCredential | undefined {
    const current = ports.readScope();
    const credential = ports.readCredential();
    return current !== undefined && sameProjectRequestScope(current, scope) && credential !== null &&
      credential.principalRef === scope.principalRef && ports.credentialIsUsable(credential, scope.apiOrigin)
      ? credential : undefined;
  }
  function resume(candidate: UploadTransferRecovery, action: "retry" | "operator-confirmed"): void {
      const scope = ports.readScope();
      if (scope === undefined) return;
      const credential = credentialFor(scope);
      if (credential === undefined) return;
      const attempt = controller.resume(candidate, scope, action,
        candidate.retry === "new-upload" ? ports.createOperationRef() : undefined);
      if (attempt !== undefined) void execute(attempt, credential, ports.readApiClient());
  }
  return {
    start: (scope: ProjectRequestScope, file: File, description: string) => {
      const credential = credentialFor(scope);
      if (credential === undefined) return;
      const current = controller.read();
      if (current.status === "running" || current.status === "recovery") return;
      const issue = file.size === 0 || !Number.isSafeInteger(file.size)
        ? "Choose a nonempty file with a readable size." : uploadPresentationIssue(file.name, file.type) ?? uploadDescriptionIssue(description);
      if (issue !== undefined) {
        ports.reportOutcome(`Upload ${file.name} in Project ${scope.projectRef}: ${issue}`, "error");
        return;
      }
      const attempt = controller.begin(scope, file, { operationRef: ports.createOperationRef(), projectRef: scope.projectRef,
        byteLength: file.size, filename: file.name, mediaType: file.type, description });
      if (attempt !== undefined) void execute(attempt, credential, ports.readApiClient());
    },
    retry: (candidate: UploadTransferRecovery) => resume(candidate, "retry"),
    retryAfterDiagnosis: (candidate: UploadTransferRecovery) => resume(candidate, "operator-confirmed"),
    discard: controller.discard
  };
}
