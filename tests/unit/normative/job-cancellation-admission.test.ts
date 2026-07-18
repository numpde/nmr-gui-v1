import { describe, expect, it } from "vitest";

import { JOB_LIST_RESPONSE_SCHEMA_ID } from "../../../src/api/contract";
import { requireAnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireProjectRef } from "../../../src/api/project-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  admitJobCancellationTarget,
  beginAdmittedJobCancellation,
  currentJobCancellationObservation,
  jobCancellationTarget,
  prepareCurrentJobCancellation,
  type JobCancellationAuthority
} from "../../../src/features/workspace/job-cancellation-admission";
import type { JobCancellationState } from "../../../src/features/workspace/job-cancellation-workflow";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";

const JOB_REF = requireJobRef("test Job", "job:one");
const OTHER_JOB_REF = requireJobRef("test Job", "job:other");
const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: "principal:owner",
  projectRef: requireProjectRef("test Project", "project:alpha")
} satisfies ProjectRequestScope;
const FINGERPRINT = requireSha256Fingerprint(
  "test fingerprint",
  `sha256:${"a".repeat(64)}`
);

function list(state: "submitted" | "cancelled" = "submitted"): JobListState {
  return {
    status: "success",
    ...SCOPE,
    httpStatus: 200,
    cursorHistory: [],
    response: {
      schemaId: JOB_LIST_RESPONSE_SCHEMA_ID,
      projectRef: SCOPE.projectRef,
      nextCursor: null,
      jobs: [{
        actorRef: requirePrincipalRef("test principal", SCOPE.principalRef),
        analysisKindRef: requireAnalysisKindRef("test AnalysisKind", "nmr"),
        createdAt: "2026-07-16T00:00:00Z",
        description: requireJobDescription(
          "test Job description",
          "Proton reference calculation"
        ),
        jobRef: JOB_REF,
        operationRef: requireOperationRef("test operation", "operation:one"),
        projectRef: SCOPE.projectRef,
        requestFingerprint: FINGERPRINT,
        specificationFingerprint: FINGERPRINT,
        state
      }]
    }
  };
}

function authority(
  overrides: Partial<JobCancellationAuthority> = {}
): JobCancellationAuthority {
  return {
    scope: SCOPE,
    jobList: list(),
    selectedJobRef: JOB_REF,
    cancellation: { status: "idle" },
    credentialReady: true,
    credentialImportOpen: false,
    ...overrides
  };
}

function runningList(): JobListState {
  const current = list();
  if (current.status !== "success") throw new Error("Expected success fixture.");
  return {
    status: "running",
    ...SCOPE,
    response: current.response,
    cursorHistory: []
  };
}

describe("Job-cancellation admission", () => {
  it("derives a canonical attempt from live scoped evidence", () => {
    const context = authority();
    const target = jobCancellationTarget(context)!;
    expect(Object.isFrozen(target)).toBe(true);
    expect(admitJobCancellationTarget(context, target)).toEqual(target);
    expect(beginAdmittedJobCancellation(context, target)).toMatchObject({
      status: "confirming",
      intent: { scope: SCOPE, jobRef: JOB_REF }
    });
  });

  it.each<Partial<JobCancellationAuthority>>([
    { scope: undefined },
    { credentialReady: false },
    { credentialImportOpen: true },
    { selectedJobRef: OTHER_JOB_REF },
    { jobList: list("cancelled") },
    { jobList: runningList() },
    { cancellation: { status: "unconfirmed", actorRef: SCOPE.principalRef, apiOrigin: SCOPE.apiOrigin, credentialRevision: SCOPE.credentialRevision, projectRef: SCOPE.projectRef, jobRef: JOB_REF, message: "Unknown" } satisfies JobCancellationState }
  ])("does not issue without complete live authority", (overrides) => {
    expect(jobCancellationTarget(authority(overrides))).toBeUndefined();
  });

  it("rejects a target after scope, selection, or lifecycle changes", () => {
    const target = jobCancellationTarget(authority())!;
    expect(admitJobCancellationTarget(authority({
      scope: { ...SCOPE, credentialRevision: 2 }
    }), target)).toBeUndefined();
    expect(admitJobCancellationTarget(authority({
      selectedJobRef: OTHER_JOB_REF
    }), target)).toBeUndefined();
    expect(admitJobCancellationTarget(authority({
      jobList: list("cancelled")
    }), target)).toBeUndefined();
  });

  it("prepares only the live matching submitted confirmation", () => {
    const target = jobCancellationTarget(authority())!;
    const confirming = beginAdmittedJobCancellation(authority(), target)!;
    expect(prepareCurrentJobCancellation(authority({
      cancellation: confirming
    }))).toMatchObject({ status: "preparing", jobRef: JOB_REF });
    expect(prepareCurrentJobCancellation(authority({
      cancellation: confirming,
      selectedJobRef: OTHER_JOB_REF
    }))).toBeUndefined();
    const nextEpochList = list();
    if (nextEpochList.status !== "success") {
      throw new Error("Expected success fixture.");
    }
    expect(prepareCurrentJobCancellation(authority({
      cancellation: confirming,
      scope: { ...SCOPE, credentialRevision: 2 },
      jobList: { ...nextEpochList, credentialRevision: 2 }
    }))).toBeUndefined();
  });

  it("observes cancellation lifecycle only from the current Job-list epoch", () => {
    const cancellation = {
      status: "unconfirmed",
      actorRef: SCOPE.principalRef,
      apiOrigin: SCOPE.apiOrigin,
      credentialRevision: SCOPE.credentialRevision,
      jobRef: JOB_REF,
      projectRef: SCOPE.projectRef,
      message: "Unknown"
    } satisfies JobCancellationState;

    const observation = currentJobCancellationObservation(
      list("cancelled"),
      SCOPE,
      cancellation
    );
    expect(observation).toEqual({
      apiOrigin: SCOPE.apiOrigin,
      projectRef: SCOPE.projectRef,
      jobRef: JOB_REF,
      state: "cancelled"
    });
    expect(Object.isFrozen(observation)).toBe(true);
    expect(currentJobCancellationObservation(
      list("cancelled"),
      { ...SCOPE, credentialRevision: 2 },
      cancellation
    )).toBeUndefined();
  });
});
