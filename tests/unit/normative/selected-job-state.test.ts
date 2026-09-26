import { principalRef, projectRef } from "../helpers/public-api-refs";
import { describe, expect, it } from "vitest";

import type { JobListItem } from "../../../src/api/job-list";
import {
  JOB_READ_RESPONSE_SCHEMA_ID
} from "../../../src/api/job-read";
import { requireJobDescription } from "../../../src/api/job-description";
import { requireJobRef } from "../../../src/api/job-ref";
import {
  jobSpecificationFingerprint
} from "../../../src/api/job-specification";
import { requireOperationRef } from "../../../src/api/operation-ref";
import {
  markSelectedJobCancelled,
  reconcileSelectedJob,
  reselectJobSnapshot,
  replaceSelectedJobSnapshot,
  retainSelectedJobObservation,
  selectJobRead,
  selectedJobRequestTarget,
  selectedJobResourceSelection,
  selectedJobResourceContext,
  selectJobSnapshot
} from "../../../src/features/workspace/selected-job-state";
import {
  jobRequestScope,
  jobSelectionTarget
} from "../../../src/features/workspace/job-request-scope";
import { testJobSpecification } from "../helpers/job-specification";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:one")
} as const;

function job(overrides: Partial<JobListItem> = {}): JobListItem {
  return {
    submitterRef: "principal:owner",
    analysisKindRef: "analysis_kind:test",
    createdAt: "2026-07-18T12:00:00Z",
    description: requireJobDescription("test description", "Selected Job"),
    jobRef: requireJobRef("test Job", "job:11111111111111111111111111111111"),
    operationRef: "operation:11111111-1111-4111-8111-111111111111",
    projectRef: scope.projectRef,
    requestFingerprint: `sha256:${"1".repeat(64)}`,
    specificationFingerprint: `sha256:${"2".repeat(64)}`,
    state: "open",
    ...overrides
  } as JobListItem;
}

