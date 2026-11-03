import { describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import type { ProviderRef } from "../../../src/api/provider-ref";
import {
  createJobProviderSelectionController,
  type JobProviderSelectionState
} from "../../../src/features/workspace/job-provider-selection-controller";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { principalRef, projectRef, providerRef } from "../helpers/public-api-refs";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("Test Job", "job:first")
} satisfies JobRequestScope;
const OTHER_SCOPE = {
  ...SCOPE,
  jobRef: requireJobRef("Other Job", "job:other")
};
const ALPHA = providerRef("provider:alpha");
const BETA = providerRef("provider:beta");
const REFRESHED_AT = "2026-08-08T09:00:00Z";

function success(providerRefs: readonly ProviderRef[]) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: { providerRefs }
  };
}

function recovery(scope = SCOPE) {
  return {
    status: "unconfirmed" as const,
    scope,
    intendedProviderRefs: [BETA],
    outcome: { message: "The outcome is unconfirmed." }
  };
}

function readyState(): JobProviderSelectionState {
  return {
    workflow: {
      status: "ready",
      scope: SCOPE,
      currentProviderRefs: [ALPHA]
    },
    recovery: null
  };
}

function prepare(controller: ReturnType<typeof createJobProviderSelectionController>) {
  const ready = controller.read().workflow;
  if (ready.status !== "ready") throw new Error("Expected ready workflow.");
  const draft = controller.beginEdit(ready)!;
  const replaced = controller.replaceDraft(draft, [BETA])!;
  const preview = controller.previewDraft(replaced)!;
  return controller.confirmPreview(preview)!;
}

