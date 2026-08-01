// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  developerRequestSnapshot
} from "../../../src/features/workspace/developer-request-evidence";
import {
  createSignedRequestRuntime,
  type SignedRequestRuntime
} from "../../../src/features/workspace/signed-request-runtime";
import {
  useBoundSignedRequestRuntime,
  useSignedRequestRuntime
} from "../../../src/features/workspace/use-signed-request-runtime";

function snapshot() {
  return developerRequestSnapshot({
    owner: "job-list",
    method: "GET",
    url: "https://api.example.test/jobs",
    headers: {},
    secrets: []
  });
}

describe("signed-request runtime React binding", () => {
  it("keeps one lazily-created runtime and reacts to history", () => {
    const { result, rerender } = renderHook(() => useSignedRequestRuntime());
    const runtime = result.current.runtime;
    const request = runtime.begin("job-list");

    act(() => runtime.publishHandoff(snapshot(), request));

    expect(result.current.runtime).toBe(runtime);
    expect(result.current.history).toHaveLength(1);
    rerender();
    expect(result.current.runtime).toBe(runtime);
  });

  it("binds an externally-owned runtime", () => {
    const runtime = createSignedRequestRuntime();
    const { result } = renderHook(() => useBoundSignedRequestRuntime(runtime));

    expect(result.current.runtime).toBe(runtime);
    expect(result.current.history).toBe(runtime.readHistory());
  });

  it("subscribes once and cleans up on unmount", () => {
    const runtime = createSignedRequestRuntime();
    let activeSubscriptions = 0;
    const observedRuntime = Object.freeze({
      ...runtime,
      subscribe: vi.fn((listener: () => void) => {
        activeSubscriptions += 1;
        const release = runtime.subscribe(listener);
        return () => {
          activeSubscriptions -= 1;
          release();
        };
      })
    }) satisfies SignedRequestRuntime;

    const { rerender, unmount } = renderHook(() =>
      useBoundSignedRequestRuntime(observedRuntime)
    );
    expect(activeSubscriptions).toBe(1);
    rerender();
    expect(activeSubscriptions).toBe(1);
    unmount();
    expect(activeSubscriptions).toBe(0);
  });
});
