import { describe, expect, it, vi } from "vitest";

import {
  createRequestLifetimeRegistry,
  SIGNED_REQUEST_OWNERS,
  signedRequestOwnerIsMutation
} from "../../../src/features/workspace/request-lifetime";

describe("signed request lifetime registry", () => {
  it("aborts and stales the preceding lease for one owner only", () => {
    const registry = createRequestLifetimeRegistry();
    const first = registry.begin("job-list");
    const unrelated = registry.begin("result-list");
    const abort = vi.fn();
    let currentDuringAbort = true;
    first.signal.addEventListener("abort", () => {
      currentDuringAbort = registry.isCurrent(first);
      abort();
    });

    const second = registry.begin("job-list");

    expect(abort).toHaveBeenCalledOnce();
    expect(currentDuringAbort).toBe(false);
    expect(first.signal.aborted).toBe(true);
    expect(registry.isCurrent(first)).toBe(false);
    expect(registry.isCurrent(second)).toBe(true);
    expect(registry.isCurrent(unrelated)).toBe(true);
    expect(Object.isFrozen(second)).toBe(true);
  });

  it("cancels atomically even when no controller is active", () => {
    const registry = createRequestLifetimeRegistry();
    const released = registry.begin("job-create");
    registry.releaseController(released);

    expect(registry.isCurrent(released)).toBe(true);
    registry.cancel("job-create");
    expect(registry.isCurrent(released)).toBe(false);

    const next = registry.begin("job-create");
    registry.cancel("job-create");
    expect(next.signal.aborted).toBe(true);
    expect(registry.isCurrent(next)).toBe(false);
  });

  it("does not let stale release clear a newer lease", () => {
    const registry = createRequestLifetimeRegistry();
    const first = registry.begin("job-cancellation");
    const second = registry.begin("job-cancellation");

    registry.releaseController(first);
    registry.cancel("job-cancellation");

    expect(second.signal.aborted).toBe(true);
    expect(registry.isCurrent(second)).toBe(false);
  });

  it("cancels only the request captured before a newer lease", () => {
    const registry = createRequestLifetimeRegistry();
    const first = registry.begin("upload-list");
    const cancelFirst = registry.captureCancellation("upload-list");
    const second = registry.begin("upload-list");

    cancelFirst();

    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(false);
    expect(registry.isCurrent(second)).toBe(true);
    registry.cancel("upload-list");
  });

  it("cancels exactly the requested owner set", () => {
    const registry = createRequestLifetimeRegistry();
    const jobList = registry.begin("job-list");
    const resultList = registry.begin("result-list");
    const attempts = registry.begin("execution-attempt-list");

    registry.cancelMany(["job-list", "execution-attempt-list"]);

    expect(jobList.signal.aborted).toBe(true);
    expect(attempts.signal.aborted).toBe(true);
    expect(resultList.signal.aborted).toBe(false);
    expect(registry.isCurrent(resultList)).toBe(true);
  });

  it("stops a cancellation batch when an abort changes its scope", () => {
    const registry = createRequestLifetimeRegistry();
    const first = registry.begin("job-list");
    registry.begin("result-list");
    let current = true;
    let replacement: ReturnType<typeof registry.begin> | undefined;
    first.signal.addEventListener("abort", () => {
      current = false;
      replacement = registry.begin("result-list");
    });

    registry.cancelMany(["job-list", "result-list"], () => current);

    expect(replacement?.signal.aborted).toBe(false);
    expect(replacement && registry.isCurrent(replacement)).toBe(true);
  });

  it("cancels every declared signed request owner", () => {
    expect(Object.isFrozen(SIGNED_REQUEST_OWNERS)).toBe(true);
    const registry = createRequestLifetimeRegistry();
    const leases = SIGNED_REQUEST_OWNERS.map((owner) => registry.begin(owner));

    registry.cancelAll();

    expect(leases.every((lease) => lease.signal.aborted)).toBe(true);
    expect(leases.every((lease) => !registry.isCurrent(lease))).toBe(true);
  });

  it("classifies the exact mutation owner subset", () => {
    const mutations = SIGNED_REQUEST_OWNERS.filter(
      signedRequestOwnerIsMutation
    );

    expect(mutations).toEqual([
      "upload-download",
      "upload-description",
      "upload-transfer",
      "upload-deletion",
      "job-upload-set-replace",
      "job-provider-selection-update",
      "job-description-update",
      "job-state-update",
      "job-cancellation",
      "job-deletion",
      "job-create"
    ]);
  });
});
