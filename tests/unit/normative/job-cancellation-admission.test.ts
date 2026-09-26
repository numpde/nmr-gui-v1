import { analysisKindRef, principalRef, projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { requireSha256Fingerprint } from "../../../src/api/sha256-fingerprint";
import {
  admitPreparedJobCancellation,
  admitJobCancellationTarget,
  beginAdmittedJobCancellation,
  currentJobCancellationRetryBlock,
  currentJobCancellationObservation,
  jobCancellationTarget,
  prepareCurrentJobCancellationRetry,
  prepareCurrentJobCancellation,
  type JobCancellationAuthority
} from "../../../src/features/workspace/job-cancellation-admission";
import type { JobCancellationState } from "../../../src/features/workspace/job-cancellation-workflow";
import type { JobListState } from "../../../src/features/workspace/job-list-state";
import {
  JOB_LIST_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-list";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import {
  selectJobSnapshot,
  type SelectedJobState
} from "../../../src/features/workspace/selected-job-state";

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
      }, "current");
}

const CURRENT_SELECTED_JOB = selectedJob();

function list(state: "open" | "closed" | "cancelled" = "open"): JobListState {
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

function authority(
  overrides: Partial<JobCancellationAuthority> = {}
): JobCancellationAuthority {
  return {
    apiOrigin: SCOPE.apiOrigin,
    actorRef: SCOPE.principalRef,
    scope: SCOPE,
    selectedJob: CURRENT_SELECTED_JOB,
    cancellation: { status: "idle" },
    credentialReady: true,
    credentialImportRunning: false,
    ...overrides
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
      intent: { scope: SCOPE, expectedJob: selectedJob()!.snapshot, jobRef: JOB_REF }
    });
    expect(jobCancellationTarget(authority({ selectedJob: selectedJob("closed") })))
      .toBeDefined();
  });

  it.each<Partial<JobCancellationAuthority>>([
    { scope: undefined },
    { credentialReady: false },
    { credentialImportRunning: true },
    { selectedJob: selectedJob("cancelled") },
    { selectedJob: Object.freeze({
        ...selectedJob()!,
        observation: "conflicted" as const
      }) },
    { selectedJob: undefined },
    { cancellation: { status: "unconfirmed", actorRef: SCOPE.principalRef, expectedJob: selectedJob()!.snapshot, apiOrigin: SCOPE.apiOrigin, credentialRevision: SCOPE.credentialRevision, projectRef: SCOPE.projectRef, jobRef: JOB_REF, message: "Unknown" } satisfies JobCancellationState }
  ])("does not issue without complete live authority", (overrides) => {
    expect(jobCancellationTarget(authority(overrides))).toBeUndefined();
  });

  it("rejects a target after scope, selection, or lifecycle changes", () => {
    const target = jobCancellationTarget(authority())!;
    expect(admitJobCancellationTarget(authority({
      scope: { ...SCOPE, credentialRevision: 2 }
    }), target)).toBeUndefined();
    expect(admitJobCancellationTarget(authority({
      selectedJob: selectedJob("open", OTHER_JOB_REF)
    }), target)).toBeUndefined();
    expect(admitJobCancellationTarget(authority({
      selectedJob: selectedJob("cancelled")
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
      selectedJob: selectedJob("open", OTHER_JOB_REF)
    }))).toBeUndefined();
    expect(prepareCurrentJobCancellation(authority({
      cancellation: confirming,
      scope: { ...SCOPE, credentialRevision: 2 },
      selectedJob: selectedJob(
        "open",
        JOB_REF,
        { ...SCOPE, credentialRevision: 2 }
      )
    }))).toBeUndefined();
  });

  it("re-admits captured preparation independently of later navigation", () => {
    const initialAuthority = authority();
    const confirming = beginAdmittedJobCancellation(
      initialAuthority,
      jobCancellationTarget(initialAuthority)!
    )!;
    const preparing = prepareCurrentJobCancellation(authority({
      cancellation: confirming
    }))!;

    expect(admitPreparedJobCancellation(authority({
      cancellation: preparing
    }), preparing)).toBe(preparing);
    expect(admitPreparedJobCancellation(authority({
      cancellation: preparing,
      selectedJob: Object.freeze({
        ...selectedJob()!,
        observation: "retained" as const
      })
    }), preparing)).toBe(preparing);
    expect(admitPreparedJobCancellation(authority({
      cancellation: preparing,
      selectedJob: selectedJob("cancelled")
    }), preparing)).toBe(preparing);
    for (const overrides of [
      { scope: { ...SCOPE, credentialRevision: 2 } },
      { credentialReady: false },
      { credentialImportRunning: true }
    ] satisfies ReadonlyArray<Partial<JobCancellationAuthority>>) {
      expect(admitPreparedJobCancellation(authority({
        cancellation: preparing,
        ...overrides
      }), preparing)).toBeUndefined();
    }
    expect(admitPreparedJobCancellation(authority(), preparing))
      .toBeUndefined();

    const retry = Object.freeze({
      actorRef: SCOPE.principalRef,
      expectedJob: selectedJob()!.snapshot,
      apiOrigin: SCOPE.apiOrigin,
      credentialRevision: SCOPE.credentialRevision,
      jobRef: JOB_REF,
      projectRef: SCOPE.projectRef,
      status: "preparing" as const,
      resume: "unconfirmed" as const
    });
    expect(admitPreparedJobCancellation(authority({
      cancellation: retry,
      selectedJob: undefined
    }), retry)).toBe(retry);
  });

  it("prepares an unconfirmed retry only under its original authority", () => {
    const cancellation = {
      status: "unconfirmed" as const,
      actorRef: SCOPE.principalRef,
      expectedJob: selectedJob()!.snapshot,
      apiOrigin: SCOPE.apiOrigin,
      credentialRevision: SCOPE.credentialRevision,
      projectRef: SCOPE.projectRef,
      jobRef: JOB_REF,
      message: "Unknown"
    };
    const current = authority({ cancellation });

    expect(currentJobCancellationRetryBlock(current)).toBeNull();
    expect(prepareCurrentJobCancellationRetry(current)).toMatchObject({
      status: "preparing",
      resume: "unconfirmed",
      jobRef: JOB_REF
    });
    expect(currentJobCancellationRetryBlock(authority({
      cancellation,
      actorRef: principalRef("principal:other")
    }))).toBe("actor");
    expect(currentJobCancellationRetryBlock(authority({
      cancellation,
      apiOrigin: "https://other.example.test"
    }))).toBe("api-origin");
    expect(currentJobCancellationRetryBlock(authority({
      cancellation,
      scope: { ...SCOPE, projectRef: projectRef("project:other"
      ) }
    }))).toBe("project");
    expect(currentJobCancellationRetryBlock(authority({
      cancellation,
      credentialImportRunning: true
    }))).toBe("credential-import");
    expect(prepareCurrentJobCancellationRetry(authority({
      cancellation,
      credentialReady: false
    }))).toBeUndefined();
  });

  it("observes cancellation lifecycle only from the current Job-list epoch", () => {
    const cancellation = {
      status: "unconfirmed",
      actorRef: SCOPE.principalRef,
      expectedJob: selectedJob()!.snapshot,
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
