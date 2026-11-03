import { describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import {
  registerSelectedJobReadSettlement,
  startSelectedJobLoad
} from "../../../src/features/workspace/coordinators/selected-job-load-coordinator";
import type {
  JobRequestScope
} from "../../../src/features/workspace/job-request-scope";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { createAutomaticEffectChain } from "../../../src/features/workspace/automatic-effect-chain";

const SCOPE: JobRequestScope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:user:test"),
  projectRef: projectRef("project:test"),
  jobRef: requireJobRef("test Job", "job:test")
};

describe("selected Job loading", () => {
  it("allows a queued ordinary load to finish even after the re-trigger window", async () => {
    let now = 0;
    let finish!: () => void;
    const state = { generation: 0, settlement: new Promise<void>(resolve => { finish = resolve; }) };
    const blocked = vi.fn();
    const chain = createAutomaticEffectChain({ scope: SCOPE, readScope: () => SCOPE, now: () => now, reportBlocked: blocked });
    const readProviders = vi.fn(async () => undefined);
    startSelectedJobLoad({ state, chain, publishPendingScope: vi.fn(), candidate: null,
      readCurrentJobScope: () => SCOPE, readDetails: vi.fn(async () => undefined),
      refreshProviderSelection: readProviders, refreshUploadSelection: vi.fn(async () => undefined),
      refreshAttempts: vi.fn(async () => undefined), refreshResults: vi.fn(async () => undefined) });
    now = 60_000;
    finish();
    await state.settlement;
    expect(readProviders).toHaveBeenCalledOnce();
    expect(blocked).not.toHaveBeenCalled();
  });

  it.each(["providers", "uploads"] as const)("does not advance a sequence superseded during %s loading", async (phase) => {
    const state = {
      generation: 0,
      settlement: Promise.resolve()
    };
    let pendingScope: JobRequestScope | undefined;
    let finishFirst!: () => void;
    let finishSecond!: () => void;
    const refreshSelection = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(() => new Promise<void>((resolve) => {
        finishFirst = resolve;
      }))
      .mockImplementationOnce(() => new Promise<void>((resolve) => {
        finishSecond = resolve;
      }));
    const refreshAttempts = vi.fn(async () => undefined);
    const refreshResults = vi.fn(async () => undefined);
    const ports = {
      state,
      publishPendingScope: (scope: JobRequestScope | undefined) => {
        pendingScope = scope;
      },
      candidate: null,
      readCurrentJobScope: () => SCOPE,
      readDetails: vi.fn(async () => undefined),
      refreshProviderSelection: phase === "providers" ? refreshSelection : vi.fn(async () => undefined),
      refreshUploadSelection: phase === "uploads" ? refreshSelection : vi.fn(async () => undefined),
      refreshAttempts,
      refreshResults
    };

    startSelectedJobLoad(ports);
    await vi.waitFor(() => expect(refreshSelection).toHaveBeenCalledOnce());
    startSelectedJobLoad(ports);
    expect(refreshSelection).toHaveBeenCalledOnce();
    expect(pendingScope).toEqual(SCOPE);
    finishFirst();
    await vi.waitFor(() => expect(refreshSelection).toHaveBeenCalledTimes(2));
    expect(refreshAttempts).not.toHaveBeenCalled();
    expect(refreshResults).not.toHaveBeenCalled();

    finishSecond();
    await state.settlement;
    expect(refreshAttempts).toHaveBeenCalledOnce();
    expect(refreshResults).toHaveBeenCalledOnce();
    expect(pendingScope).toBeUndefined();
  });

  it("waits for a registered manual read before starting an automatic load", async () => {
    let finishManual!: () => void;
    const state = {
      generation: 0,
      settlement: Promise.resolve()
    };
    registerSelectedJobReadSettlement(state, new Promise<void>((resolve) => {
      finishManual = resolve;
    }));
    const refreshAttempts = vi.fn(async () => undefined);
    const refreshProviderSelection = vi.fn(async () => undefined);

    startSelectedJobLoad({
      state,
      publishPendingScope: vi.fn(),
      candidate: null,
      readCurrentJobScope: () => SCOPE,
      readDetails: vi.fn(async () => undefined),
      refreshProviderSelection,
      refreshUploadSelection: vi.fn(async () => undefined),
      refreshAttempts,
      refreshResults: vi.fn(async () => undefined)
    });
    await Promise.resolve();
    expect(refreshAttempts).not.toHaveBeenCalled();

    finishManual();
    await state.settlement;
    expect(refreshProviderSelection).toHaveBeenCalledOnce();
    expect(refreshAttempts).toHaveBeenCalledOnce();
  });
});
