// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  useJobCancellationReconciliation,
  type CommittedJobCancellationReconciliationTriggers
} from "../../../src/features/workspace/use-job-cancellation-reconciliation";
import { projectRef } from "../helpers/public-api-refs";

function triggers(
  overrides: Partial<CommittedJobCancellationReconciliationTriggers> = {}
): CommittedJobCancellationReconciliationTriggers {
  return {
    apiOrigin: "https://api.example.test",
    credential: null,
    credentialRevision: 1,
    jobCancellation: { status: "idle" },
    jobList: { status: "idle" },
    projectRef: projectRef("project:one"),
    ...overrides
  };
}

describe("Job-cancellation reconciliation scheduling", () => {
  it("schedules reconciliation only when committed semantic triggers change", () => {
    const first = { reconcileStopped: vi.fn() };
    const second = { reconcileStopped: vi.fn() };
    const initialTriggers = triggers();
    const { rerender } = renderHook(
      ({ coordinator, currentTriggers }) =>
        useJobCancellationReconciliation(coordinator, currentTriggers),
      {
        initialProps: {
          coordinator: first,
          currentTriggers: initialTriggers
        }
      }
    );

    expect(first.reconcileStopped).toHaveBeenCalledOnce();
    expect(first.reconcileStopped).toHaveBeenCalledWith();

    rerender({ coordinator: second, currentTriggers: initialTriggers });
    expect(first.reconcileStopped).toHaveBeenCalledOnce();
    expect(second.reconcileStopped).not.toHaveBeenCalled();

    rerender({
      coordinator: second,
      currentTriggers: {
        ...initialTriggers,
        projectRef: projectRef("project:two")
      }
    });
    expect(second.reconcileStopped).toHaveBeenCalledOnce();
    expect(second.reconcileStopped).toHaveBeenCalledWith();
  });
});
