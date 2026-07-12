import { afterEach, describe, expect, it, vi } from "vitest";

import { createJobRef } from "../../../src/api/job-ref";

describe("Job references", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("generates a lowercase namespaced 128-bit browser-local identifier", () => {
    const getRandomValues = vi
      .spyOn(globalThis.crypto, "getRandomValues")
      .mockImplementation((array) => {
        (array as Uint8Array).set(
          Array.from({ length: 16 }, (_, index) => 255 - index)
        );
        return array;
      });

    expect(createJobRef()).toBe(
      "job:fffefdfcfbfaf9f8f7f6f5f4f3f2f1f0"
    );
    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(getRandomValues.mock.calls[0]?.[0]).toBeInstanceOf(Uint8Array);
    expect(getRandomValues.mock.calls[0]?.[0]).toHaveLength(16);
  });

  it("fails honestly when the browser has no cryptographic random source", () => {
    vi.stubGlobal("crypto", undefined);

    expect(() => createJobRef()).toThrow(
      "Web Crypto random source is not available in this browser."
    );
  });
});
