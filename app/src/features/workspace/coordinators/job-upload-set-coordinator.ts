/** Signs complete-set edits for the current Job and settles them only while their captured request authority remains current. */
import { jobSelectionEditBlock } from "../job-selection-edit";
import { jobSelectionEditBlockMessage } from "../job-selection-presentation";
import { redactText } from "../../../diagnostics/redaction";
import { discoveryFailureFromResult } from "../discovery-failure";
import type { ApiClient } from "../../../api/client";
import { buildJobUploadSetBody, buildJobUploadSetUrl, type runJobUploadSetRead, type runJobUploadSetReplace } from "../../../api/job-upload-set";
import type { UploadMetadata, UploadRef } from "../../../api/upload-metadata";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import { selectedJobRequestTarget, type SelectedJob } from "../selected-job-state";
import type { JobUploadSetController } from "../job-upload-set-controller";
import { jobUploadSetAdditionMetadata, type JobUploadSetReady, type JobUploadSetEdit, type JobUploadSetReplacement } from "../job-upload-set-state";
import type { UploadDirectoryState } from "../upload-directory-state";
import { jobRequestScope, sameJobRequestScope, type JobRequestScope } from "../job-request-scope";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { sameProjectRequestScope } from "../project-request-scope";
import type { SelectedUploadTarget } from "../selected-upload-state";
import { bodylessRequestRenderSecrets, jsonRequestRenderSecrets, projectQueryRenderSecrets } from "../developer-request-secrets";
import { developerRequestSnapshot, developerSnapshotFromResult, freezeDeveloperSnapshot, developerSnapshotFromSignedJsonMutation } from "../developer-request-evidence";

type JobUploadSetCoordinatorPorts = Readonly<{
  controller: JobUploadSetController; signedRequests: SignedRequestRuntime; preparer: SignedRequestPreparer;
  runJobUploadSetRead: typeof runJobUploadSetRead; runJobUploadSetReplace: typeof runJobUploadSetReplace;
  readScope: () => JobRequestScope | undefined;
  readSelectedJob: () => SelectedJob | undefined;
  readUploadDirectory: () => UploadDirectoryState;
  readCredential: () => AdmittedSigningCredential | null;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient;
  armTabLocalRecovery: () => void;
  reportCommitted: () => void;
  reportDefinitiveFailure: (message: string) => void;
}>;