describe("Job-provider-selection controller", () => {
  it.each([false, true])("rejects a duplicate read without replacing its active observation; recovery=%s", (hasRecovery) => {
    const controller = createJobProviderSelectionController(hasRecovery
      ? { workflow: recovery(), recovery: null }
      : readyState());
    const reading = controller.beginRead(SCOPE)!;
    const active = controller.read();
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    expect(controller.beginRead(SCOPE)).toBeUndefined();
    expect(controller.read()).toBe(active);
    expect(listener).not.toHaveBeenCalled();
    expect(controller.recordRead(reading, success([BETA]))).toBeDefined();
    expect(controller.beginRead(SCOPE)).toBeDefined();
    unsubscribe();
  });

  it("records successful reads without carrying recency to another Job", () => {
    const controller = createJobProviderSelectionController(
      readyState(),
      () => REFRESHED_AT
    );
    const reading = controller.beginRead(SCOPE)!;
    controller.recordRead(reading, success([ALPHA]));
    expect(controller.read()).toMatchObject({
      lastRefreshedAt: REFRESHED_AT
    });

    controller.beginRead(OTHER_SCOPE);

    expect(controller.read()).not.toHaveProperty("lastRefreshedAt");
  });

  it("preserves refresh recency through failures and edits, then clears it on reset", () => {
    const controller = createJobProviderSelectionController(
      readyState(),
      () => REFRESHED_AT
    );
    const successfulRead = controller.beginRead(SCOPE)!;
    controller.recordRead(successfulRead, success([ALPHA]));
    const failedRead = controller.beginRead(SCOPE)!;
    controller.recordRead(failedRead, { message: "Read failed." });
    expect(controller.read()).toMatchObject({ lastRefreshedAt: REFRESHED_AT });

    const readyRead = controller.beginRead(SCOPE)!;
    controller.recordRead(readyRead, success([ALPHA]));
    const ready = controller.read().workflow;
    if (ready.status !== "ready") throw new Error("Expected ready workflow.");
    controller.beginEdit(ready);
    expect(controller.read()).toMatchObject({ lastRefreshedAt: REFRESHED_AT });

    controller.resetForContext("job-change");
    expect(controller.read()).not.toHaveProperty("lastRefreshedAt");
  });

  it("rejects active initial workflows", () => {
    expect(() => createJobProviderSelectionController({
      workflow: { status: "reading", scope: SCOPE },
      recovery: null
    })).toThrow("active reading");
  });

  it("rejects refresh recency without a scoped workflow", () => {
    expect(() => createJobProviderSelectionController({
      workflow: { status: "idle" },
      recovery: null,
      lastRefreshedAt: REFRESHED_AT
    })).toThrow("Idle Job provider selection cannot retain refresh recency.");
  });

  it("transfers matching retained recovery into one reconciliation read", () => {
    const controller = createJobProviderSelectionController({
      workflow: { status: "idle" },
      recovery: recovery()
    });

    const reading = controller.beginRead(SCOPE)!;

    expect(reading.recovery).toBeDefined();
    expect(controller.read()).toEqual({
      workflow: reading,
      recovery: null
    });
  });

  it("preserves unrelated retained recovery during an ordinary read", () => {
    const retained = recovery();
    const controller = createJobProviderSelectionController({
      workflow: { status: "idle" },
      recovery: retained
    });

    const reading = controller.beginRead(OTHER_SCOPE)!;

    expect(reading.recovery).toBeUndefined();
    expect(controller.read().recovery).toBe(retained);
  });

  it("preserves embedded recovery when a new credential revision supersedes a read", () => {
    const controller = createJobProviderSelectionController({
      workflow: recovery(),
      recovery: null
    });
    const readingA = controller.beginRead(SCOPE)!;
    const readingB = controller.beginRead({ ...SCOPE, credentialRevision: SCOPE.credentialRevision + 1 })!;
    const listener = vi.fn();
    const release = controller.subscribe(listener);

    expect(readingB.recovery).toBeDefined();
    expect(controller.recordRead(readingA, { message: "stale" })).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
    expect(controller.recordRead(readingB, { message: "Latest load failed." }))
      .toMatchObject({
        status: "unconfirmed",
        intendedProviderRefs: [BETA],
        lastReadFailure: { message: "Latest load failed." }
      });
    release();
  });

  it("retains recovery while a different-resource read supersedes reconciliation", () => {
    const controller = createJobProviderSelectionController({
      workflow: recovery(),
      recovery: null
    });
    controller.beginRead(SCOPE);
    const readingB = controller.beginRead(OTHER_SCOPE)!;

    expect(readingB.recovery).toBeUndefined();
    expect(controller.read().recovery).toMatchObject({
      scope: SCOPE,
      intendedProviderRefs: [BETA]
    });
  });

  it("reconciles the original recovery after a new credential revision supersedes a read", () => {
    const controller = createJobProviderSelectionController({
      workflow: recovery(),
      recovery: null
    });
    controller.beginRead(SCOPE);
    const readingB = controller.beginRead({ ...SCOPE, credentialRevision: SCOPE.credentialRevision + 1 })!;

    expect(controller.recordRead(readingB, success([BETA]))).toMatchObject({
      status: "observed",
      intendedProviderRefs: [BETA],
      currentProviderRefs: [BETA]
    });
  });

  it("ignores stale read settlement without notifying subscribers", () => {
    const controller = createJobProviderSelectionController();
    const reading = controller.beginRead(SCOPE)!;
    const stale = { ...reading };
    const listener = vi.fn();
    const release = controller.subscribe(listener);

    expect(controller.recordRead(stale, success([ALPHA]))).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
    expect(controller.read().workflow).toBe(reading);
    release();
  });

  it("requires exact preparation, handoff, and settlement identities", () => {
    const controller = createJobProviderSelectionController(readyState());
    const preparing = prepare(controller);
    const running = controller.recordHandoff(preparing)!;
    const committed = {
      kind: "committed" as const,
      httpStatus: 200 as const,
      currentProviderRefs: [BETA]
    };

    expect(controller.recordHandoff({ ...preparing })).toBeUndefined();
    expect(controller.recordUpdateResult({ ...running }, committed))
      .toBeUndefined();
    expect(controller.recordUpdateResult(running, committed)?.status)
      .toBe("committed");
  });

  it("ignores stale preparation failure and update settlement", () => {
    const controller = createJobProviderSelectionController(readyState());
    const preparing = prepare(controller);
    const stalePreparing = { ...preparing };

    expect(controller.recordPreparationFailure(
      stalePreparing,
      "Stale preparation failure."
    )).toBeUndefined();
    const running = controller.recordHandoff(preparing)!;
    expect(controller.recordUpdateResult(
      { ...running },
      {
        kind: "committed",
        httpStatus: 200,
        currentProviderRefs: [BETA]
      }
    )).toBeUndefined();
    expect(controller.read().workflow).toBe(running);
  });

  it("does not let a stale preview confirm a later preview", () => {
    const controller = createJobProviderSelectionController(readyState());
    const ready = controller.read().workflow;
    if (ready.status !== "ready") throw new Error("Expected ready workflow.");
    const draftA = controller.beginEdit(ready)!;
    const previewA = controller.previewDraft(
      controller.replaceDraft(draftA, [BETA])!
    )!;
    const draftB = controller.cancelEdit(previewA)!;
    if (draftB.status !== "draft") throw new Error("Expected draft workflow.");
    const previewB = controller.previewDraft(
      controller.replaceDraft(draftB, [])!
    )!;
    const listener = vi.fn();
    const release = controller.subscribe(listener);

    expect(controller.confirmPreview(previewA)).toBeUndefined();
    expect(controller.read().workflow).toBe(previewB);
    expect(listener).not.toHaveBeenCalled();
    release();
  });

  it("publishes running reset as idle plus recovery in one notification", () => {
    const controller = createJobProviderSelectionController(readyState());
    const preparing = prepare(controller);
    const running = controller.recordHandoff(preparing)!;
    const listener = vi.fn();
    const release = controller.subscribe(listener);

    controller.resetForContext("job-change");

    expect(listener).toHaveBeenCalledOnce();
    expect(controller.read()).toMatchObject({
      workflow: { status: "idle" },
      recovery: {
        status: "unconfirmed",
        intendedProviderRefs: running.intendedProviderRefs
      }
    });
    release();
  });

  it("does not manufacture uncertainty when resetting pre-handoff work", () => {
    const controller = createJobProviderSelectionController(readyState());
    prepare(controller);

    controller.resetForContext("job-change");

    expect(controller.read()).toEqual({
      workflow: { status: "idle" },
      recovery: null
    });
  });

  it("retains existing recovery across an unrelated reset", () => {
    const retained = recovery();
    const controller = createJobProviderSelectionController({
      workflow: { status: "idle" },
      recovery: retained
    });

    controller.resetForContext("project-change");

    expect(controller.read().recovery).toBe(retained);
  });
});
