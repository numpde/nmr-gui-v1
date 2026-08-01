import { describe, expect, it } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import type { JobProviderSelectionUpdateResult } from "../../../src/api/job-provider-selection-update";
import type { ProviderRef } from "../../../src/api/provider-ref";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import {
  beginJobProviderSelectionDraft,
  beginJobProviderSelectionRead,
  cancelJobProviderSelectionPreview,
  confirmJobProviderSelectionClear,
  confirmJobProviderSelectionReplacement,
  jobProviderSelectionComparison,
  jobProviderSelectionRecovery,
  markJobProviderSelectionUpdateRunning,
  previewJobProviderSelectionDraft,
  recordJobProviderSelectionPreparationFailure,
  recordJobProviderSelectionPortFailure,
  recordJobProviderSelectionRead,
  recordJobProviderSelectionUpdateResult,
  replaceJobProviderSelectionDraft,
  resetJobProviderSelectionForContext,
  returnToJobProviderSelectionPreview,
  sameJobProviderSelectionResource,
  type JobProviderSelectionWorkflow
} from "../../../src/features/workspace/job-provider-selection-workflow";
import { principalRef, projectRef, providerRef } from "../helpers/public-api-refs";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("Test Job", "job:first")
} satisfies JobRequestScope;
const ALPHA = providerRef("provider:alpha");
const BETA = providerRef("provider:beta");

function readSuccess(providerRefs: readonly ProviderRef[]) {
  return {
    status: "success" as const,
    httpStatus: 200 as const,
    response: { providerRefs }
  };
}

function ready(providerRefs = [ALPHA]): Extract<
  JobProviderSelectionWorkflow,
  { status: "ready" }
> {
  return { status: "ready", scope: SCOPE, currentProviderRefs: providerRefs };
}

function running(intendedProviderRefs = [BETA]) {
  const draft = replaceJobProviderSelectionDraft(
    beginJobProviderSelectionDraft(ready()),
    intendedProviderRefs
  );
  const preview = previewJobProviderSelectionDraft(draft)!;
  const preparing = preview.status === "preview-clear"
    ? confirmJobProviderSelectionClear(preview)
    : confirmJobProviderSelectionReplacement(preview);
  return markJobProviderSelectionUpdateRunning(preparing, preparing)!;
}

function unconfirmedResult(): Extract<
  JobProviderSelectionUpdateResult,
  { status: "unconfirmed" }
> {
  return {
    status: "unconfirmed",
    cause: "network-error",
    message: "Outcome unconfirmed. Load the current provider selection."
  };
}

