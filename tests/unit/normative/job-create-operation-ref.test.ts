import { afterEach, describe, expect, it, vi } from "vitest";

import { createOperationRef } from "../../../src/api/create-operation-ref";

describe("operation references", () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(["job-create", "upload-create"] as const)("generates a namespaced 128-bit browser-local %s identifier", (operation) => {
    const getRandomValues = vi
      .spyOn(globalThis.crypto, "getRandomValues")
      .mockImplementation((array) => {
        (array as Uint8Array).set(Array.from({ length: 16 }, (_, index) => index));
        return array;
      });

    expect(createOperationRef(operation)).toBe(
      `operation:${operation}:000102030405060708090a0b0c0d0e0f`
    );
    expect(getRandomValues).toHaveBeenCalledOnce();
  });

  it("refuses to generate an operation reference without a cryptographic random source", () => {
    vi.stubGlobal("crypto", undefined);
    expect(() => createOperationRef("job-create")).toThrow(
      "Web Crypto random source is not available in this browser."
    );
  });

  it("propagates cryptographic random-source failure without substituting bytes", () => {
    const failure = new Error("Browser entropy acquisition failed.");
    vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation(() => { throw failure; });
    expect(() => createOperationRef("upload-create")).toThrow(failure);
  });

});
