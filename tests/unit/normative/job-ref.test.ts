import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createJobRef,
  isJobRef,
  requireJobRef
} from "../../../src/api/job-ref";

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

  it("admits only the API-owned bounded literal Job identity", () => {
    expect(requireJobRef("job_ref", "job:a")).toBe("job:a");
    expect(requireJobRef("job_ref", `job:${"a".repeat(124)}`)).toHaveLength(128);

    for (const value of [
      undefined,
      "",
      "job:",
      "plain-ref",
      "project:one",
      "job:one/two",
      "job:one%2Ftwo",
      "job:one two",
      `job:${"a".repeat(125)}`
    ]) {
      expect(isJobRef(value)).toBe(false);
      expect(() => requireJobRef("job_ref", value)).toThrow(
        "job_ref must match the API JobRef contract."
      );
    }
  });
});
