import { describe, expect, it } from "vitest";

import type { JobCancellationCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-cancellation-coordinator";
import type { JobCreateCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-create-coordinator";
import type { JobDescriptionUpdateCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-description-update-coordinator";
import type { JobProviderSelectionCoordinatorPorts } from "../../../src/features/workspace/coordinators/job-provider-selection-coordinator";

function checkJobCreatePorts(ports: JobCreateCoordinatorPorts): void {
  void ports.controller.beginSigning;
  void ports.controller.recordSettled;
  void ports.signedRequests.cancel;
  void ports.signedRequests.publishHandoff;
  void ports.signedRequestPreparer.json;

  // @ts-expect-error Editing remains outside the coordinator.
  void ports.controller.editUserDraft;
  // @ts-expect-error Multi-owner cancellation remains outside.
  void ports.signedRequests.cancelMany;
  // @ts-expect-error Job-create does not sign GET.
  void ports.signedRequestPreparer.get;
}

function checkJobDescriptionUpdatePorts(
  ports: JobDescriptionUpdateCoordinatorPorts
): void {
  void ports.controller.recordRetryMismatch;
  void ports.controller.recordResult;
  void ports.signedRequests.publishSettlement;
  void ports.signedRequestPreparer.json;

  // @ts-expect-error Cancellation and recovery controls remain outside.
  void ports.controller.stopTracking;
  // @ts-expect-error Description updates do not cancel requests.
  void ports.signedRequests.cancel;
  // @ts-expect-error Description updates do not sign bodyless requests.
  void ports.signedRequestPreparer.put;
}

function checkJobCancellationPorts(ports: JobCancellationCoordinatorPorts): void {
  void ports.controller.prepareRetry;
  void ports.controller.recordPortFailure;
  void ports.signedRequests.publishHandoff;
  void ports.signedRequestPreparer.put;

  // @ts-expect-error UI confirmation and recovery controls remain outside.
  void ports.controller.dismissConfirmation;
  // @ts-expect-error Cancellation commands use the shared runtime at the composition root.
  void ports.signedRequests.cancel;
  // @ts-expect-error Cancellation signs only bodyless PUT.
  void ports.signedRequestPreparer.json;
}

function checkJobProviderSelectionPorts(
  ports: JobProviderSelectionCoordinatorPorts
): void {
  void ports.controller.beginRead;
  void ports.controller.confirmPreview;
  void ports.signedRequests.executeRead;
  void ports.signedRequests.publishSettlement;
  void ports.signedRequestPreparer.get;
  void ports.signedRequestPreparer.json;

  // @ts-expect-error Edit policy remains outside the coordinator.
  void ports.controller.beginEdit;
  // @ts-expect-error Provider selection does not cancel requests directly.
  void ports.signedRequests.cancel;
  // @ts-expect-error Provider selection does not sign bodyless PUT.
  void ports.signedRequestPreparer.put;
}

void checkJobCreatePorts;
void checkJobDescriptionUpdatePorts;
void checkJobCancellationPorts;
void checkJobProviderSelectionPorts;

describe("coordinator Ports contracts", () => {
  it("keeps the compile-time capability checks in the unit lane", () => {
    expect(true).toBe(true);
  });
});
