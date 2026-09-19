import { describe, expect, it } from "vitest";

import type { JobListItem } from "../../../src/api/job-list";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import { requireOperationRef } from "../../../src/api/operation-ref";
import {
  selectedJobDetailsPanelModel,
  type SelectedJobDetailsPanelModelInput
} from "../../../src/features/workspace/selected-job-details-panel-model";
import { jobSelectionTarget } from "../../../src/features/workspace/job-request-scope";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import {
  analysisKindRef,
  principalRef,
  projectRef
} from "../helpers/public-api-refs";
import { testJobSpecification } from "../helpers/job-specification";

const PROJECT = projectRef("project:one");
const ACTOR = principalRef("principal:owner");
const SUBMITTER = principalRef("principal:submitter");
const JOB = requireJobRef("test Job", "job:one");
const OTHER_JOB = requireJobRef("other Job", "job:other");
const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: ACTOR,
  projectRef: PROJECT
} as const;

function snapshot(overrides: Partial<JobListItem> = {}): JobListItem {
  return {
    submitterRef: SUBMITTER,
    analysisKindRef: analysisKindRef("nmr"),
    createdAt: "2026-08-02T10:00:00Z",
    description: requireJobDescription("test description", "Original"),
    jobRef: JOB,
    operationRef: requireOperationRef("test operation", "operation:one"),
    projectRef: PROJECT,
    requestFingerprint: `sha256:${"a".repeat(64)}`,
    specificationFingerprint: `sha256:${"b".repeat(64)}`,
    state: "open",
    ...overrides
  } as JobListItem;
}

function input(
  changes: Partial<SelectedJobDetailsPanelModelInput> = {}
): SelectedJobDetailsPanelModelInput {
  return {
    selectedJob: selectJobSnapshot(SCOPE, snapshot()),
    detailRead: { status: "idle" },
    descriptionUpdate: { status: "idle" },
    descriptionTarget: {
      apiOrigin: SCOPE.apiOrigin,
      actorRef: ACTOR,
      projectRef: PROJECT,
      jobRef: JOB
    },
    descriptionUpdateBlocked: false,
    ...changes
  };
}

function recovery(
  status: "unconfirmed" | "not-tracked",
  jobRef = JOB
) {
  return {
    status,
    apiOrigin: SCOPE.apiOrigin,
    actorRef: ACTOR,
    projectRef: PROJECT,
    jobRef,
    description: requireJobDescription("recovery description", "Changed"),
    message: `${status} message`
  } as const;
}

