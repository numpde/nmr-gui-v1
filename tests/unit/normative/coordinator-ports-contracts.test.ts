import { describe, expect, it } from "vitest";

import type { JobCancellationCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-cancellation-coordinator";
import type { JobDeletionCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-deletion-coordinator";
import type { JobCreateCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-create-coordinator";
import type { JobDescriptionUpdateCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-description-update-coordinator";
import type { JobProviderSelectionCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-provider-selection-coordinator";
import type { JobStateUpdateCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-state-update-coordinator";
import type { AuthenticationVerificationCoordinatorPorts } from "../../../src/features/workspace/coordinators/authentication-verification-coordinator";
import type { JobListReadCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-list-read-coordinator";
import type { ProjectReadCoordinatorPorts } from "../../../src/features/workspace/coordinators/project-read-coordinator";
import type { DirectoryDiscoveryReadCoordinatorPorts } from "../../../src/features/workspace/coordinators/directory-discovery-read-coordinator";

type JobCreateRun = ReturnType<JobCreateCoordinatorPorts["signedRequests"]["begin"]>;
type JobCreateSignedRequest = Awaited<
  ReturnType<JobCreateCoordinatorPorts["signedRequestPreparer"]["sign"]>
>;
type JobCreateReadRun = ReturnType<
  JobCreateCoordinatorPorts["readRequests"]["begin"]
>;
type JobCreateReadSignedRequest = Awaited<
  ReturnType<JobCreateCoordinatorPorts["readRequestPreparer"]["sign"]>
>;
type DescriptionRun = ReturnType<JobDescriptionUpdateCoordinatorPorts["signedRequests"]["begin"]>;
type DescriptionSignedRequest = Awaited<
  ReturnType<JobDescriptionUpdateCoordinatorPorts["signedRequestPreparer"]["sign"]>
>;
type CancellationRun = ReturnType<JobCancellationCoordinatorPorts["signedRequests"]["begin"]>;
type CancellationSignedRequest = Awaited<
  ReturnType<JobCancellationCoordinatorPorts["signedRequestPreparer"]["sign"]>
>;
type DeletionRun = ReturnType<JobDeletionCoordinatorPorts["signedRequests"]["begin"]>;
type DeletionSignedRequest = Awaited<
  ReturnType<JobDeletionCoordinatorPorts["signedRequestPreparer"]["sign"]>
>;
type StateUpdateRun = ReturnType<
  JobStateUpdateCoordinatorPorts["signedRequests"]["begin"]
>;
type StateUpdateSignedRequest = Awaited<
  ReturnType<JobStateUpdateCoordinatorPorts["signedRequestPreparer"]["sign"]>
>;
type ProviderReadRun = ReturnType<
  JobProviderSelectionCoordinatorPorts["signedRequests"]["beginRead"]
>;
type ProviderUpdateRun = ReturnType<
  JobProviderSelectionCoordinatorPorts["signedRequests"]["beginUpdate"]
>;
type ProviderReadSignedRequest = Awaited<
  ReturnType<JobProviderSelectionCoordinatorPorts["signedRequestPreparer"]["signRead"]>
>;
type ProviderUpdateSignedRequest = Awaited<
  ReturnType<JobProviderSelectionCoordinatorPorts["signedRequestPreparer"]["signUpdate"]>
>;
type AuthenticationVerificationRun = ReturnType<
  AuthenticationVerificationCoordinatorPorts["signedRequests"]["begin"]
>;
type AuthenticationVerificationSignedRequest = Awaited<
  ReturnType<AuthenticationVerificationCoordinatorPorts["signedRequestPreparer"]["sign"]>
>;
type JobListRun = ReturnType<JobListReadCoordinatorPorts["requests"]["begin"]>;
type JobListSignedRequest = Awaited<
  ReturnType<JobListReadCoordinatorPorts["signedRequestPreparer"]["sign"]>
>;
type ProjectListRun = ReturnType<ProjectReadCoordinatorPorts["requests"]["begin"]>;
type ProjectListSignedRequest = Awaited<
  ReturnType<ProjectReadCoordinatorPorts["signedRequestPreparer"]["sign"]>
>;
type AnalysisKindListRun = ReturnType<
  DirectoryDiscoveryReadCoordinatorPorts["analysisKindRequests"]["begin"]
>;
type AnalysisProviderListRun = ReturnType<
  DirectoryDiscoveryReadCoordinatorPorts["analysisProviderRequests"]["begin"]
>;
type DirectoryDiscoverySignedRequest = Awaited<
  ReturnType<
    DirectoryDiscoveryReadCoordinatorPorts["signedRequestPreparer"]["sign"]
  >
>;

function checkJobCreateSignedRequest(request: JobCreateSignedRequest): void {
  const method: "POST" = request.method;
  const body: string = request.body;
  void method;
  void body;
  // @ts-expect-error Job-create signing cannot produce PATCH.
  const patch: "PATCH" = request.method;
  void patch;
}

function checkJobCreateReadSignedRequest(
  request: JobCreateReadSignedRequest
): void {
  const method: "GET" = request.method;
  const body: undefined = request.body;
  void method;
  void body;
}

function checkDescriptionSignedRequest(
  request: DescriptionSignedRequest
): void {
  const method: "PATCH" = request.method;
  void method;
  // @ts-expect-error Description update signing cannot produce POST.
  const post: "POST" = request.method;
  void post;
}

function checkCancellationSignedRequest(
  request: CancellationSignedRequest
): void {
  const method: "PUT" = request.method;
  const body: undefined = request.body;
  void method;
  void body;
}

function checkDeletionSignedRequest(request: DeletionSignedRequest): void {
  const method: "DELETE" = request.method;
  const body: undefined = request.body;
  void method;
  void body;
}

function checkStateUpdateSignedRequest(
  request: StateUpdateSignedRequest
): void {
  const method: "PUT" = request.method;
  const body: string = request.body;
  void method;
  void body;
}

function checkProviderSignedRequests(
  readRequest: ProviderReadSignedRequest,
  updateRequest: ProviderUpdateSignedRequest
): void {
  const readMethod: "GET" = readRequest.method;
  const readBody: undefined = readRequest.body;
  const updateMethod: "PUT" = updateRequest.method;
  const updateBody: string = updateRequest.body;
  void readMethod;
  void readBody;
  void updateMethod;
  void updateBody;
}

function checkJobCreatePorts(ports: JobCreateCoordinatorPorts): void {
  const run: JobCreateRun = ports.signedRequests.begin();
  const owner: "job-create" = run.owner;
  void owner;
  // @ts-expect-error Job-create cannot begin another request owner.
  ports.signedRequests.begin("job-read");
  void checkJobCreateSignedRequest;
  void ports.controller.beginSigning;
  void ports.controller.recordSettled;
  const readRun: JobCreateReadRun = ports.readRequests.begin();
  const readOwner: "job-create-read" = readRun.owner;
  void readOwner;
  void ports.readRequests.executeRead;
  void checkJobCreateReadSignedRequest;
  void ports.readRequestPreparer.sign;
  void ports.runJobRead;
  void ports.signedRequests.publishHandoff;
  void ports.signedRequestPreparer.sign;
  void ports.controller.editUserDraft;
  void ports.controller.startNew;
  void ports.controller.stopWaiting;
  void ports.signedRequests.cancelCurrent;
  void ports.readRequests.cancelCurrent;
  void ports.createIdentity;
  // @ts-expect-error Job-create has no generic cancellation operation.
  void ports.signedRequests.cancel;
}

function checkJobDescriptionUpdatePorts(
  ports: JobDescriptionUpdateCoordinatorPorts
): void {
  const run: DescriptionRun = ports.signedRequests.begin();
  const owner: "job-description-update" = run.owner;
  void owner;
  // @ts-expect-error Description update cannot begin another request owner.
  ports.signedRequests.begin("job-create");
  void checkDescriptionSignedRequest;
  void ports.controller.recordRetryMismatch;
  void ports.controller.recordResult;
  void ports.controller.stopTracking;
  void ports.controller.cancelPreparation;
  void ports.controller.resumeTracking;
  void ports.controller.discardRecovery;
  void ports.signedRequests.cancelCurrent;
  void ports.signedRequests.publishSettlement;
  void ports.signedRequestPreparer.sign;
  void ports.applySuccessfulSnapshot;
  // @ts-expect-error Description updates do not cancel requests.
  void ports.signedRequests.cancel;
  // @ts-expect-error Description updates do not expose a generic signer.
  void ports.signedRequestPreparer.put;
}

function checkJobCancellationPorts(ports: JobCancellationCoordinatorPorts): void {
  const run: CancellationRun = ports.signedRequests.begin();
  const owner: "job-cancellation" = run.owner;
  void owner;
  // @ts-expect-error Cancellation cannot begin another request owner.
  ports.signedRequests.begin("job-create");
  void checkCancellationSignedRequest;
  void ports.controller.begin;
  void ports.controller.prepareRetry;
  void ports.controller.dismissConfirmation;
  void ports.controller.cancelPreparation;
  void ports.controller.recordPortFailure;
  void ports.controller.stopWaiting;
  void ports.controller.stopTracking;
  void ports.controller.acceptObservedCancellation;
  void ports.controller.resumeTracking;
  void ports.controller.discardRecovery;
  void ports.controller.reconcileStopped;
  void ports.signedRequests.cancelCurrent;
  void ports.signedRequests.publishHandoff;
  void ports.signedRequestPreparer.sign;
  void ports.readJobList;

  // @ts-expect-error Context reset remains outside the coordinator.
  void ports.controller.resetForContext;
  // @ts-expect-error Job-list settlement consequences remain outside.
  void ports.controller.reconcileListObservation;
  // @ts-expect-error Cancellation exposes only owner-bound cancellation.
  void ports.signedRequests.cancel;
  // @ts-expect-error Cancellation does not expose a generic signer.
  void ports.signedRequestPreparer.json;
}

function checkJobDeletionPorts(ports: JobDeletionCoordinatorPorts): void {
  const run: DeletionRun = ports.signedRequests.begin();
  const owner: "job-deletion" = run.owner;
  void owner;
  void checkDeletionSignedRequest;
  void ports.controller.admit;
  void ports.controller.recordResult;
  void ports.controller.stopWaiting;
  void ports.controller.discardRecovery;
  void ports.signedRequests.cancelCurrent;
  void ports.signedRequests.publishHandoff;
  void ports.signedRequestPreparer.sign;
  void ports.applyCommittedDeletion;

  // @ts-expect-error Job deletion cannot begin another request owner.
  ports.signedRequests.begin("job-cancellation");
  // @ts-expect-error Context reset remains outside the coordinator.
  void ports.controller.resetForContext;
  // @ts-expect-error Controller subscriptions remain hook authority.
  void ports.controller.subscribe;
  // @ts-expect-error Deletion exposes only owner-bound cancellation.
  void ports.signedRequests.cancel;
  // @ts-expect-error Deletion signing is bodyless DELETE only.
  void ports.signedRequestPreparer.json;
}

function checkJobStateUpdatePorts(
  ports: JobStateUpdateCoordinatorPorts
): void {
  const run: StateUpdateRun = ports.signedRequests.begin();
  const owner: "job-state-update" = run.owner;
  void owner;
  void checkStateUpdateSignedRequest;
  void ports.controller.begin;
  void ports.controller.handOff;
  void ports.controller.failPreparation;
  void ports.controller.settle;
  void ports.signedRequests.cancelCurrent;
  void ports.signedRequests.publishHandoff;
  void ports.signedRequests.publishSettlement;
  void ports.signedRequestPreparer.sign;
  void ports.applyCommittedSnapshot;

  // @ts-expect-error State update cannot begin another request owner.
  ports.signedRequests.begin("job-deletion");
  // @ts-expect-error Context reset remains outside the coordinator.
  void ports.controller.resetForContext;
  // @ts-expect-error Controller subscriptions remain hook authority.
  void ports.controller.subscribe;
  // @ts-expect-error State update exposes only owner-bound cancellation.
  void ports.signedRequests.cancel;
  // @ts-expect-error State update signing is JSON PUT only.
  void ports.signedRequestPreparer.get;
}

function checkJobProviderSelectionPorts(
  ports: JobProviderSelectionCoordinatorPorts
): void {
  const readRun: ProviderReadRun = ports.signedRequests.beginRead();
  const updateRun: ProviderUpdateRun = ports.signedRequests.beginUpdate();
  const readOwner: "job-provider-selection-read" = readRun.owner;
  const updateOwner: "job-provider-selection-update" = updateRun.owner;
  void readOwner;
  void updateOwner;
  // @ts-expect-error Provider read cannot begin an arbitrary owner.
  ports.signedRequests.beginRead("job-create");
  void checkProviderSignedRequests;
  void ports.controller.beginRead;
  void ports.controller.beginEdit;
  void ports.controller.replaceDraft;
  void ports.controller.previewDraft;
  void ports.controller.cancelEdit;
  void ports.controller.confirmPreview;
  void ports.signedRequests.executeRead;
  void ports.signedRequests.publishUpdateSettlement;
  void ports.signedRequestPreparer.signRead;
  void ports.signedRequestPreparer.signUpdate;

  // @ts-expect-error Provider selection does not cancel requests directly.
  void ports.signedRequests.cancel;
  // @ts-expect-error Provider selection does not expose a generic signer.
  void ports.signedRequestPreparer.put;
}

function checkAuthenticationVerificationPorts(
  ports: AuthenticationVerificationCoordinatorPorts
): void {
  const run: AuthenticationVerificationRun = ports.signedRequests.begin();
  const owner: "authentication-verification" = run.owner;
  void owner;
  void checkAuthenticationVerificationSignedRequest;
  // @ts-expect-error Authentication verification cannot begin another owner.
  ports.signedRequests.begin("job-read");
  // @ts-expect-error Cancellation is already owner-bound.
  ports.signedRequests.cancel("job-read");
  // @ts-expect-error Authentication verification has no generic signer.
  void ports.signedRequestPreparer.json;
  // @ts-expect-error Controller reset remains context-transition authority.
  void ports.controller.reset;
  // @ts-expect-error Controller subscriptions remain hook authority.
  void ports.controller.subscribe;
  // @ts-expect-error Credential import remains outside this coordinator.
  void ports.credentialSession.beginImport;
}

function checkAuthenticationVerificationSignedRequest(
  request: AuthenticationVerificationSignedRequest
): void {
  const method: "GET" = request.method;
  const body: undefined = request.body;
  void method;
  void body;
}

function checkJobListPorts(ports: JobListReadCoordinatorPorts): void {
  const run: JobListRun = ports.requests.begin();
  const owner: "job-list" = run.owner;
  void owner;
  void checkJobListSignedRequest;
  void ports.requests.executeRead;
  void ports.controller.beginListRead;
  void ports.controller.ownsListRead;
  void ports.controller.completeListRead;
  void ports.signedRequestPreparer.sign;

  // @ts-expect-error Job-list requests cannot select another owner.
  ports.requests.begin("job-read");
  // @ts-expect-error Job-list Ports do not expose request cancellation.
  ports.requests.cancel;
  // @ts-expect-error Job-list Ports do not expose manual release.
  ports.requests.release;
  // @ts-expect-error List settlement remains controller-owned.
  ports.controller.read;
  // @ts-expect-error Context reset remains outside the coordinator.
  ports.controller.reset;
  // @ts-expect-error Signing is bodyless GET only.
  ports.signedRequestPreparer.json;
}

function checkJobListSignedRequest(request: JobListSignedRequest): void {
  const method: "GET" = request.method;
  const body: undefined = request.body;
  void method;
  void body;
}

function checkProjectReadPorts(ports: ProjectReadCoordinatorPorts): void {
  const run: ProjectListRun = ports.requests.begin();
  const owner: "project-list" = run.owner;
  void owner;
  void ports.requests.executeRead;
  void ports.controller.beginRead;
  void ports.controller.ownsRead;
  void ports.controller.completeRead;
  void ports.signedRequestPreparer.sign;
  void checkProjectListSignedRequest;

  // @ts-expect-error Project-list requests cannot select another owner.
  ports.requests.begin("analysis-kind-list");
  // @ts-expect-error Project-list Ports do not expose request cancellation.
  ports.requests.cancel;
  // @ts-expect-error Project selection remains composition-owned.
  ports.controller.selectRef;
  // @ts-expect-error Context reset remains outside the coordinator.
  ports.controller.reset;
  // @ts-expect-error Signing is bodyless GET only.
  ports.signedRequestPreparer.json;
}

function checkProjectListSignedRequest(
  request: ProjectListSignedRequest
): void {
  const method: "GET" = request.method;
  const body: undefined = request.body;
  void method;
  void body;
}

function checkDirectoryDiscoveryPorts(
  ports: DirectoryDiscoveryReadCoordinatorPorts
): void {
  const analysisKindRun: AnalysisKindListRun =
    ports.analysisKindRequests.begin();
  const analysisProviderRun: AnalysisProviderListRun =
    ports.analysisProviderRequests.begin();
  const analysisKindOwner: "analysis-kind-list" = analysisKindRun.owner;
  const analysisProviderOwner: "analysis-provider-list" =
    analysisProviderRun.owner;
  void analysisKindOwner;
  void analysisProviderOwner;
  void ports.analysisKindRequests.executeRead;
  void ports.analysisProviderRequests.executeRead;
  void ports.analysisKindController.beginRead;
  void ports.analysisKindController.ownsRead;
  void ports.analysisKindController.completeRead;
  void ports.analysisKindController.selectionTarget;
  void ports.analysisProviderController.beginRead;
  void ports.analysisProviderController.ownsRead;
  void ports.analysisProviderController.completeRead;
  void ports.signedRequestPreparer.sign;
  void checkDirectoryDiscoverySignedRequest;

  // @ts-expect-error AnalysisKind requests cannot select another owner.
  ports.analysisKindRequests.begin("analysis-provider-list");
  // @ts-expect-error AnalysisProvider requests cannot select another owner.
  ports.analysisProviderRequests.begin("analysis-kind-list");
  // @ts-expect-error Request cancellation remains context-transition authority.
  ports.analysisKindRequests.cancel;
  // @ts-expect-error Manual request release remains runtime authority.
  ports.analysisProviderRequests.release;
  // @ts-expect-error Evidence publication remains runtime authority.
  ports.analysisKindRequests.publishSettlement;
  // @ts-expect-error Request history remains runtime authority.
  ports.analysisProviderRequests.readHistory;
  // @ts-expect-error AnalysisKind admission remains composition authority.
  ports.analysisKindController.admitSelection;
  // @ts-expect-error Published AnalysisKind state uses the narrow state reader.
  ports.analysisKindController.read;
  // @ts-expect-error Controller reset remains context-transition authority.
  ports.analysisKindController.reset;
  // @ts-expect-error Controller subscription remains hook authority.
  ports.analysisKindController.subscribe;
  // @ts-expect-error Published AnalysisProvider state uses the narrow state reader.
  ports.analysisProviderController.read;
  // @ts-expect-error Controller reset remains context-transition authority.
  ports.analysisProviderController.reset;
  // @ts-expect-error Controller subscription remains hook authority.
  ports.analysisProviderController.subscribe;
  // @ts-expect-error Provider projection remains composition authority.
  ports.analysisProviderController.itemsForScope;
  // @ts-expect-error Full Job-create authority is not exposed.
  ports.jobCreateController;
  // @ts-expect-error Tab-local mutation recovery is not exposed.
  ports.armTabLocalRecovery;
  // @ts-expect-error Signing is bodyless GET only.
  ports.signedRequestPreparer.json;
  // @ts-expect-error Signing cannot select bodyless PUT.
  ports.signedRequestPreparer.put;
}

function checkDirectoryDiscoverySignedRequest(
  request: DirectoryDiscoverySignedRequest
): void {
  const method: "GET" = request.method;
  const body: undefined = request.body;
  void method;
  void body;
}

void checkJobCreatePorts;
void checkJobDescriptionUpdatePorts;
void checkJobCancellationPorts;
void checkJobDeletionPorts;
void checkJobStateUpdatePorts;
void checkJobProviderSelectionPorts;
void checkAuthenticationVerificationPorts;
void checkJobListPorts;
void checkProjectReadPorts;
void checkDirectoryDiscoveryPorts;

describe("coordinator Ports contracts", () => {
  it("keeps the compile-time capability checks in the unit lane", () => {
    expect(true).toBe(true);
  });
});
