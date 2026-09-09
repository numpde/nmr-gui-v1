/** Signs complete-set edits for the current Job and settles them only while their captured request authority remains current. */
import { discoveryFailureFromResult } from "../discovery-failure";
import type { ApiClient } from "../../../api/client";
import { buildJobUploadSetBody, buildJobUploadSetUrl, type runJobUploadSetRead, type runJobUploadSetReplace } from "../../../api/job-upload-set";
import type { UploadMetadata, UploadRef } from "../../../api/upload-metadata";
import type { AdmittedSigningCredential } from "../credential-session-controller";
import type { SelectedJob } from "../selected-job-state";
import type { JobUploadSetController } from "../job-upload-set-controller";
import type { JobUploadSetReady, JobUploadSetReplacement } from "../job-upload-set-state";
import { jobRequestScope, sameJobRequestScope, type JobRequestScope } from "../job-request-scope";
import type { SignedRequestPreparer } from "../signed-request-preparation";
import type { SignedRequestRuntime } from "../signed-request-runtime";
import { bodylessRequestRenderSecrets, jsonRequestRenderSecrets, projectQueryRenderSecrets } from "../developer-request-secrets";
import { developerRequestSnapshot, developerSnapshotFromResult, freezeDeveloperSnapshot, developerSnapshotFromSignedJsonMutation } from "../developer-request-evidence";

type JobUploadSetCoordinatorPorts = Readonly<{
  controller: JobUploadSetController; signedRequests: SignedRequestRuntime; preparer: SignedRequestPreparer;
  runJobUploadSetRead: typeof runJobUploadSetRead; runJobUploadSetReplace: typeof runJobUploadSetReplace;
  readScope: () => JobRequestScope | undefined;
  readSelectedJob: () => SelectedJob | undefined;
  readCredential: () => AdmittedSigningCredential | null;
  credentialIsUsable: (credential: AdmittedSigningCredential, origin: string) => boolean;
  readApiClient: () => ApiClient;
  armTabLocalRecovery: () => void;
}>;

/** Admits commands for the currently observed Job and uses GET readback, never automatic PUT replay, after uncertain updates. */
export function createJobUploadSetCoordinator(ports: JobUploadSetCoordinatorPorts) {
  const { controller, signedRequests } = ports;
  function admit(job: SelectedJob) {
    const scope = ports.readScope();
    const credential = ports.readCredential();
    if (ports.readSelectedJob() !== job || job.observation !== "current" || scope === undefined ||
      !sameJobRequestScope(scope, jobRequestScope(job.target.scope, job.target.selection)) || credential === null ||
      !ports.credentialIsUsable(credential, scope.apiOrigin)) return undefined;
    return { scope, credential, api: ports.readApiClient() };
  }
  function read(job: SelectedJob): void {
    const admitted = admit(job);
    if (admitted === undefined) return;
    const { scope, credential, api } = admitted;
    const attempt = controller.beginRead(scope);
    if (attempt === undefined) return;
    const request = signedRequests.begin("job-upload-set-read");
    const secrets = bodylessRequestRenderSecrets(credential.credentialId,
      [...projectQueryRenderSecrets(scope.projectRef), scope.jobRef]);
    void signedRequests.executeRead({ request, renderSecrets: secrets,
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
        `${result.message} Read the current attachment set before making another change.`, result.status === "unconfirmed");
      signedRequests.publishSettlement(freezeDeveloperSnapshot({
        ...snapshot, ...developerSnapshotFromSignedJsonMutation(result, secrets)
      }), request);
    } catch {
      const candidate = handedOff ?? attempt;
      if (!controller.owns(candidate, ports.readScope()) || !signedRequests.isCurrent(request)) return;
      const message = handedOff === undefined
        ? "The attachment update could not be prepared. No update was sent."
        : "The attachment update could not be confirmed. Read the current set before changing it.";
      controller.failReplace(candidate, ports.readScope(), message, handedOff !== undefined);
      if (snapshot !== undefined) signedRequests.publishSettlement(freezeDeveloperSnapshot({ ...snapshot,
        outcome: { kind: "client", cause: "port-failure", message } }), request);
    } finally { signedRequests.release(request); }
  }
  function change(candidate: JobUploadSetReady, job: SelectedJob, ref: UploadRef, action: "attach" | "detach"): void {
    const admitted = admit(job);
    if (admitted === undefined || job.snapshot.state === "cancelled") return;
    const attempt = controller.beginReplace(candidate, admitted.scope, ref, action);
    if (attempt !== undefined) void replace(attempt, admitted.credential, admitted.api);
  }
  return {
    read,
    attach: (candidate: JobUploadSetReady, job: SelectedJob, upload: UploadMetadata) => {
      if (upload.projectRef !== job.target.scope.projectRef || (job.snapshot.state === "open" && upload.finalizedAt === null)) return;
      change(candidate, job, upload.uploadRef, "attach");
    },
    detach: (candidate: JobUploadSetReady, job: SelectedJob, ref: UploadRef) => change(candidate, job, ref, "detach"),
    discardRecovery: controller.discardRecovery
  };
}