describe("selected Job details panel model", () => {
  it("projects no selection and unrelated recovery independently", () => {
    expect(selectedJobDetailsPanelModel(input({ selectedJob: undefined })))
      .toEqual({ unrelatedRecovery: null, selected: null });

    const unconfirmed = recovery("unconfirmed", OTHER_JOB);
    const projected = selectedJobDetailsPanelModel(input({
      descriptionUpdate: unconfirmed
    }));
    expect(projected.unrelatedRecovery).toEqual({
      kind: "unconfirmed",
      message: unconfirmed.message,
      jobRef: OTHER_JOB,
      projectRef: PROJECT,
      actorRef: ACTOR,
      apiOrigin: SCOPE.apiOrigin
    });
    expect(projected.selected?.descriptionUpdate).toEqual({ kind: "none" });
  });

  it("projects unrelated stopped recovery", () => {
    const projected = selectedJobDetailsPanelModel(input({
      descriptionUpdate: recovery("not-tracked", OTHER_JOB)
    }));
    expect(projected.unrelatedRecovery).toMatchObject({
      kind: "not-tracked"
    });
  });

  it("projects selected facts, observation, and specification precedence", () => {
    const selected = selectJobSnapshot(SCOPE, snapshot(), "retained")!;
    const retained = selectedJobDetailsPanelModel(input({ selectedJob: selected }));
    expect(retained.selected).toMatchObject({
      retained: true,
      currentDescription: "Original",
      facts: {
        jobRef: JOB,
        state: "open",
        projectRef: PROJECT,
        submitterRef: SUBMITTER
      },
      specification: { kind: "loading", message: "Loading analysis input." }
    });

    const loaded = selectedJobDetailsPanelModel(input({
      selectedJob: Object.freeze({
        ...selected,
        specification: testJobSpecification("1H NMR")
      })
    }));
    expect(loaded.selected?.specification).toEqual({
      kind: "loaded",
      specification: "1H NMR"
    });

    const conflicted = selectedJobDetailsPanelModel(input({
      selectedJob: Object.freeze({ ...selected, observation: "conflicted" })
    }));
    expect(conflicted.selected?.specification.kind).toBe("conflicted");
  });

  it("keys editing by the complete selected resource identity", () => {
    const original = selectedJobDetailsPanelModel(input()).selected!;
    const same = selectedJobDetailsPanelModel(input()).selected!;
    expect(same.resourceKey).toBe(original.resourceKey);

    const changes = [
      { apiOrigin: "https://other.example.test" },
      { credentialRevision: 2 },
      { principalRef: principalRef("principal:other") },
      { projectRef: projectRef("project:other") }
    ] as const;
    for (const scopeChange of changes) {
      const selectedJob = selectJobSnapshot(
        { ...SCOPE, ...scopeChange },
        snapshot({
          projectRef: "projectRef" in scopeChange
            ? scopeChange.projectRef
            : PROJECT
        })
      );
      expect(selectedJobDetailsPanelModel(input({ selectedJob })).selected
        ?.resourceKey).not.toBe(original.resourceKey);
    }

    const otherJob = selectJobSnapshot(
      SCOPE,
      snapshot({ jobRef: OTHER_JOB })
    );
    expect(selectedJobDetailsPanelModel(input({ selectedJob: otherJob }))
      .selected?.resourceKey).not.toBe(original.resourceKey);
  });

  it("shows only detail errors for the exact selected target", () => {
    const selected = input().selectedJob!;
    const exact = selectedJobDetailsPanelModel(input({
      detailRead: {
        status: "error",
        target: selected.target,
        message: "Detail failed."
      }
    }));
    expect(exact.selected?.specification).toEqual({
      kind: "error",
      message: "Detail failed."
    });

    const stale = selectedJobDetailsPanelModel(input({
      detailRead: {
        status: "error",
        target: jobSelectionTarget(SCOPE, OTHER_JOB),
        message: "Stale failure."
      }
    }));
    expect(stale.selected?.specification.kind).toBe("loading");
  });

  it("projects every selected description-update state", () => {
    const common = {
      apiOrigin: SCOPE.apiOrigin,
      actorRef: ACTOR,
      projectRef: PROJECT,
      jobRef: JOB,
      description: requireJobDescription("updated description", "Changed")
    };
    const cases = [
      [{ status: "preparing", ...common }, { kind: "preparing" }],
      [{ status: "running", ...common }, { kind: "running" }],
      [{ status: "saved", jobRef: JOB, description: common.description },
        { kind: "saved", description: "Changed" }],
      [{ status: "observed", attemptedDescription: "Requested", jobRef: JOB, message: "Observed." },
        { kind: "observed", attemptedDescription: "Requested", message: "Observed." }],
      [{
        status: "invalid",
        failure: {
          kind: "api-rejection",
          httpStatus: 400,
          summary: "Invalid description"
        },
        jobRef: JOB,
        attemptedDescription: "Bad",
        message: "Invalid."
      }, {
        kind: "update-failed",
        attemptedDescription: "Bad",
        message: "Invalid."
      }],
      [{ status: "unconfirmed", message: "Unknown.", ...common }, {
        kind: "unconfirmed",
        description: "Changed",
        message: "Unknown."
      }],
      [{ status: "not-tracked", message: "Paused.", ...common }, {
        kind: "not-tracked",
        description: "Changed",
        message: "Paused."
      }]
    ] as const;

    for (const [descriptionUpdate, expected] of cases) {
      expect(selectedJobDetailsPanelModel(input({
        descriptionUpdate
      })).selected?.descriptionUpdate).toEqual(expected);
    }
  });

  it("keeps full-target recovery correlation distinct from Job-only feedback", () => {
    const wrongActor = recovery("unconfirmed");
    const recoveryProjection = selectedJobDetailsPanelModel(input({
      descriptionUpdate: wrongActor,
      descriptionTarget: {
        apiOrigin: SCOPE.apiOrigin,
        actorRef: principalRef("principal:other"),
        projectRef: PROJECT,
        jobRef: JOB
      }
    }));
    expect(recoveryProjection.unrelatedRecovery?.kind).toBe("unconfirmed");
    expect(recoveryProjection.selected?.descriptionUpdate.kind).toBe("none");

    const feedbackProjection = selectedJobDetailsPanelModel(input({
      descriptionUpdate: {
        status: "observed",
        attemptedDescription: "Requested",
        jobRef: JOB,
        message: "Observed."
      },
      descriptionTarget: null
    }));
    expect(feedbackProjection.selected?.descriptionUpdate.kind).toBe("observed");
  });

  it("hides unrelated non-recovery feedback", () => {
    const projected = selectedJobDetailsPanelModel(input({
      descriptionUpdate: {
        status: "observed",
        attemptedDescription: "Requested",
        jobRef: OTHER_JOB,
        message: "Other Job."
      }
    }));
    expect(projected.unrelatedRecovery).toBeNull();
    expect(projected.selected?.descriptionUpdate).toEqual({ kind: "none" });
  });

  it("returns a deeply detached frozen presentation graph", () => {
    const source = input({ descriptionUpdate: recovery("not-tracked") });
    const projected = selectedJobDetailsPanelModel(source);
    const sourceObjects = new Set<object>();
    collectObjects(source, sourceObjects);
    const forbidden = new Set([
      "target",
      "scope",
      "snapshot",
      "attempt",
      "retryAnchorMessage",
      "credentialRevision",
      "loadingCursor",
      "cursorHistory",
      "signingKey"
    ]);

    walkProjection(projected, (value, key) => {
      expect(Object.isFrozen(value)).toBe(true);
      expect(sourceObjects.has(value)).toBe(false);
      if (key !== undefined) expect(forbidden.has(key)).toBe(false);
    });
  });
});

function collectObjects(value: unknown, found: Set<object>): void {
  if (value === null || typeof value !== "object" || found.has(value)) return;
  found.add(value);
  for (const child of Object.values(value)) collectObjects(child, found);
}

function walkProjection(
  value: unknown,
  visit: (value: object, key?: string) => void,
  key?: string
): void {
  if (value === null || typeof value !== "object") return;
  visit(value, key);
  for (const [childKey, child] of Object.entries(value)) {
    walkProjection(child, visit, childKey);
  }
}
