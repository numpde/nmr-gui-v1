import { describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import {
  startSelectedJobLoad
} from "../../../src/features/workspace/coordinators/selected-job-load-coordinator";
import type {
  JobRequestScope
} from "../../../src/features/workspace/job-request-scope";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { createAutomaticEffectChain } from "../../../src/features/workspace/automatic-effect-chain";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { jobSnapshot } from "../helpers/job-snapshot";

const SCOPE: JobRequestScope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:user:test"),
  projectRef: projectRef("project:test"),
  jobRef: requireJobRef("test Job", "job:test")
};

describe("selected Job loading", () => {
  it.each(["providers", "uploads", "attempts", "results"] as const)(
    "a pending %s read does not delay independent selected Job reads",
    async (pendingResource) => {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => { release = resolve; });
      const reads = {
        providers: vi.fn<() => Promise<void>>(async () => undefined),
        uploads: vi.fn<() => Promise<void>>(async () => undefined),
        attempts: vi.fn<() => Promise<void>>(async () => undefined),
        results: vi.fn<() => Promise<void>>(async () => undefined)
      };
      reads[pendingResource].mockImplementation(() => pending);
      const state = { generation: 0 };
      const settlement = startSelectedJobLoad({
        state, candidate: null,
        readCurrentJobScope: () => SCOPE,
        readDetails: vi.fn(async () => undefined),
        refreshProviderSelection: reads.providers,
        refreshUploadSelection: reads.uploads,
        refreshAttempts: reads.attempts,
        refreshResults: reads.results
      });
      try {
        await vi.waitFor(() => {
          for (const read of Object.values(reads)) expect(read).toHaveBeenCalledOnce();
        });
      } finally {
        release();
        await settlement;
      }
    }
  );

  it("starts loading a new Job before the previous Job transport settles", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    let scope = SCOPE;
    const readScopes: JobRequestScope[] = [];
    const state = { generation: 0 };
    const ports = {
      state, candidate: null,
      readCurrentJobScope: () => scope,
      readDetails: vi.fn(async () => undefined),
      refreshProviderSelection: vi.fn(() => {
        readScopes.push(scope);
        return scope === SCOPE ? pending : Promise.resolve();
      }),
      refreshUploadSelection: vi.fn(async () => undefined),
      refreshAttempts: vi.fn(async () => undefined),
      refreshResults: vi.fn(async () => undefined)
    };
    const firstSettlement = startSelectedJobLoad(ports);
    await vi.waitFor(() => expect(readScopes).toEqual([SCOPE]));
    scope = { ...SCOPE, jobRef: requireJobRef("next Job", "job:next") };
    const secondSettlement = startSelectedJobLoad(ports);
    try {
      await vi.waitFor(() => expect(readScopes).toEqual([SCOPE, scope]));
    } finally {
      release();
      await Promise.all([firstSettlement, secondSettlement]);
    }
  });

  it("reads authoritative details before starting independent dependent reads", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const candidate = selectJobSnapshot(SCOPE, jobSnapshot({ jobRef: SCOPE.jobRef, projectRef: SCOPE.projectRef }))!;
    let now = 0;
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => now, reportBlocked: blocked });
    const readDetails = vi.fn(() => gate);
    const reads = Array.from({ length: 4 }, () => vi.fn(async () => undefined));
    const settlement = startSelectedJobLoad({
      state: { generation: 0 }, chain, candidate, readCurrentJobScope: () => SCOPE, readDetails,
      refreshProviderSelection: reads[0]!, refreshUploadSelection: reads[1]!,
      refreshAttempts: reads[2]!, refreshResults: reads[3]!
    });
    expect(readDetails).toHaveBeenCalledWith(candidate, chain);
    reads.forEach(read => expect(read).not.toHaveBeenCalled());
    now = 60_000;
    release();
    await settlement;
    reads.forEach(read => expect(read).toHaveBeenCalledOnce());
    expect(blocked).not.toHaveBeenCalled();
  });

  it.each(["scope", "generation"] as const)("does not launch dependent reads after %s invalidation", async (invalidation) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const candidate = selectJobSnapshot(SCOPE, jobSnapshot({ jobRef: SCOPE.jobRef, projectRef: SCOPE.projectRef }))!;
    const state = { generation: 0 };
    let scope: JobRequestScope | undefined = SCOPE;
    const read = vi.fn(async () => undefined);
    const settlement = startSelectedJobLoad({
      state, candidate, readCurrentJobScope: () => scope, readDetails: () => gate,
      refreshProviderSelection: read, refreshUploadSelection: read, refreshAttempts: read, refreshResults: read
    });
    if (invalidation === "scope") scope = undefined;
    else state.generation += 1;
    release();
    await settlement;
    expect(read).not.toHaveBeenCalled();
  });

  it("starts independent siblings even if one read rejects", async () => {
    const failure = new Error("Fixture read failure");
    const sibling = vi.fn(async () => undefined);
    await expect(startSelectedJobLoad({
      state: { generation: 0 }, candidate: null, readCurrentJobScope: () => SCOPE,
      readDetails: vi.fn(async () => undefined),
      refreshProviderSelection: () => Promise.reject(failure),
      refreshUploadSelection: sibling, refreshAttempts: sibling, refreshResults: sibling
    })).rejects.toBe(failure);
    expect(sibling).toHaveBeenCalledTimes(3);
  });
});