/** Allows retained-identity reads, admits edits only from current Job observations, and reconciles uncertain updates by GET without PUT replay. */
export function createJobUploadSetCoordinator(ports: JobUploadSetCoordinatorPorts) {
  const { controller, signedRequests } = ports;
  /** Retire only requests whose membership view deletion actually superseded, even if publication throws. */
  function observeUploadDeletion(target: SelectedUploadTarget): void {
    const previous = controller.read().view;
    const scoped = previous.status !== "idle" && sameProjectRequestScope(previous.scope, target.scope);
    const cancelRead = scoped && previous.status === "reading" ? signedRequests.captureCancellation("job-upload-set-read") : undefined;
    const cancelReplace = scoped && (previous.status === "preparing" || previous.status === "updating")
      ? signedRequests.captureCancellation("job-upload-set-replace") : undefined;
    try { controller.observeUploadDeletion(target.scope, target.uploadRef); }
    finally {
      if (controller.read().view !== previous) { cancelRead?.(); cancelReplace?.(); }
    }
  }
  function admit(job: SelectedJob) {
    const target = selectedJobRequestTarget(job);
    const scope = ports.readScope();
    const credential = ports.readCredential();
    if (ports.readSelectedJob() !== job || target === undefined || scope === undefined ||
      !sameJobRequestScope(scope, jobRequestScope(target.scope, target.selection)) || credential === null ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)) return undefined;
    return { scope, credential, api: ports.readApiClient() };
  }
  function read(job: SelectedJob): Promise<void> {
    const admitted = admit(job);
    if (admitted === undefined) return Promise.resolve();
    const { scope, credential, api } = admitted;
    const attempt = controller.beginRead(scope);
    if (attempt === undefined) return Promise.resolve();
    const request = signedRequests.begin("job-upload-set-read");
    const secrets = bodylessRequestRenderSecrets(credential.credentialId,
      [...projectQueryRenderSecrets(scope.projectRef), scope.jobRef]);
    return signedRequests.executeRead({ request, renderSecrets: secrets,
      ownsRequest: () => controller.owns(attempt, ports.readScope()),
      prepare: () => ports.preparer.get({ credential, expectedApiOrigin: scope.apiOrigin, url: buildJobUploadSetUrl(api, scope.jobRef) }),
      invoke: (signedRequest, signal) => ports.runJobUploadSetRead({ signedRequest, signal, expectedApiOrigin: scope.apiOrigin, jobRef: scope.jobRef }),
      accept: (result) => {
        if (result.status === "success") controller.completeRead(attempt, ports.readScope(), result.response);
        else {
          const failure = discoveryFailureFromResult(result, secrets);
          const reason = "message" in failure ? failure.message : failure.title;
          controller.failRead(attempt, ports.readScope(), `Job attachments could not be read. ${reason}`);
        }
        return developerSnapshotFromResult(result, secrets);
      },
      fail: () => controller.failRead(attempt, ports.readScope(), "Job attachments could not be loaded. Read them again before changing them.")
    });
  }

  async function replace(attempt: JobUploadSetReplacement, credential: AdmittedSigningCredential, api: ApiClient): Promise<void> {
    const request = signedRequests.begin("job-upload-set-replace");
    const body = buildJobUploadSetBody(attempt.intended);
    const secrets = jsonRequestRenderSecrets(credential.credentialId,
      [...projectQueryRenderSecrets(attempt.scope.projectRef), attempt.scope.jobRef, ...attempt.intended], body);
    let handedOff: JobUploadSetReplacement | undefined;
    let snapshot: ReturnType<typeof developerRequestSnapshot<"job-upload-set-replace">> | undefined;
    try {
      const signedRequest = await ports.preparer.json({ credential, expectedApiOrigin: attempt.scope.apiOrigin,
        method: "PUT", url: buildJobUploadSetUrl(api, attempt.scope.jobRef), body });
      if (!signedRequests.isCurrent(request)) return;
      if (!controller.owns(attempt, ports.readScope())) return;
      const blocked = jobSelectionEditBlock(ports.readSelectedJob());
      if (blocked !== undefined) {
        const message = `${jobSelectionEditBlockMessage(blocked)} No upload-selection update was sent.`;
        controller.failReplace(attempt, ports.readScope(), message, false);
        ports.reportDefinitiveFailure(message);
        return;
      }
      handedOff = controller.handoff(attempt, ports.readScope());
      if (handedOff === undefined) return;
      snapshot = developerRequestSnapshot({ owner: "job-upload-set-replace", method: "PUT", url: signedRequest.url, headers: signedRequest.headers, secrets });
      ports.armTabLocalRecovery();
      if (!signedRequests.publishHandoff(snapshot, request)) return;
      const result = await ports.runJobUploadSetReplace({ signedRequest, signal: request.lease.signal,
        expectedApiOrigin: attempt.scope.apiOrigin, jobRef: attempt.scope.jobRef });
      if (!controller.owns(handedOff, ports.readScope()) || !signedRequests.isCurrent(request)) return;
      if (result.status === "success") controller.completeReplace(handedOff, ports.readScope(), result.response);
      else controller.failReplace(handedOff, ports.readScope(),
        redactText(result.message, secrets), result.status === "unconfirmed");
      signedRequests.publishSettlement(freezeDeveloperSnapshot({
        ...snapshot, ...developerSnapshotFromSignedJsonMutation(result, secrets)
      }), request);
      if (result.status === "success") ports.reportCommitted();
      else if (result.status === "rejected") ports.reportDefinitiveFailure(redactText(result.message, secrets));
    } catch {
      const candidate = handedOff ?? attempt;
      if (!controller.owns(candidate, ports.readScope()) || !signedRequests.isCurrent(request)) return;
      const message = handedOff === undefined
        ? "The attachment update could not be prepared. No update was sent."
        : "The attachment update could not be confirmed.";
      controller.failReplace(candidate, ports.readScope(), message, handedOff !== undefined);
      if (handedOff === undefined) ports.reportDefinitiveFailure(message);
      if (snapshot !== undefined) signedRequests.publishSettlement(freezeDeveloperSnapshot({ ...snapshot,
        outcome: { kind: "client", cause: "port-failure", message } }), request);
    } finally { signedRequests.release(request); }
  }
  function admitEdit(job: SelectedJob) {
    return jobSelectionEditBlock(job) !== undefined ? undefined : admit(job);
  }
  function canAttach(job: SelectedJob, upload: UploadMetadata): boolean {
    return upload.projectRef === job.target.scope.projectRef &&
      (job.snapshot.state !== "open" || upload.finalizedAt !== null);
  }
  return {
    observeUploadDeletion,
    read,
    beginEdit: (candidate: JobUploadSetReady, job: SelectedJob) => {
      const admitted = admitEdit(job);
      return admitted !== undefined && controller.beginEdit(candidate, admitted.scope);
    },
    attach: (candidate: JobUploadSetEdit, job: SelectedJob, upload: UploadMetadata) => {
      const admitted = admitEdit(job);
      if (admitted !== undefined && canAttach(job, upload)) controller.attach(candidate, admitted.scope, upload);
    },
    detach: (candidate: JobUploadSetEdit, job: SelectedJob, ref: UploadRef) => {
      const admitted = admitEdit(job);
      if (admitted !== undefined) controller.detach(candidate, admitted.scope, ref);
    },
    restore: (candidate: JobUploadSetEdit, job: SelectedJob, ref: UploadRef) => {
      const admitted = admitEdit(job);
      if (admitted !== undefined) controller.restore(candidate, admitted.scope, ref);
    },
    save: (candidate: JobUploadSetEdit, job: SelectedJob) => {
      // A Job may have opened and an Upload finalized since the local draft was made.
      const admitted = admitEdit(job);
      if (admitted === undefined || !jobUploadSetAdditionMetadata(candidate, ports.readUploadDirectory())
        .every((upload) => canAttach(job, upload))) return;
      const attempt = controller.beginReplace(candidate, admitted.scope);
      if (attempt !== undefined) void replace(attempt, admitted.credential, admitted.api);
    },
    cancelEdit: controller.cancelEdit,
    discardRecovery: controller.discardRecovery
  };
}
