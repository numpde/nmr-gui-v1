import { describe, expect, it } from "vitest";

import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  admitJobCancellationTarget as facadeAdmitTarget,
  admitPreparedJobCancellation as facadeAdmitPrepared,
  beginAdmittedJobCancellation as facadeBegin,
  currentJobCancellationObservation as facadeObservation,
  currentJobCancellationRetryBlock as facadeRetryBlock,
  jobCancellationTarget as facadeTarget,
  prepareCurrentJobCancellation as facadePrepare,
  prepareCurrentJobCancellationRetry as facadePrepareRetry
} from "../../../src/features/workspace/job-cancellation-admission";
import {
  admitJobCancellationTarget,
  admitPreparedJobCancellation,
  beginAdmittedJobCancellation,
  createJobCancellationController,
  currentJobCancellationObservation,
  currentJobCancellationRetryBlock,
  jobCancellationTarget,
  prepareCurrentJobCancellation,
  prepareCurrentJobCancellationRetry,
  type JobCancellationContext
} from "../../../src/features/workspace/job-cancellation-controller";
import type { JobCancellationState } from "../../../src/features/workspace/job-cancellation-workflow";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import {
  selectJobSnapshot,
  type SelectedJobState
} from "../../../src/features/workspace/selected-job-state";
import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";

const JOB_REF = requireJobRef("test Job", "job:one");
const OTHER_JOB_REF = requireJobRef("test Job", "job:other");
const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha")
} satisfies ProjectRequestScope;
const FINGERPRINT = requireSha256Fingerprint(
  "test fingerprint",
  `sha256:${"a".repeat(64)}`
);

function selectedJob(
  state: "open" | "closed" | "cancelled" = "open",
  jobRef = JOB_REF,
  scope = SCOPE
): SelectedJobState {
  return selectJobSnapshot(scope, {
    submitterRef: requirePrincipalRef("test principal", SCOPE.principalRef),
    analysisKindRef: analysisKindRef("nmr"),
    createdAt: "2026-07-16T00:00:00Z",
    description: requireJobDescription(
      "test Job description",
      "Proton reference calculation"
    ),
    jobRef,
    operationRef: requireOperationRef("test operation", "operation:one"),
    projectRef: scope.projectRef,
    requestFingerprint: FINGERPRINT,
    specificationFingerprint: FINGERPRINT,
    state
  });
}

function context(
  overrides: Partial<JobCancellationContext> = {}
): JobCancellationContext {
  return {
    apiOrigin: SCOPE.apiOrigin,
    actorRef: SCOPE.principalRef,
    scope: SCOPE,
    selectedJob: selectedJob(),
    credentialReady: true,
    credentialImportRunning: false,
    ...overrides
  };
}

function unconfirmed(): JobCancellationState {
  return {
    status: "unconfirmed",
    actorRef: SCOPE.principalRef,
    expectedJob: selectedJob()!.snapshot,
    apiOrigin: SCOPE.apiOrigin,
    credentialRevision: SCOPE.credentialRevision,
    projectRef: SCOPE.projectRef,
    jobRef: JOB_REF,
    message: "Unknown"
  };
}

function list(state: "open" | "closed" | "cancelled"): JobListState {
  const selected = selectedJob(state);
  if (selected === undefined) throw new Error("Expected Job fixture.");
  return {
    status: "success",
    ...SCOPE,
    httpStatus: 200,
    cursorHistory: [],
    response: {
      schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
      projectRef: SCOPE.projectRef,
      nextCursor: null,
      jobs: [selected.snapshot]
    }
  };
}

describe("controller-owned Job-cancellation admission", () => {
  it("binds target, confirmation, and preparation to its current state", () => {
    const controller = createJobCancellationController();
    const currentContext = context();
    const target = controller.target(currentContext);
    if (target === undefined) throw new Error("Expected cancellation target.");

    expect(controller.authority(currentContext).cancellation).toBe(
      controller.read()
    );
    expect(controller.begin(currentContext, target)).toMatchObject({
      status: "confirming",
      intent: { scope: SCOPE, expectedJob: selectedJob()!.snapshot, jobRef: JOB_REF }
    });
    expect(controller.read().status).toBe("confirming");

    const preparing = controller.prepare(currentContext);
    expect(preparing).toMatchObject({ status: "preparing", jobRef: JOB_REF });
    expect(controller.read()).toBe(preparing);
  });

  it("rejects stale target evidence without changing current recovery", () => {
    const target = createJobCancellationController().target(context());
    if (target === undefined) throw new Error("Expected cancellation target.");
    const recovery = unconfirmed();
    const controller = createJobCancellationController(recovery);
    expect(controller.begin(context(), target)).toBeUndefined();
    expect(controller.read()).toBe(recovery);

    const idle = createJobCancellationController();
    expect(idle.begin(context({
      scope: { ...SCOPE, credentialRevision: 2 },
      selectedJob: selectedJob(
        "open",
        JOB_REF,
        { ...SCOPE, credentialRevision: 2 }
      )
    }), target)).toBeUndefined();
    expect(idle.read()).toEqual({ status: "idle" });
  });

  it("prepares and re-admits retry from the controller-owned recovery", () => {
    const controller = createJobCancellationController(unconfirmed());
    const currentContext = context();

    expect(controller.retryBlock(currentContext)).toBeNull();
    const preparing = controller.prepareRetry(currentContext);
    if (preparing === undefined) throw new Error("Expected retry preparation.");
    expect(controller.read()).toBe(preparing);
    expect(controller.admitPrepared(currentContext, preparing)).toBe(preparing);

    controller.cancelPreparation(preparing);
    expect(controller.admitPrepared(currentContext, preparing)).toBeUndefined();
  });

  it("observes lifecycle only for its current attempt and Job-list epoch", () => {
    const controller = createJobCancellationController(unconfirmed());
    const observation = controller.currentObservation(
      context(),
      list("cancelled")
    );

    expect(observation).toEqual({
      apiOrigin: SCOPE.apiOrigin,
      projectRef: SCOPE.projectRef,
      jobRef: JOB_REF,
      state: "cancelled"
    });
    expect(Object.isFrozen(observation)).toBe(true);
    expect(controller.currentObservation(context({
      scope: { ...SCOPE, credentialRevision: 2 }
    }), list("cancelled"))).toBeUndefined();
  });

  it("keeps legacy admission imports as exact compatibility facades", () => {
    expect(facadeTarget).toBe(jobCancellationTarget);
    expect(facadeAdmitTarget).toBe(admitJobCancellationTarget);
    expect(facadeBegin).toBe(beginAdmittedJobCancellation);
    expect(facadePrepare).toBe(prepareCurrentJobCancellation);
    expect(facadePrepareRetry).toBe(prepareCurrentJobCancellationRetry);
    expect(facadeRetryBlock).toBe(currentJobCancellationRetryBlock);
    expect(facadeAdmitPrepared).toBe(admitPreparedJobCancellation);
    expect(facadeObservation).toBe(currentJobCancellationObservation);
  });

  it("does not admit a target for another selected Job", () => {
    const controller = createJobCancellationController();
    const target = controller.target(context());
    if (target === undefined) throw new Error("Expected cancellation target.");

    expect(controller.begin(context({
      selectedJob: selectedJob("open", OTHER_JOB_REF)
    }), target)).toBeUndefined();
    expect(controller.read()).toEqual({ status: "idle" });
  });
});