describe("Job-provider-selection workflow", () => {
  it("records an ordinary provider-selection read", () => {
    const second = beginJobProviderSelectionRead({ status: "idle" }, SCOPE)!;
    expect(recordJobProviderSelectionRead(
      second,
      readSuccess([ALPHA, BETA])
    )).toEqual({
      status: "ready",
      scope: SCOPE,
      currentProviderRefs: [ALPHA, BETA]
    });
    expect(beginJobProviderSelectionRead({ status: "unconfirmed", scope: SCOPE,
      intendedProviderRefs: [ALPHA], outcome: {
        message: "Read current selection."
      } }, {
      ...SCOPE,
      credentialRevision: 2
    })).toMatchObject({ status: "reading", recovery: { intendedProviderRefs: [ALPHA] } });
  });

  it("retains the last confirmed selection through a failed refresh", () => {
    const reading = beginJobProviderSelectionRead(ready(), SCOPE)!;
    expect(recordJobProviderSelectionRead(reading, {
      message: "Refresh failed."
    })).toMatchObject({
      status: "read-failed",
      currentProviderRefs: [ALPHA],
      failure: { message: "Refresh failed." }
    });
    expect(resetJobProviderSelectionForContext(reading, "job-change")).toEqual({
      workflow: { status: "idle" }
    });
  });

  it("keeps replacement and clearing as distinct confirmation paths", () => {
    const replacementDraft = replaceJobProviderSelectionDraft(
      beginJobProviderSelectionDraft(ready()),
      [BETA]
    );
    const replacement = previewJobProviderSelectionDraft(replacementDraft)!;
    expect(beginJobProviderSelectionRead(replacementDraft, SCOPE))
      .toBeUndefined();
    expect(beginJobProviderSelectionRead(replacement, SCOPE))
      .toBeUndefined();
    expect(replacement.status).toBe("preview-replace");
    if (replacement.status !== "preview-replace") throw new Error("Expected replace preview.");
    expect(confirmJobProviderSelectionReplacement(replacement)).toMatchObject({
      status: "preparing",
      confirmation: "replace-all"
    });
    expect(cancelJobProviderSelectionPreview(replacement)).toEqual(replacementDraft);

    const clearDraft = replaceJobProviderSelectionDraft(
      beginJobProviderSelectionDraft(ready()),
      []
    );
    const clearing = previewJobProviderSelectionDraft(clearDraft)!;
    expect(clearing.status).toBe("preview-clear");
    if (clearing.status !== "preview-clear") throw new Error("Expected clear preview.");
    expect(confirmJobProviderSelectionClear(clearing)).toMatchObject({
      status: "preparing",
      confirmation: "clear-all"
    });
    expect(previewJobProviderSelectionDraft(
      beginJobProviderSelectionDraft(ready())
    )).toBeUndefined();
  });

  it("keeps the edited provider set in canonical order", () => {
    expect(replaceJobProviderSelectionDraft(
      beginJobProviderSelectionDraft(ready()),
      [BETA, ALPHA]
    ).draftProviderRefs).toEqual([ALPHA, BETA]);
  });

  it("admits one handoff identity and ignores stale settlement", () => {
    const draft = replaceJobProviderSelectionDraft(
      beginJobProviderSelectionDraft(ready()),
      [BETA]
    );
    const preview = previewJobProviderSelectionDraft(draft)!;
    if (preview.status !== "preview-replace") throw new Error("Expected replace preview.");
    const preparing = confirmJobProviderSelectionReplacement(preview);
    const active = markJobProviderSelectionUpdateRunning(
      preparing,
      preparing
    )!;
    expect(markJobProviderSelectionUpdateRunning(active, preparing))
      .toBeUndefined();
    const stale = running([ALPHA, BETA]);
    const committed = {
      status: "committed" as const,
      httpStatus: 200 as const,
      response: {
        providerRefs: [ALPHA]
      }
    };
    expect(recordJobProviderSelectionUpdateResult(active, stale, committed))
      .toBe(active);
    expect(recordJobProviderSelectionUpdateResult(active, active, committed))
      .toMatchObject({
        status: "committed",
        currentProviderRefs: [ALPHA]
      });
  });

  it("records pre-handoff failure without manufacturing uncertainty", () => {
    const draft = replaceJobProviderSelectionDraft(
      beginJobProviderSelectionDraft(ready()),
      [BETA]
    );
    const preview = previewJobProviderSelectionDraft(draft)!;
    if (preview.status !== "preview-replace") {
      throw new Error("Expected replace preview.");
    }
    const preparing = confirmJobProviderSelectionReplacement(preview);
    const failed = recordJobProviderSelectionPreparationFailure(
      preparing,
      preparing,
      "Provider selection could not be signed."
    );
    expect(failed).toMatchObject({
      status: "preparation-failed",
      intendedProviderRefs: [BETA],
      message: "Provider selection could not be signed."
    });
    if (failed.status !== "preparation-failed") {
      throw new Error("Expected preparation failure.");
    }
    expect(returnToJobProviderSelectionPreview(failed).status)
      .toBe("preview-replace");
    expect(recordJobProviderSelectionPreparationFailure(
      running(),
      preparing,
      "Stale failure."
    ).status).toBe("running");
  });

  it("preserves definitive rejection evidence and the two compared sets", () => {
    const active = running();
    const rejected = recordJobProviderSelectionUpdateResult(active, active, {
      status: "rejected",
      httpStatus: 403,
      problemSource: "problem-json",
      problem: {
        type: "urn:problem:forbidden",
        title: "Forbidden",
        status: 403
      }
    });
    expect(rejected).toMatchObject({
      status: "rejected",
      currentProviderRefs: [ALPHA],
      intendedProviderRefs: [BETA],
      outcome: { httpStatus: 403 }
    });
  });

  it.each([
    { current: [BETA], comparison: "matches-intended" },
    { current: [ALPHA], comparison: "differs" }
  ] as const)("observes $comparison after an explicit uncertainty read", ({
    current,
    comparison
  }) => {
    const active = running();
    const uncertain = recordJobProviderSelectionUpdateResult(
      active,
      active,
      unconfirmedResult()
    );
    if (uncertain.status !== "unconfirmed") throw new Error("Expected uncertainty.");
    const reading = beginJobProviderSelectionRead(uncertain, SCOPE)!;
    const observed = recordJobProviderSelectionRead(
      reading,
      readSuccess(current)
    );
    expect(observed).toMatchObject({
      status: "observed",
      intendedProviderRefs: [BETA],
      currentProviderRefs: current
    });
    if (observed.status !== "observed") throw new Error("Expected observation.");
    expect(jobProviderSelectionComparison(observed)).toBe(comparison);
  });

  it("retains uncertainty when its explicit reconciliation read fails", () => {
    const active = running();
    const uncertain = recordJobProviderSelectionUpdateResult(
      active,
      active,
      unconfirmedResult()
    );
    if (uncertain.status !== "unconfirmed") throw new Error("Expected uncertainty.");
    const reading = beginJobProviderSelectionRead(uncertain, SCOPE)!;
    expect(recordJobProviderSelectionRead(reading, {
      message: "Read could not be signed."
    })).toEqual({
      ...uncertain,
      lastReadFailure: {
        message: "Read could not be signed."
      }
    });
  });

  it("transfers only uncertain mutation evidence across Job context", () => {
    const active = running();
    const uncertain = recordJobProviderSelectionUpdateResult(
      active,
      active,
      unconfirmedResult()
    );
    expect(jobProviderSelectionRecovery(uncertain)).toMatchObject({
      status: "unconfirmed",
      scope: SCOPE,
      intendedProviderRefs: [BETA]
    });
    expect(resetJobProviderSelectionForContext(
      uncertain,
      "job-change"
    )).toEqual({
      workflow: { status: "idle" },
      recovery: uncertain
    });
    expect(jobProviderSelectionRecovery(ready())).toBeUndefined();
  });

  it("separates pre-handoff discard from post-handoff recovery", () => {
    const active = running();
    const preparing = { ...active, status: "preparing" as const };
    expect(resetJobProviderSelectionForContext(
      preparing,
      "origin-change"
    )).toEqual({ workflow: { status: "idle" } });
    expect(resetJobProviderSelectionForContext(
      active,
      "origin-change"
    )).toMatchObject({
      workflow: { status: "idle" },
      recovery: {
        status: "unconfirmed",
        intendedProviderRefs: [BETA],
        outcome: { message: expect.stringContaining("API origin") }
      }
    });
  });

  it("keeps workspace-port failure distinct from network evidence", () => {
    const active = running();
    expect(recordJobProviderSelectionPortFailure(
      active,
      active,
      "Port failed after handoff."
    )).toMatchObject({
      status: "unconfirmed",
      outcome: { message: "Port failed after handoff." }
    });
  });

  it("lets an authorized new credential reconcile the same API resource", () => {
    const nextCredential = { ...SCOPE, credentialRevision: 2 };
    expect(sameJobProviderSelectionResource(SCOPE, nextCredential)).toBe(true);
    const active = running();
    const uncertain = recordJobProviderSelectionUpdateResult(
      active,
      active,
      unconfirmedResult()
    );
    if (uncertain.status !== "unconfirmed") throw new Error("Expected uncertainty.");
    expect(beginJobProviderSelectionRead(uncertain, nextCredential))
      .toMatchObject({ status: "reading", scope: nextCredential });
  });
});