describe("selected Job state", () => {
  it("owns selection and snapshot atomically", () => {
    const selected = selectJobSnapshot(scope, job());

    expect(selected?.target.selection).toBe(selected?.snapshot?.jobRef);
    expect(selected?.target.scope).toBe(scope);
  });

  it("admits Job-read detail only for the exact selected Job", () => {
    const selected = selectJobSnapshot(scope, job())!;
    const specification = testJobSpecification("same-Project wrong-Job detail");
    const response = {
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job: job({
        jobRef: requireJobRef(
          "test Job",
          "job:22222222222222222222222222222222"
        )
      }),
      specification
    } as const;

    expect(selectJobRead(selected.target, response)).toBeUndefined();
  });

  it("retains validated Job-read detail across matching list refreshes", async () => {
    const specification = testJobSpecification(
      "13 C atoms; 1H NMR peaks at 7.4 and 3.2 ppm"
    );
    const readJob = job({
      specificationFingerprint: await jobSpecificationFingerprint(specification)
    });
    const selected = selectJobRead(jobSelectionTarget(scope, readJob.jobRef), {
      schemaId: JOB_READ_RESPONSE_SCHEMA_ID,
      job: readJob,
      specification
    });
    const refreshed = job({
      specificationFingerprint: readJob.specificationFingerprint,
      description: requireJobDescription("test description", "Updated")
    });

    const reconciled = reconcileSelectedJob(selected, scope, [refreshed]).state;

    expect(reconciled?.snapshot).toBe(refreshed);
    expect(reconciled?.specification).toBe(specification);
  });

  it("retains the entity when a collection observation omits it", () => {
    const selected = selectJobSnapshot(scope, job());

    const retained = reconcileSelectedJob(selected, scope, []).state;
    expect(retained?.snapshot).toBe(selected?.snapshot);
    expect(retained?.observation).toBe("retained");
  });

  it("accepts matching observations and rejects foreign scope updates", () => {
    const selected = selectJobSnapshot(scope, job());
    const observed = job({
      description: requireJobDescription("test description", "Observed description")
    });

    expect(reconcileSelectedJob(selected, scope, [observed]).state?.snapshot).toBe(
      observed
    );
    expect(reconcileSelectedJob(selected, {
      ...scope,
      projectRef: projectRef("project:other")
    }, [observed]).state).toBe(selected);
  });

  it("rejects another Job claiming the selected operation", () => {
    const selected = selectJobSnapshot(scope, job());
    const other = job({
      jobRef: requireJobRef("test Job", "job:22222222222222222222222222222222")
    });

    const reconciled = reconcileSelectedJob(selected, scope, [other]);

    expect(reconciled.conflict).toBe(true);
    expect(reconciled.state?.snapshot).toBe(selected?.snapshot);
    expect(reconciled.state?.observation).toBe("conflicted");
  });

  it("updates only the selected identity", () => {
    const selected = selectJobSnapshot(scope, job());
    const updated = job({
      description: requireJobDescription("test description", "Updated")
    });
    const other = job({
      jobRef: requireJobRef("test Job", "job:22222222222222222222222222222222")
    });
    const conflicting = job({
      operationRef: requireOperationRef(
        "test operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    });

    expect(replaceSelectedJobSnapshot(selected, selected!.snapshot)).toBe(selected);
    expect(replaceSelectedJobSnapshot(selected, updated)?.snapshot).toBe(updated);
    expect(replaceSelectedJobSnapshot(selected, other)).toBe(selected);
    const conflicted = replaceSelectedJobSnapshot(selected, conflicting);
    expect(conflicted?.observation).toBe("conflicted");
    expect(replaceSelectedJobSnapshot(conflicted, selected!.snapshot)?.observation)
      .toBe("current");
    expect(retainSelectedJobObservation(conflicted, scope)?.observation)
      .toBe("conflicted");
    expect(markSelectedJobCancelled(selected, job().jobRef)?.snapshot?.state)
      .toBe("cancelled");
    const cancelled = markSelectedJobCancelled(selected, job().jobRef);
    expect(replaceSelectedJobSnapshot(cancelled, job())?.snapshot?.state)
      .toBe("cancelled");
  });

  it("does not let retained re-selection erase conflict evidence", () => {
    const selected = selectJobSnapshot(scope, job());
    const conflicted = replaceSelectedJobSnapshot(selected, job({
      operationRef: requireOperationRef(
        "test operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    }));
    const retained = selectJobSnapshot(scope, job(), "retained");

    expect(reselectJobSnapshot(conflicted, retained)).toBe(conflicted);
    expect(selectedJobRequestTarget(retained)).toBe(retained?.target);
    expect(selectedJobRequestTarget(conflicted)).toBeUndefined();
  });

  it("keeps identity conflict authoritative over an admitted Job scope", () => {
    const selected = selectJobSnapshot(scope, job());
    const conflicted = replaceSelectedJobSnapshot(selected, job({
      operationRef: requireOperationRef(
        "test operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    }))!;
    const currentJobScope = jobRequestScope(
      scope,
      conflicted.target.selection
    );

    const currentSelection = selectedJobResourceSelection(
      selected,
      currentJobScope
    );
    expect(currentSelection).toEqual({
      currentJobScope,
      description: selected?.snapshot.description
    });
    expect(selectedJobResourceContext(currentSelection)).toEqual({
      kind: "job",
      jobRef: currentJobScope.jobRef,
      description: selected?.snapshot.description
    });
    const conflictSelection = selectedJobResourceSelection(
      conflicted,
      currentJobScope
    );
    expect(conflictSelection).toEqual({
      identityConflictJobRef: conflicted.target.selection
    });
    expect(selectedJobResourceContext(conflictSelection)).toEqual({
      kind: "identity-conflict",
      jobRef: conflicted.target.selection
    });
    const mismatchedScope = {
      ...currentJobScope,
      credentialRevision: currentJobScope.credentialRevision + 1
    };
    expect(selectedJobResourceSelection(selected, mismatchedScope)).toEqual({
      currentJobScope: mismatchedScope
    });
    expect(selectedJobResourceContext({})).toEqual({ kind: "no-job" });
  });

  it("reconciles current re-selection instead of replacing identity", () => {
    const selected = selectJobSnapshot(scope, job());
    const conflicting = selectJobSnapshot(scope, job({
      operationRef: requireOperationRef(
        "test operation",
        "operation:22222222-2222-4222-8222-222222222222"
      )
    }));

    const reconciled = reselectJobSnapshot(selected, conflicting);
    expect(reconciled?.snapshot).toBe(selected?.snapshot);
    expect(reconciled?.observation).toBe("conflicted");
  });
});
