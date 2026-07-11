import { describe, expect, it, vi } from "vitest";

import { createJobCreateOperationRef } from "../../../src/api/job-create-operation-ref";

describe("job-create operation references", () => {
  it("generates a namespaced 128-bit browser-local identifier", () => {
    const getRandomValues = vi
      .spyOn(globalThis.crypto, "getRandomValues")
      .mockImplementation((array) => {
        (array as Uint8Array).set(Array.from({ length: 16 }, (_, index) => index));
        return array;
      });

    expect(createJobCreateOperationRef()).toBe(
      "operation:job-create:000102030405060708090a0b0c0d0e0f"
    );
    expect(getRandomValues).toHaveBeenCalledOnce();
  });
});
